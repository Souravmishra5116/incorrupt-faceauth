import { Router } from 'express';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  users,
  companies,
  companyMembers,
  plans,
  subscriptions,
  applications,
  applicationPlatforms,
  licenses,
  apiKeys,
  termsAcceptanceRecords,
  subscriptionChangeHistory,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  createTotpSetup,
  decryptSensitive,
  encryptSensitive,
  generateApiKey,
  generateLicenseKey,
  verifyTotpCode,
} from '../services/crypto.ts';
import { createNotification, writeAuditLog } from '../services/auditService.ts';
import { findCountryByName } from '../../shared/countries.ts';
import { buildExplicitWebAllowlist } from '../services/domainSecurity.ts';

export const authRouter = Router();

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const memberships = await db
      .select({
        memberRole: companyMembers.role,
        company: companies,
      })
      .from(companyMembers)
      .innerJoin(companies, eq(companyMembers.companyId, companies.id))
      .where(eq(companyMembers.userId, dbUser.id));

    res.json({
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        role: dbUser.role,
        emailVerified: dbUser.emailVerified,
        totpEnabled: dbUser.totpEnabled,
        status: dbUser.status,
        mobileCountryCode: dbUser.mobileCountryCode,
        mobileNumber: dbUser.mobileNumber,
        country: dbUser.country,
        lastLoginAt: dbUser.lastLoginAt,
        lastActivityAt: dbUser.lastActivityAt,
        ownerOrganization: dbUser.role === 'super_admin' ? 'INCORRUPT PRIVATE LIMITED' : undefined,
      },
      companies: memberships.map((m) => ({
        ...m.company,
        memberRole: m.memberRole,
      })),
      canClaimSuperAdmin: false,
    });
  } catch (err) {
    console.error('GET /api/auth/me error:', err);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

authRouter.post('/claim-super-admin', requireAuth, async (req: AuthRequest, res) => {
  await writeAuditLog({
    actorUid: req.dbUser!.uid,
    actorEmail: req.dbUser!.email,
    actorRole: req.dbUser!.role,
    action: 'BLOCKED_SUPER_ADMIN_CLAIM_ATTEMPT',
    resourceType: 'user',
    resourceId: String(req.dbUser!.id),
    ipAddress: req.ip || '',
  });
  return res.status(403).json({
    error: 'Forbidden: Owner / Super Admin privileges cannot be self-claimed. Provisioning is restricted to INCORRUPT PRIVATE LIMITED.',
  });
});

async function handleRegisterCompany(req: AuthRequest, res: any) {
  try {
    const {
      clientName,
      companyName,
      name,
      applicationName,
      email,
      mobileCountryCode,
      mobileNumber,
      country,
      gstNumber,
      planId,
      termsAccepted,
      termsVersion,
      website,
      billingEmail,
      platform,
      appIdentifier,
      allowedDomains,
    } = req.body as {
      clientName?: string;
      companyName?: string;
      name?: string;
      applicationName?: string;
      email?: string;
      mobileCountryCode?: string;
      mobileNumber?: string;
      country?: string;
      gstNumber?: string;
      planId?: number;
      termsAccepted?: boolean;
      termsVersion?: string;
      website?: string;
      billingEmail?: string;
      platform?: string;
      appIdentifier?: string;
      allowedDomains?: string[] | string;
    };

    const resolvedCompanyName = (companyName || name || '').trim();
    const resolvedClientName = (clientName || req.dbUser!.displayName || '').trim();
    const resolvedAppName = (applicationName || '').trim();
    const resolvedCountryCode = (mobileCountryCode || '').trim();
    const resolvedMobile = (mobileNumber || '').replace(/\D/g, '').trim();
    const resolvedCountryInput = (country || '').trim();
    const matchedCountry = findCountryByName(resolvedCountryInput);
    const resolvedCountry = matchedCountry?.name || resolvedCountryInput;
    const resolvedGst = (gstNumber || '').trim().toUpperCase();
    const resolvedPlatform = ['web', 'android', 'ios', 'flutter', 'react-native'].includes(
      (platform || 'web').trim().toLowerCase()
    )
      ? (platform || 'web').trim().toLowerCase()
      : 'web';

    if (resolvedClientName.length < 2) {
      return res.status(400).json({ error: 'Client Name must be at least 2 characters.' });
    }
    if (resolvedCompanyName.length < 2) {
      return res.status(400).json({ error: 'Company Name must be at least 2 characters.' });
    }
    if (resolvedAppName.length < 2) {
      return res.status(400).json({ error: 'Application Name must be at least 2 characters.' });
    }
    if (email && email.trim().toLowerCase() !== req.dbUser!.email.toLowerCase()) {
      return res.status(400).json({ error: 'Registration email must match your verified Google account.' });
    }
    if (!resolvedCountryCode || !/^\+\d{1,4}$/.test(resolvedCountryCode)) {
      return res.status(400).json({ error: 'Valid Mobile Country Code (e.g. +91, +1) is required.' });
    }
    if (resolvedMobile.length < 6 || resolvedMobile.length > 15) {
      return res.status(400).json({ error: 'Mobile Number must contain 6 to 15 digits.' });
    }
    if (!matchedCountry || resolvedCountry.toLowerCase() === 'other') {
      return res.status(400).json({ error: 'Please select a valid country from the global ISO country directory.' });
    }
    if (resolvedGst && !GSTIN_REGEX.test(resolvedGst)) {
      return res.status(400).json({
        error: 'Invalid GST Number format. Leave blank if not applicable, or enter a valid 15-character GSTIN.',
      });
    }

    const allowlistRes = buildExplicitWebAllowlist({
      platform: resolvedPlatform,
      allowedDomainsInput: allowedDomains,
      appIdentifier,
      website,
      requestOrigin:
        (typeof req.headers.origin === 'string' && req.headers.origin) ||
        (typeof req.headers.referer === 'string' && req.headers.referer) ||
        undefined,
    });
    if (!allowlistRes.ok) {
      return res.status(400).json({ errorCode: 'WILDCARD_DOMAIN_NOT_ALLOWED', error: allowlistRes.error });
    }
    if (resolvedPlatform === 'web' && allowlistRes.allowlist.length === 0) {
      return res.status(400).json({
        errorCode: 'DOMAIN_ALLOWLIST_REQUIRED',
        error: 'Web applications require an explicit domain or origin (via Application Domain, Allowed Domains, or Company Website).',
      });
    }
    if (!termsAccepted) {
      return res.status(400).json({ error: 'You must accept the Terms & Conditions to complete registration.' });
    }

    // Prevent duplicate active workspace registration for the same client user
    const existingMemberships = await db
      .select({ company: companies })
      .from(companyMembers)
      .innerJoin(companies, eq(companyMembers.companyId, companies.id))
      .where(eq(companyMembers.userId, req.dbUser!.id));

    const activeExisting = existingMemberships.find((m) => m.company.status !== 'deleted');
    if (activeExisting) {
      return res.status(409).json({
        errorCode: 'ALREADY_REGISTERED',
        error: 'Your Google account is already registered to a company workspace.',
        company: activeExisting.company,
      });
    }

    // Resolve selected subscription plan
    let selectedPlan: typeof plans.$inferSelect | undefined;
    if (planId) {
      const found = await db
        .select()
        .from(plans)
        .where(and(eq(plans.id, Number(planId)), eq(plans.isActive, true), eq(plans.status, 'active')))
        .limit(1);
      selectedPlan = found[0];
      if (!selectedPlan) {
        return res.status(400).json({ error: 'Selected subscription plan is unavailable or inactive.' });
      }
    } else {
      const freePlans = await db
        .select()
        .from(plans)
        .where(and(eq(plans.billingCycle, 'free'), eq(plans.isActive, true)))
        .limit(1);
      selectedPlan = freePlans[0];
    }

    const isPaidSelection = Boolean(selectedPlan && selectedPlan.billingCycle !== 'free' && selectedPlan.priceCents > 0);
    const baseSlug = resolvedCompanyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const slug = `${baseSlug || 'org'}-${Date.now().toString(36)}`;

    const result = await db.transaction(async (tx) => {
      const now = new Date();
      const [insertedCompany] = await tx
        .insert(companies)
        .values({
          name: resolvedCompanyName,
          clientName: resolvedClientName,
          registeredApplicationName: resolvedAppName,
          slug,
          website: (website || '').trim(),
          country: resolvedCountry,
          mobileCountryCode: resolvedCountryCode,
          mobileNumber: resolvedMobile,
          gstNumber: resolvedGst,
          billingEmail: (billingEmail || req.dbUser!.email).trim(),
          contactEmail: req.dbUser!.email,
          status: 'active',
          termsAccepted: true,
          termsAcceptedAt: now,
          termsVersion: termsVersion || 'v1.0',
          retentionDays: 90,
          ownerUid: req.dbUser!.uid,
          lastActivityAt: now,
        })
        .returning();

      const clientCode = `CLT-${String(1000 + insertedCompany.id)}`;
      const companyCode = `CMP-${String(1000 + insertedCompany.id)}`;
      const [company] = await tx
        .update(companies)
        .set({ clientCode, companyCode })
        .where(eq(companies.id, insertedCompany.id))
        .returning();

      await tx
        .update(users)
        .set({
          displayName: resolvedClientName,
          mobileCountryCode: resolvedCountryCode,
          mobileNumber: resolvedMobile,
          country: resolvedCountry,
          lastLoginAt: now,
          lastActivityAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, req.dbUser!.id));

      await tx.insert(companyMembers).values({
        companyId: company.id,
        userId: req.dbUser!.id,
        role: 'owner',
      });

      await tx.insert(termsAcceptanceRecords).values({
        companyId: company.id,
        userId: req.dbUser!.id,
        userUid: req.dbUser!.uid,
        userEmail: req.dbUser!.email,
        termsVersion: termsVersion || 'v1.0',
        accepted: true,
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
        acceptedAt: now,
      });

      let subscription: typeof subscriptions.$inferSelect | null = null;
      if (selectedPlan) {
        const [sub] = await tx
          .insert(subscriptions)
          .values({
            companyId: company.id,
            planId: selectedPlan.id,
            status: isPaidSelection ? 'pending' : 'active',
            startsAt: now,
            expiresAt: null,
            adminNotes: isPaidSelection ? 'Awaiting manual payment approval after registration' : 'Free Sandbox activated on registration',
          })
          .returning();
        subscription = sub;

        await tx.insert(subscriptionChangeHistory).values({
          companyId: company.id,
          subscriptionId: sub.id,
          previousPlanId: null,
          previousPlanName: 'None',
          newPlanId: selectedPlan.id,
          newPlanName: selectedPlan.name,
          actionType: 'initial',
          applyTiming: 'immediate',
          previousSnapshot: {},
          newSnapshot: {
            planId: selectedPlan.id,
            planName: selectedPlan.name,
            status: sub.status,
            billingCycle: selectedPlan.billingCycle,
          },
          reason: isPaidSelection ? 'Client selected paid plan at registration (pending approval)' : 'Client registered on Free Sandbox plan',
          adminUid: req.dbUser!.uid,
          adminEmail: req.dbUser!.email,
        });
      }

      const defaultIdentifier =
        (appIdentifier || '').trim() ||
        (resolvedPlatform === 'web'
          ? allowlistRes.allowlist[0]
          : `com.${slug.replace(/-/g, '')}.app`);
      const explicitAllowlist = resolvedPlatform === 'web' ? allowlistRes.allowlist : allowlistRes.allowlist;

      const [app] = await tx
        .insert(applications)
        .values({
          companyId: company.id,
          name: resolvedAppName,
          description: 'Primary bound application created on onboarding',
          bundleId: defaultIdentifier,
          allowedDomains: explicitAllowlist,
          platforms: selectedPlan?.allowedPlatforms ?? ['web', 'android', 'ios', 'flutter', 'react-native'],
          primaryPlatform: resolvedPlatform,
          isActiveBinding: true,
          boundAt: now,
          gpsEnabled: selectedPlan?.gpsEnabled ?? true,
          gpsRequired: false,
          livenessMode: 'layered',
          matchThreshold: 0.78,
          duplicateThreshold: 0.88,
          duplicateDetectionEnabled: selectedPlan?.duplicateDetectionEnabled ?? true,
        })
        .returning();

      await tx.insert(applicationPlatforms).values({
        companyId: company.id,
        appId: app.id,
        platform: app.primaryPlatform,
        appIdentifier: defaultIdentifier,
        allowedOrigins: explicitAllowlist,
        status: 'active',
      });

      const licenseKey = generateLicenseKey('free');
      const [license] = await tx
        .insert(licenses)
        .values({
          companyId: company.id,
          appId: app.id,
          subscriptionId: subscription?.id ?? null,
          licenseKey,
          tier: 'free',
          status: isPaidSelection ? 'pending' : 'active',
          allowedPlatforms: selectedPlan?.allowedPlatforms ?? ['web', 'android', 'ios', 'flutter', 'react-native'],
          deviceLimit: selectedPlan?.deviceLimit ?? 15,
          apiLimitMonthly: selectedPlan?.apiLimitMonthly ?? 5000,
          authLimitMonthly: selectedPlan?.authLimitMonthly ?? 1000,
          enrollmentLimitMonthly: selectedPlan?.enrollmentLimitMonthly ?? 1000,
          appLimit: selectedPlan?.appLimit ?? 1,
          gpsAccess: selectedPlan?.gpsEnabled ?? true,
          livenessAccess: selectedPlan?.livenessEnabled ?? true,
          duplicateDetectionEnabled: selectedPlan?.duplicateDetectionEnabled ?? true,
          voiceInstructionsEnabled: selectedPlan?.voiceInstructionsEnabled ?? true,
          maxTransferCount: selectedPlan?.transferLimit ?? 5,
        })
        .returning();

      const devKey = generateApiKey('development');
      await tx.insert(apiKeys).values({
        companyId: company.id,
        appId: app.id,
        name: 'Primary SDK Credential',
        environment: 'development',
        keyPrefix: devKey.keyPrefix,
        keyHash: devKey.keyHash,
        status: 'active',
      });

      return {
        company,
        app,
        license,
        subscription,
        plan: selectedPlan || null,
        requiresPaymentApproval: isPaidSelection,
        initialApiKey: devKey.rawKey,
      };
    });

    await createNotification({
      companyId: result.company.id,
      title: result.requiresPaymentApproval ? 'Workspace Created · Payment Pending' : 'Workspace Provisioned',
      message: result.requiresPaymentApproval
        ? `Welcome to INCORRUPT FaceAuth SDK! Please submit manual payment proof for ${result.plan?.name} in Billing to activate your paid license.`
        : `Welcome to INCORRUPT FaceAuth SDK! Your primary bound application (${result.app.name}) and development license (${result.license.licenseKey}) are active.`,
      type: result.requiresPaymentApproval ? 'info' : 'success',
    });

    await writeAuditLog({
      companyId: result.company.id,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'COMPANY_REGISTERED',
      resourceType: 'company',
      resourceId: String(result.company.id),
      metadata: {
        clientCode: result.company.clientCode,
        companyCode: result.company.companyCode,
        planId: result.plan?.id,
        requiresPaymentApproval: result.requiresPaymentApproval,
      },
      ipAddress: req.ip || '',
    });

    res.status(201).json(result);
  } catch (err) {
    console.error('Company registration failed:', err);
    res.status(500).json({ error: 'Failed to register company workspace' });
  }
}

authRouter.post('/register-company', requireAuth, handleRegisterCompany);
authRouter.post('/register', requireAuth, handleRegisterCompany);

authRouter.post('/2fa/setup', requireAuth, async (req: AuthRequest, res) => {
  try {
    const setup = await createTotpSetup(req.dbUser!.email);
    const encrypted = encryptSensitive(setup.secretBase32);

    await db
      .update(users)
      .set({
        totpSecretEnc: encrypted.ciphertext,
        totpIv: encrypted.iv,
        totpTag: encrypted.authTag,
        totpEnabled: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.dbUser!.id));

    res.json({
      qrDataUrl: setup.qrDataUrl,
      manualSecret: setup.secretBase32,
      otpauthUrl: setup.otpauthUrl,
    });
  } catch (err) {
    console.error('2FA setup failed:', err);
    res.status(500).json({ error: 'Failed to initialize 2FA setup' });
  }
});

authRouter.post('/2fa/verify', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { code } = req.body as { code?: string };
    const user = req.dbUser!;
    if (!code || !user.totpSecretEnc || !user.totpIv || !user.totpTag) {
      return res.status(400).json({ error: '2FA setup has not been initiated.' });
    }
    const secretBase32 = decryptSensitive(user.totpSecretEnc, user.totpIv, user.totpTag);
    if (!verifyTotpCode(secretBase32, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    }

    await db
      .update(users)
      .set({ totpEnabled: true, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await writeAuditLog({
      actorUid: user.uid,
      actorEmail: user.email,
      actorRole: user.role,
      action: '2FA_ENABLED',
      resourceType: 'user',
      resourceId: String(user.id),
      ipAddress: req.ip || '',
    });

    res.json({ totpEnabled: true });
  } catch (err) {
    console.error('2FA verification failed:', err);
    res.status(500).json({ error: 'Failed to verify 2FA code' });
  }
});

authRouter.post('/2fa/disable', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(users)
      .set({
        totpEnabled: false,
        totpSecretEnc: null,
        totpIv: null,
        totpTag: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.dbUser!.id));

    res.json({ totpEnabled: false });
  } catch (err) {
    console.error('2FA disable failed:', err);
    res.status(500).json({ error: 'Failed to disable 2FA' });
  }
});
