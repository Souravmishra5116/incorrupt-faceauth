import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import { users, companies, companyMembers } from '../../db/schema.ts';

export interface AuthRequest extends Request {
  authUser?: DecodedIdToken;
  dbUser?: typeof users.$inferSelect;
  companyContext?: {
    company: typeof companies.$inferSelect;
    memberRole: string;
  };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
  }
  const token = authHeader.slice('Bearer '.length).trim();

  // Local Dev Admin Bypass Token (strictly gated to local development)
  if (
    process.env.NODE_ENV === 'development' &&
    process.env.ENABLE_DEV_ADMIN_BYPASS === 'true' &&
    (token === 'dev-mock-admin-token' || token === 'mock-super-admin-token')
  ) {
    const adminEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() || 'admin@incorrupt.local';
    let [dbUser] = await db.select().from(users).where(eq(users.role, 'super_admin')).limit(1);
    if (!dbUser) {
      const [inserted] = await db
        .insert(users)
        .values({
          uid: 'dev-super-admin-uid',
          email: adminEmail,
          displayName: 'Super Admin (Dev)',
          role: 'super_admin',
          emailVerified: true,
          status: 'active',
        })
        .returning();
      dbUser = inserted;
    }
    req.authUser = {
      uid: dbUser.uid,
      email: dbUser.email,
      name: dbUser.displayName,
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1000),
      iss: 'dev-mock',
      aud: 'dev-mock',
      sub: dbUser.uid,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 86400,
      firebase: { identities: {}, sign_in_provider: 'custom' },
    };
    req.dbUser = dbUser;
    return next();
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.authUser = decoded;

    const email = decoded.email || `${decoded.uid}@unknown.local`;
    const superAdminEnv = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const isEnvSuperAdmin = Boolean(superAdminEnv && email.toLowerCase() === superAdminEnv);

    const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    let dbUser = existing[0];

    if (!dbUser) {
      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          displayName: decoded.name || email.split('@')[0],
          role: isEnvSuperAdmin ? 'super_admin' : 'company_owner',
          emailVerified: Boolean(decoded.email_verified),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email,
            emailVerified: Boolean(decoded.email_verified),
            updatedAt: new Date(),
          },
        })
        .returning();
      dbUser = inserted[0];
    } else if (isEnvSuperAdmin && dbUser.role !== 'super_admin') {
      const updated = await db
        .update(users)
        .set({ role: 'super_admin', updatedAt: new Date() })
        .where(eq(users.id, dbUser.id))
        .returning();
      dbUser = updated[0];
    }

    const now = new Date();
    const shouldRefreshLogin =
      !dbUser.lastLoginAt || now.getTime() - new Date(dbUser.lastLoginAt).getTime() > 30 * 60 * 1000;
    db.update(users)
      .set({
        lastActivityAt: now,
        ...(shouldRefreshLogin ? { lastLoginAt: now } : {}),
      })
      .where(eq(users.id, dbUser.id))
      .catch(() => {});

    if (dbUser.status === 'deleted') {
      return res.status(403).json({
        errorCode: 'ACCOUNT_DELETED',
        error: 'This account has been deleted and deactivated from platform access.',
      });
    }

    if (dbUser.status === 'blocked') {
      return res.status(403).json({
        errorCode: 'ACCOUNT_BLOCKED',
        error: 'Account is blocked by INCORRUPT PRIVATE LIMITED. Contact support for assistance.',
      });
    }

    // Allow suspended users to read /api/auth/me so ClientPortal can display their Suspension Notice
    const isMeRoute = req.originalUrl.startsWith('/api/auth/me');
    if (dbUser.status === 'suspended' && !isMeRoute) {
      return res.status(403).json({
        errorCode: 'ACCOUNT_SUSPENDED',
        error: 'Your account is currently suspended. Review your suspension notice or contact support.',
      });
    }

    req.dbUser = dbUser;
    next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
}

import { recordSecurityEvent } from '../services/auditService.ts';

export async function requireSuperAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.dbUser || req.dbUser.role !== 'super_admin') {
    await recordSecurityEvent({
      actorUid: req.dbUser?.uid || req.authUser?.uid || 'anonymous',
      actorEmail: req.dbUser?.email || req.authUser?.email || '',
      eventType: 'UNAUTHORIZED_ADMIN_ACCESS',
      severity: 'high',
      description: `Blocked non-Owner user attempting to access Owner API: ${req.method} ${req.originalUrl}`,
      ipAddress: req.ip || '',
      metadata: { role: req.dbUser?.role || 'none' },
    });
    return res.status(403).json({
      error: 'Forbidden: Owner / Super Admin privileges required (INCORRUPT PRIVATE LIMITED).',
    });
  }
  next();
}

export function isRecentAuth(req: AuthRequest, maxAgeSeconds = 900): boolean {
  const authTime = Number(req.authUser?.auth_time ?? 0);
  if (!authTime) return false;
  return Math.floor(Date.now() / 1000) - authTime <= maxAgeSeconds;
}

export async function requireCompanyContext(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.dbUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const requestedCompanyIdRaw = req.headers['x-company-id'] || req.query.companyId;
    const requestedCompanyId = requestedCompanyIdRaw ? Number(requestedCompanyIdRaw) : null;

    const memberships = await db
      .select({
        memberRole: companyMembers.role,
        company: companies,
      })
      .from(companyMembers)
      .innerJoin(companies, eq(companyMembers.companyId, companies.id))
      .where(
        requestedCompanyId
          ? and(
              eq(companyMembers.userId, req.dbUser.id),
              eq(companyMembers.companyId, requestedCompanyId)
            )
          : eq(companyMembers.userId, req.dbUser.id)
      )
      .limit(1);

    if (memberships.length === 0) {
      return res.status(404).json({
        error: 'NO_COMPANY_WORKSPACE',
        message: 'No company workspace found for this user. Complete company registration first.',
      });
    }

    const ctx = memberships[0];
    if (ctx.company.status === 'deleted') {
      return res.status(403).json({
        errorCode: 'COMPANY_DELETED',
        error: 'This company workspace has been deleted. Access is permanently closed.',
      });
    }
    if (ctx.company.status === 'blocked') {
      return res.status(403).json({
        errorCode: 'COMPANY_BLOCKED',
        error: ctx.company.statusReason
          ? `Company workspace is blocked: ${ctx.company.statusReason}`
          : 'Company workspace is blocked. Contact INCORRUPT PRIVATE LIMITED support.',
      });
    }
    if (ctx.company.status === 'suspended') {
      // Allow read-only status/billing/notifications/tickets inspection for suspension notice display
      const allowWhenSuspended =
        req.method === 'GET' &&
        (req.originalUrl.startsWith('/api/portal/company') ||
          req.originalUrl.startsWith('/api/portal/subscriptions') ||
          req.originalUrl.startsWith('/api/portal/payments') ||
          req.originalUrl.startsWith('/api/portal/notifications') ||
          req.originalUrl.startsWith('/api/portal/tickets'));
      const allowSupportTicket =
        req.method === 'POST' && req.originalUrl.startsWith('/api/portal/tickets');

      if (!allowWhenSuspended && !allowSupportTicket) {
        return res.status(403).json({
          errorCode: 'COMPANY_SUSPENDED',
          error: ctx.company.statusReason
            ? `Company workspace is suspended: ${ctx.company.statusReason}`
            : 'Company workspace is suspended. Protected SDK and API features are disabled until Owner reactivation.',
        });
      }
    }

    db.update(companies)
      .set({ lastActivityAt: new Date() })
      .where(eq(companies.id, ctx.company.id))
      .catch(() => {});

    req.companyContext = ctx;
    next();
  } catch (err) {
    console.error('Company context resolution error:', err);
    return res.status(500).json({ error: 'Failed to resolve company workspace' });
  }
}
