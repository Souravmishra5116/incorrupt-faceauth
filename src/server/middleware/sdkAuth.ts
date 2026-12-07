import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq, and, desc, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  apiKeys,
  applications,
  applicationPlatforms,
  companies,
  licenses,
  subscriptions,
  plans,
  usageRecords,
} from '../../db/schema.ts';
import { hashApiKey } from '../services/crypto.ts';
import { recordSecurityEvent } from '../services/auditService.ts';
import { isWebOriginAuthorized } from '../services/domainSecurity.ts';
import { promotePendingSubscriptionIfDue } from '../services/subscriptionLifecycle.ts';

export interface SdkRequest extends Request {
  requestId?: string;
  sdkContext?: {
    apiKey: typeof apiKeys.$inferSelect;
    application: typeof applications.$inferSelect;
    company: typeof companies.$inferSelect;
    license: typeof licenses.$inferSelect;
    subscription: typeof subscriptions.$inferSelect | null;
    plan: typeof plans.$inferSelect | null;
    platform: string;
    periodKey: string;
    appIdentifier: string;
  };
}

// Sliding-window in-memory burst rate limiter per API key prefix (120 req/min)
const burstCounter = new Map<string, { count: number; resetAt: number }>();

function checkBurstRateLimit(keyHash: string): boolean {
  const now = Date.now();
  const entry = burstCounter.get(keyHash);
  if (!entry || now > entry.resetAt) {
    burstCounter.set(keyHash, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 120) {
    return false;
  }
  entry.count += 1;
  return true;
}

export function currentPeriodKey(): string {
  const d = new Date();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${d.getUTCFullYear()}-${m}`;
}

export async function requireSdkAuth(req: SdkRequest, res: Response, next: NextFunction) {
  const requestId = `req_${crypto.randomBytes(8).toString('hex')}`;
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const rawApiKey = (req.headers['x-api-key'] as string | undefined)?.trim();
  const licenseKey =
    (req.headers['x-license-key'] as string | undefined)?.trim() ||
    (typeof req.body?.licenseKey === 'string' ? req.body.licenseKey.trim() : '');
  const platform = (
    (req.headers['x-sdk-platform'] as string | undefined) ||
    (typeof req.body?.platform === 'string' ? req.body.platform : 'web')
  )
    .trim()
    .toLowerCase();

  const suppliedAppIdRaw =
    (req.headers['x-app-id'] as string | undefined) ||
    (req.body?.appId !== undefined ? String(req.body.appId) : '');
  const suppliedAppId = suppliedAppIdRaw ? Number(suppliedAppIdRaw) : null;

  const suppliedIdentifier = (
    (req.headers['x-app-identifier'] as string | undefined) ||
    (req.headers['x-bundle-id'] as string | undefined) ||
    (typeof req.body?.appIdentifier === 'string' ? req.body.appIdentifier : '') ||
    (typeof req.body?.bundleId === 'string' ? req.body.bundleId : '') ||
    (typeof req.body?.packageName === 'string' ? req.body.packageName : '')
  ).trim();

  const suppliedCertFingerprint = (
    (req.headers['x-app-cert-fingerprint'] as string | undefined) ||
    (req.headers['x-cert-fingerprint'] as string | undefined) ||
    (typeof req.body?.certFingerprint === 'string' ? req.body.certFingerprint : '')
  )
    .trim()
    .toLowerCase();

  if (!rawApiKey || !licenseKey) {
    return res.status(401).json({
      success: false,
      requestId,
      errorCode: 'MISSING_CREDENTIALS',
      message: 'X-API-Key and X-License-Key headers are required.',
    });
  }

  const keyHash = hashApiKey(rawApiKey);
  if (!checkBurstRateLimit(keyHash)) {
    return res.status(429).json({
      success: false,
      requestId,
      errorCode: 'RATE_LIMITED',
      message: 'API burst rate limit exceeded (120 requests/minute).',
    });
  }

  try {
    const keyRows = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, keyHash))
      .limit(1);

    if (keyRows.length === 0) {
      return res.status(401).json({
        success: false,
        requestId,
        errorCode: 'INVALID_API_KEY',
        message: 'API key not recognized.',
      });
    }
    const keyRecord = keyRows[0];

    const [compRows, boundApps, licRows] = await Promise.all([
      db.select().from(companies).where(eq(companies.id, keyRecord.companyId)).limit(1),
      db
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.companyId, keyRecord.companyId),
            eq(applications.isActiveBinding, true),
            eq(applications.status, 'active')
          )
        )
        .orderBy(desc(applications.boundAt))
        .limit(1),
      db
        .select()
        .from(licenses)
        .where(and(eq(licenses.licenseKey, licenseKey), eq(licenses.companyId, keyRecord.companyId)))
        .limit(1),
    ]);

    const company = compRows[0];
    const boundApp = boundApps[0];
    let license = licRows[0];

    if (!company) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'COMPANY_NOT_FOUND',
        message: 'Company workspace not found.',
      });
    }
    if (company.status === 'deleted') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'COMPANY_DELETED',
        message: 'Company workspace has been deleted and deactivated.',
      });
    }
    if (company.status === 'blocked') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'COMPANY_BLOCKED',
        message: company.statusReason
          ? `Company account is blocked: ${company.statusReason}`
          : 'Company account is blocked by INCORRUPT PRIVATE LIMITED.',
      });
    }
    if (company.status !== 'active') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'COMPANY_SUSPENDED',
        message: company.statusReason
          ? `Company account is suspended: ${company.statusReason}`
          : 'Company account is suspended or inactive.',
      });
    }

    if (keyRecord.status !== 'active' || keyRecord.revokedAt) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'API_KEY_REVOKED',
        message: 'API key has been revoked or rotated.',
      });
    }
    if (keyRecord.expiresAt && new Date(keyRecord.expiresAt) < new Date()) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'API_KEY_EXPIRED',
        message: 'API key has expired.',
      });
    }

    if (!boundApp) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'APPLICATION_NOT_AUTHORIZED',
        message: 'No active bound application found for this client account.',
      });
    }

    if (!license) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'INVALID_LICENSE',
        message: 'License key does not belong to this client account.',
      });
    }
    if (license.status === 'revoked') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'LICENSE_REVOKED',
        message: license.revokedReason || 'License has been revoked.',
      });
    }
    if (license.status === 'suspended') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'LICENSE_SUSPENDED',
        message: 'License is currently suspended.',
      });
    }
    if (license.status === 'cancelled' || license.status === 'pending') {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'LICENSE_NOT_ACTIVE',
        message: `License status is ${license.status}.`,
      });
    }
    if (license.status === 'expired' || (license.expiresAt && new Date(license.expiresAt) < new Date())) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'LICENSE_EXPIRED',
        message: 'License has expired. Renew subscription to continue.',
      });
    }

    // Enforce Single Active Application Binding: API key & License must both point to the current boundApp
    if (keyRecord.appId !== boundApp.id || license.appId !== boundApp.id) {
      await recordSecurityEvent({
        companyId: company.id,
        eventType: 'APPLICATION_NOT_AUTHORIZED',
        severity: 'high',
        description: `Credential/license appId (${keyRecord.appId}/${license.appId}) does not match active bound application (${boundApp.id}).`,
        requestId,
        ipAddress: req.ip || '',
      });
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'APPLICATION_NOT_AUTHORIZED',
        message: 'API credential or license is not bound to the currently active application.',
      });
    }

    // Reject calls attempting to use an older/other application ID while boundApp is active
    if (suppliedAppId !== null && Number.isFinite(suppliedAppId) && suppliedAppId !== boundApp.id) {
      await recordSecurityEvent({
        companyId: company.id,
        eventType: 'APPLICATION_ALREADY_BOUND',
        severity: 'high',
        description: `Rejected SDK request targeting appId=${suppliedAppId} while license is bound to appId=${boundApp.id} (${boundApp.name}).`,
        requestId,
        ipAddress: req.ip || '',
      });
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'APPLICATION_ALREADY_BOUND',
        message: `This account and license are actively bound to '${boundApp.name}' (App #${boundApp.id}). Application #${suppliedAppId} is not authorized.`,
      });
    }

    // Validate Registered Platform & Application Identifier against boundApp + application_platforms
    const registeredPlatforms = await db
      .select()
      .from(applicationPlatforms)
      .where(
        and(
          eq(applicationPlatforms.appId, boundApp.id),
          eq(applicationPlatforms.companyId, company.id),
          eq(applicationPlatforms.status, 'active')
        )
      );

    const platformRowsForTarget = registeredPlatforms.filter((p) => p.platform === platform);

    if (!suppliedIdentifier && (platform !== 'web' || keyRecord.environment === 'production')) {
      await recordSecurityEvent({
        companyId: company.id,
        eventType: 'APPLICATION_BINDING_MISMATCH',
        severity: 'high',
        description: `Rejected SDK request missing X-App-Identifier header (${platform}) on bound appId=${boundApp.id}.`,
        requestId,
        ipAddress: req.ip || '',
      });
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'APPLICATION_BINDING_MISMATCH',
        message: `X-App-Identifier header is required for ${platform} requests (${keyRecord.environment}).`,
      });
    }

    if (suppliedIdentifier) {
      const normalizedIdent = suppliedIdentifier.toLowerCase();
      const matchesBoundBundle =
        Boolean(boundApp.bundleId) && boundApp.bundleId.toLowerCase() === normalizedIdent;
      const matchedPlatformRow = platformRowsForTarget.find(
        (p) => p.appIdentifier.toLowerCase() === normalizedIdent
      );
      const matchedAnyActiveRow = registeredPlatforms.find(
        (p) => p.appIdentifier.toLowerCase() === normalizedIdent
      );

      const identifierAuthorized =
        platformRowsForTarget.length > 0
          ? Boolean(matchedPlatformRow) || matchesBoundBundle
          : matchesBoundBundle || Boolean(matchedAnyActiveRow) || !boundApp.bundleId;

      if (!identifierAuthorized) {
        // Check if identifier belongs to another (unbound/transferred) application of the same company
        const otherCompanyApps = await db
          .select({ id: applications.id, name: applications.name, bundleId: applications.bundleId })
          .from(applications)
          .where(eq(applications.companyId, company.id));

        const matchesOtherApp = otherCompanyApps.some(
          (oa) => oa.id !== boundApp.id && oa.bundleId.toLowerCase() === normalizedIdent
        );

        const code = matchesOtherApp ? 'APPLICATION_ALREADY_BOUND' : 'APPLICATION_BINDING_MISMATCH';
        await recordSecurityEvent({
          companyId: company.id,
          eventType: code,
          severity: 'high',
          description: `Rejected request for identifier '${suppliedIdentifier}' (${platform}); currently bound to '${boundApp.name}' (${boundApp.bundleId}).`,
          requestId,
          ipAddress: req.ip || '',
        });
        return res.status(403).json({
          success: false,
          requestId,
          errorCode: code,
          message: matchesOtherApp
            ? `License is currently bound to '${boundApp.name}'. Identifier '${suppliedIdentifier}' belongs to an unauthorized or previously transferred application.`
            : `Application identifier '${suppliedIdentifier}' does not match the bound application '${boundApp.name}'.`,
        });
      }

      if (
        matchedPlatformRow &&
        matchedPlatformRow.certFingerprint &&
        (!suppliedCertFingerprint ||
          matchedPlatformRow.certFingerprint.toLowerCase() !== suppliedCertFingerprint)
      ) {
        await recordSecurityEvent({
          companyId: company.id,
          eventType: 'APPLICATION_BINDING_MISMATCH',
          severity: 'critical',
          description: suppliedCertFingerprint
            ? `Mobile signing certificate fingerprint mismatch on appId=${boundApp.id}.`
            : `Missing required X-App-Cert-Fingerprint header on appId=${boundApp.id}.`,
          requestId,
          ipAddress: req.ip || '',
        });
        return res.status(403).json({
          success: false,
          requestId,
          errorCode: 'APPLICATION_BINDING_MISMATCH',
          message: suppliedCertFingerprint
            ? 'Registered platform signing certificate fingerprint mismatch.'
            : 'Signing certificate fingerprint header (X-App-Cert-Fingerprint) is required for this bound platform.',
        });
      }
    }

    // Active Subscription check & automatic due renewal promotion
    const promotedResult = await promotePendingSubscriptionIfDue(company.id);
    let activeSub = promotedResult.subscription;
    let activePlan = promotedResult.plan;
    if (promotedResult.promoted) {
      const refreshedLic = await db
        .select()
        .from(licenses)
        .where(eq(licenses.id, license.id))
        .limit(1);
      if (refreshedLic[0]) {
        license = refreshedLic[0];
      }
    }

    if (!activeSub || (activeSub.expiresAt && new Date(activeSub.expiresAt) < new Date())) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'SUBSCRIPTION_INACTIVE',
        message: 'No active subscription found for this client account.',
      });
    }

    if (
      keyRecord.environment === 'production' &&
      license.tier === 'free' &&
      (!activePlan || activePlan.billingCycle === 'free')
    ) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'PRODUCTION_ENTITLEMENT_REQUIRED',
        message: 'Production API keys require an active paid or enterprise subscription.',
      });
    }

    if (!license.allowedPlatforms.includes(platform)) {
      return res.status(403).json({
        success: false,
        requestId,
        errorCode: 'PLATFORM_NOT_LICENSED',
        message: `Platform '${platform}' is not enabled under this license.`,
      });
    }

    // Strict explicit domain/origin allowlist check for web requests (ignores any legacy '*' entries)
    if (platform === 'web') {
      const webOrigins = platformRowsForTarget.flatMap((p) => p.allowedOrigins || []);
      const allowlist = [...(boundApp.allowedDomains || []), ...webOrigins];
      const domainCheck = isWebOriginAuthorized({
        originHeader: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        refererHeader: typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
        allowlist,
        appIdentifierFallback: boundApp.primaryPlatform === 'web' ? boundApp.bundleId : undefined,
        environment: keyRecord.environment === 'production' ? 'production' : 'development',
      });
      if (!domainCheck.allowed) {
        await recordSecurityEvent({
          companyId: company.id,
          eventType: 'DOMAIN_NOT_ALLOWED',
          severity: keyRecord.environment === 'production' ? 'high' : 'medium',
          description: `Blocked web SDK request from origin '${domainCheck.inspectedOrigin}' on appId=${boundApp.id}: ${domainCheck.reason}`,
          requestId,
          ipAddress: req.ip || '',
        });
        return res.status(403).json({
          success: false,
          requestId,
          errorCode: 'DOMAIN_NOT_ALLOWED',
          message: domainCheck.reason,
        });
      }
    }

    // Monthly API quota check across the entire company account (preserves consumed quota across SDK Transfers)
    const periodKey = currentPeriodKey();
    const quotaRows = await db
      .select({
        totalCalls: sql<number>`coalesce(sum(${usageRecords.apiCalls}), 0)::int`,
      })
      .from(usageRecords)
      .where(and(eq(usageRecords.companyId, company.id), eq(usageRecords.periodKey, periodKey)));

    const currentCalls = Number(quotaRows[0]?.totalCalls ?? 0);
    if (currentCalls >= license.apiLimitMonthly) {
      return res.status(429).json({
        success: false,
        requestId,
        errorCode: 'QUOTA_EXCEEDED',
        message: `Monthly API quota (${license.apiLimitMonthly}) reached.`,
      });
    }

    // Update lastUsedAt & lastActivityAt timestamps asynchronously
    const nowTs = new Date();
    db.update(apiKeys).set({ lastUsedAt: nowTs }).where(eq(apiKeys.id, keyRecord.id)).catch(() => {});
    db.update(licenses).set({ lastUsedAt: nowTs }).where(eq(licenses.id, license.id)).catch(() => {});
    db.update(companies).set({ lastActivityAt: nowTs }).where(eq(companies.id, company.id)).catch(() => {});

    req.sdkContext = {
      apiKey: keyRecord,
      application: boundApp,
      company,
      license,
      subscription: activeSub,
      plan: activePlan,
      platform,
      periodKey,
      appIdentifier: suppliedIdentifier || boundApp.bundleId || 'default',
    };

    next();
  } catch (err) {
    console.error('SDK auth verification failed:', err);
    return res.status(500).json({
      success: false,
      requestId,
      errorCode: 'INTERNAL_AUTH_ERROR',
      message: 'Failed to validate SDK credentials.',
    });
  }
}
