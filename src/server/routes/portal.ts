import crypto from 'node:crypto';
import { Router } from 'express';
import { eq, and, desc, count, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  companies,
  applications,
  applicationPlatforms,
  applicationTransferLogs,
  licenses,
  apiKeys,
  devices,
  faceTemplates,
  authSessions,
  usageRecords,
  subscriptions,
  plans,
  platformSettings,
  duplicateDetectionEvents,
  verificationDeletionRequests,
  deletionAuditLogs,
  securityEvents,
} from '../../db/schema.ts';
import { DEFAULT_TESTING_LAB_CONFIG } from '../../db/seed.ts';
import {
  isRecentAuth,
  requireAuth,
  requireCompanyContext,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  computeEntitlementFingerprint,
  decryptSensitive,
  generateApiKey,
  signOfflineEntitlement,
  verifyTotpCode,
} from '../services/crypto.ts';
import { promotePendingSubscriptionIfDue } from '../services/subscriptionLifecycle.ts';
import {
  createNotification,
  recordSecurityEvent,
  writeAuditLog,
} from '../services/auditService.ts';
import {
  buildExplicitWebAllowlist,
  validateAndNormalizeAllowlist,
} from '../services/domainSecurity.ts';

export const portalRouter = Router();

portalRouter.use(requireAuth, requireCompanyContext);

const ALLOWED_DELETION_REASONS = new Set([
  'incorrect_verification',
  'duplicate_record',
  'wrong_user_id',
  'test_development',
  'user_requested',
  'privacy_removal',
  'other',
]);

async function getPlatformGovernanceConfig() {
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'testing_lab_config'))
    .limit(1);
  return { ...DEFAULT_TESTING_LAB_CONFIG, ...(row?.value || {}) };
}

portalRouter.get('/company', async (req: AuthRequest, res) => {
  res.json({ company: req.companyContext!.company });
});

portalRouter.patch('/company', async (req: AuthRequest, res) => {
  try {
    const company = req.companyContext!.company;
    const { name, website, country, billingEmail, retentionDays } = req.body as {
      name?: string;
      website?: string;
      country?: string;
      billingEmail?: string;
      retentionDays?: number;
    };

    const safeRetention =
      typeof retentionDays === 'number' && retentionDays >= 1 && retentionDays <= 3650
        ? Math.floor(retentionDays)
        : company.retentionDays;

    const [updated] = await db
      .update(companies)
      .set({
        name: name?.trim() || company.name,
        website: website !== undefined ? website.trim() : company.website,
        country: country?.trim() || company.country,
        billingEmail: billingEmail?.trim() || company.billingEmail,
        retentionDays: safeRetention,
        updatedAt: new Date(),
      })
      .where(eq(companies.id, company.id))
      .returning();

    await writeAuditLog({
      companyId: company.id,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'COMPANY_UPDATED',
      resourceType: 'company',
      resourceId: String(company.id),
      ipAddress: req.ip || '',
    });

    res.json({ company: updated });
  } catch (err) {
    console.error('Update company error:', err);
    res.status(500).json({ error: 'Failed to update company profile' });
  }
});

portalRouter.get('/apps', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    await promotePendingSubscriptionIfDue(companyId);
    const [appRows, platformRows, licenseRows] = await Promise.all([
      db
        .select()
        .from(applications)
        .where(eq(applications.companyId, companyId))
        .orderBy(desc(applications.isActiveBinding), desc(applications.createdAt)),
      db
        .select()
        .from(applicationPlatforms)
        .where(eq(applicationPlatforms.companyId, companyId))
        .orderBy(applicationPlatforms.createdAt),
      db
        .select()
        .from(licenses)
        .where(eq(licenses.companyId, companyId))
        .orderBy(desc(licenses.createdAt)),
    ]);

    const activeApp =
      appRows.find((a) => a.isActiveBinding && a.status === 'active') ||
      appRows.find((a) => a.status === 'active') ||
      null;

    const enriched = appRows.map((a) => ({
      ...a,
      registeredPlatforms: platformRows.filter((p) => p.appId === a.id),
    }));

    res.json({
      applications: enriched,
      activeApplication: activeApp
        ? {
            ...activeApp,
            registeredPlatforms: platformRows.filter((p) => p.appId === activeApp.id),
          }
        : null,
      license: licenseRows[0] ?? null,
    });
  } catch (err) {
    console.error('List apps error:', err);
    res.status(500).json({ error: 'Failed to list applications' });
  }
});

// Single Active Application Enforcement: reject second active app creation; direct user to Transfer SDK
portalRouter.post('/apps', async (req: AuthRequest, res) => {
  try {
    const company = req.companyContext!.company;
    const {
      name,
      description,
      bundleId,
      primaryPlatform,
      allowedDomains,
      platforms,
      gpsEnabled,
      gpsRequired,
      geofenceLat,
      geofenceLng,
      geofenceRadiusM,
      gpsAccuracyThresholdM,
      livenessMode,
      requiredChallenges,
      voiceLanguage,
      matchThreshold,
      duplicateThreshold,
      duplicateDetectionEnabled,
    } = req.body as Record<string, unknown>;

    if (typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Application name is required.' });
    }

    const existingActive = await db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.companyId, company.id),
          eq(applications.isActiveBinding, true),
          eq(applications.status, 'active')
        )
      )
      .limit(1);

    if (existingActive.length > 0) {
      await recordSecurityEvent({
        companyId: company.id,
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        eventType: 'APPLICATION_ALREADY_BOUND',
        severity: 'medium',
        description: `Blocked creating additional application '${name.trim()}' while '${existingActive[0].name}' is bound.`,
        ipAddress: req.ip || '',
      });
      return res.status(409).json({
        errorCode: 'APPLICATION_ALREADY_BOUND',
        error: `Single-Application License Policy: Your account is already bound to '${existingActive[0].name}'. Use "Transfer SDK to Another Application" to switch applications.`,
        boundApplication: existingActive[0],
      });
    }

    const activeSubs = await db
      .select({ sub: subscriptions, plan: plans })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(and(eq(subscriptions.companyId, company.id), eq(subscriptions.status, 'active')))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);

    const activePlan = activeSubs[0]?.plan;
    const tier =
      !activePlan || activePlan.billingCycle === 'free'
        ? 'free'
        : activePlan.billingCycle === 'enterprise'
          ? 'enterprise'
          : 'paid';
    const plat = typeof primaryPlatform === 'string' && primaryPlatform.trim() ? primaryPlatform.trim().toLowerCase() : 'web';
    const allowlistRes = buildExplicitWebAllowlist({
      platform: plat,
      allowedDomainsInput: allowedDomains,
      appIdentifier: typeof bundleId === 'string' ? bundleId : undefined,
      website: company.website,
      requestOrigin:
        (typeof req.headers.origin === 'string' && req.headers.origin) ||
        (typeof req.headers.referer === 'string' && req.headers.referer) ||
        undefined,
    });
    if (!allowlistRes.ok) {
      return res.status(400).json({ errorCode: 'WILDCARD_DOMAIN_NOT_ALLOWED', error: allowlistRes.error });
    }
    if (plat === 'web' && allowlistRes.allowlist.length === 0) {
      return res.status(400).json({
        errorCode: 'DOMAIN_ALLOWLIST_REQUIRED',
        error: 'Explicit allowed domains or origins are required for Web applications.',
      });
    }
    const cleanIdentifier =
      typeof bundleId === 'string' && bundleId.trim()
        ? bundleId.trim()
        : plat === 'web'
          ? allowlistRes.allowlist[0]
          : `com.${company.slug.replace(/-/g, '')}.app`;

    const created = await db.transaction(async (tx) => {
      const [app] = await tx
        .insert(applications)
        .values({
          companyId: company.id,
          name: name.trim(),
          description: typeof description === 'string' ? description.trim() : '',
          bundleId: cleanIdentifier,
          allowedDomains: allowlistRes.allowlist,
          platforms: Array.isArray(platforms)
            ? platforms.map(String)
            : ['web', 'android', 'ios', 'flutter', 'react-native'],
          primaryPlatform: plat,
          isActiveBinding: true,
          boundAt: new Date(),
          gpsEnabled: gpsEnabled !== undefined ? Boolean(gpsEnabled) : true,
          gpsRequired: Boolean(gpsRequired),
          geofenceLat: typeof geofenceLat === 'number' ? geofenceLat : null,
          geofenceLng: typeof geofenceLng === 'number' ? geofenceLng : null,
          geofenceRadiusM: typeof geofenceRadiusM === 'number' ? geofenceRadiusM : 500,
          gpsAccuracyThresholdM:
            typeof gpsAccuracyThresholdM === 'number' && gpsAccuracyThresholdM >= 10
              ? Math.floor(gpsAccuracyThresholdM)
              : 300,
          livenessMode:
            livenessMode === 'passive' || livenessMode === 'active' || livenessMode === 'layered'
              ? livenessMode
              : 'layered',
          requiredChallenges:
            Array.isArray(requiredChallenges) && requiredChallenges.length > 0
              ? requiredChallenges.map(String)
              : ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
          voiceLanguage:
            voiceLanguage === 'en' || voiceLanguage === 'hi' || voiceLanguage === 'hinglish'
              ? voiceLanguage
              : 'en',
          matchThreshold:
            typeof matchThreshold === 'number' && matchThreshold >= 0.5 && matchThreshold <= 0.98
              ? matchThreshold
              : 0.78,
          duplicateThreshold:
            typeof duplicateThreshold === 'number' && duplicateThreshold >= 0.6 && duplicateThreshold <= 0.98
              ? duplicateThreshold
              : 0.88,
          duplicateDetectionEnabled:
            duplicateDetectionEnabled !== undefined ? Boolean(duplicateDetectionEnabled) : true,
        })
        .returning();

      await tx.insert(applicationPlatforms).values({
        companyId: company.id,
        appId: app.id,
        platform: plat,
        appIdentifier: cleanIdentifier,
        allowedOrigins: allowlistRes.allowlist,
        status: 'active',
      });

      // Reuse existing company license if present, otherwise insert one
      const existingLicenses = await tx
        .select()
        .from(licenses)
        .where(eq(licenses.companyId, company.id))
        .limit(1);

      let licenseRow: typeof licenses.$inferSelect;
      if (existingLicenses.length > 0) {
        const [updLic] = await tx
          .update(licenses)
          .set({ appId: app.id, status: 'active' })
          .where(eq(licenses.id, existingLicenses[0].id))
          .returning();
        licenseRow = updLic;
      } else {
        const { generateLicenseKey } = await import('../services/crypto.ts');
        const [insLic] = await tx
          .insert(licenses)
          .values({
            companyId: company.id,
            appId: app.id,
            subscriptionId: activeSubs[0]?.sub.id ?? null,
            licenseKey: generateLicenseKey(tier),
            tier,
            status: 'active',
            allowedPlatforms: activePlan?.allowedPlatforms ?? ['web', 'android', 'ios', 'flutter', 'react-native'],
            deviceLimit: activePlan?.deviceLimit ?? 15,
            apiLimitMonthly: activePlan?.apiLimitMonthly ?? 5000,
            authLimitMonthly: activePlan?.authLimitMonthly ?? 1000,
            maxTransferCount: activePlan?.transferLimit ?? 5,
            expiresAt: activeSubs[0]?.sub.expiresAt ?? null,
          })
          .returning();
        licenseRow = insLic;
      }

      return { app, license: licenseRow };
    });

    await writeAuditLog({
      companyId: company.id,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'APPLICATION_BOUND',
      resourceType: 'application',
      resourceId: String(created.app.id),
      ipAddress: req.ip || '',
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create app error:', err);
    res.status(500).json({ error: 'Failed to register bound application' });
  }
});

portalRouter.patch('/apps/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const appId = Number(req.params.id);
    const body = req.body as Record<string, unknown>;

    const [existing] = await db
      .select()
      .from(applications)
      .where(and(eq(applications.id, appId), eq(applications.companyId, companyId)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'Application not found' });
    }

    let validatedDomains = existing.allowedDomains;
    if (body.allowedDomains !== undefined) {
      const parsed = validateAndNormalizeAllowlist(body.allowedDomains);
      if (!parsed.ok) {
        return res.status(400).json({ errorCode: 'WILDCARD_DOMAIN_NOT_ALLOWED', error: parsed.error });
      }
      if (existing.primaryPlatform === 'web' && parsed.values.length === 0) {
        return res.status(400).json({
          errorCode: 'DOMAIN_ALLOWLIST_REQUIRED',
          error: 'At least one explicit domain or origin is required for Web applications.',
        });
      }
      validatedDomains = parsed.values;
    }

    const [updated] = await db
      .update(applications)
      .set({
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
        description:
          typeof body.description === 'string' ? body.description.trim() : existing.description,
        bundleId: typeof body.bundleId === 'string' ? body.bundleId.trim() : existing.bundleId,
        allowedDomains: validatedDomains,
        platforms: Array.isArray(body.platforms) ? body.platforms.map(String) : existing.platforms,
        gpsEnabled: body.gpsEnabled !== undefined ? Boolean(body.gpsEnabled) : existing.gpsEnabled,
        gpsRequired: body.gpsRequired !== undefined ? Boolean(body.gpsRequired) : existing.gpsRequired,
        geofenceLat:
          body.geofenceLat === null
            ? null
            : typeof body.geofenceLat === 'number'
              ? body.geofenceLat
              : existing.geofenceLat,
        geofenceLng:
          body.geofenceLng === null
            ? null
            : typeof body.geofenceLng === 'number'
              ? body.geofenceLng
              : existing.geofenceLng,
        geofenceRadiusM:
          typeof body.geofenceRadiusM === 'number' ? body.geofenceRadiusM : existing.geofenceRadiusM,
        gpsAccuracyThresholdM:
          typeof body.gpsAccuracyThresholdM === 'number' && body.gpsAccuracyThresholdM >= 10
            ? Math.floor(body.gpsAccuracyThresholdM)
            : existing.gpsAccuracyThresholdM,
        livenessMode:
          body.livenessMode === 'passive' ||
          body.livenessMode === 'active' ||
          body.livenessMode === 'layered'
            ? body.livenessMode
            : existing.livenessMode,
        requiredChallenges:
          Array.isArray(body.requiredChallenges) && body.requiredChallenges.length > 0
            ? body.requiredChallenges.map(String)
            : existing.requiredChallenges,
        voiceLanguage:
          body.voiceLanguage === 'en' || body.voiceLanguage === 'hi' || body.voiceLanguage === 'hinglish'
            ? body.voiceLanguage
            : existing.voiceLanguage,
        matchThreshold:
          typeof body.matchThreshold === 'number' &&
          body.matchThreshold >= 0.5 &&
          body.matchThreshold <= 0.98
            ? body.matchThreshold
            : existing.matchThreshold,
        duplicateThreshold:
          typeof body.duplicateThreshold === 'number' &&
          body.duplicateThreshold >= 0.6 &&
          body.duplicateThreshold <= 0.98
            ? body.duplicateThreshold
            : existing.duplicateThreshold,
        duplicateDetectionEnabled:
          body.duplicateDetectionEnabled !== undefined
            ? Boolean(body.duplicateDetectionEnabled)
            : existing.duplicateDetectionEnabled,
        status:
          body.status === 'active' || body.status === 'disabled' ? body.status : existing.status,
        updatedAt: new Date(),
      })
      .where(and(eq(applications.id, appId), eq(applications.companyId, companyId)))
      .returning();

    res.json({ application: updated });
  } catch (err) {
    console.error('Update app error:', err);
    res.status(500).json({ error: 'Failed to update application' });
  }
});

// Multi-platform registrations under the single bound application
portalRouter.get('/apps/:id/platforms', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const appId = Number(req.params.id);
  const rows = await db
    .select()
    .from(applicationPlatforms)
    .where(and(eq(applicationPlatforms.appId, appId), eq(applicationPlatforms.companyId, companyId)))
    .orderBy(applicationPlatforms.createdAt);
  res.json({ platforms: rows });
});

portalRouter.post('/apps/:id/platforms', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const appId = Number(req.params.id);
    const { platform, appIdentifier, certFingerprint, allowedOrigins } = req.body as {
      platform?: string;
      appIdentifier?: string;
      certFingerprint?: string;
      allowedOrigins?: string[];
    };

    const allowed = new Set(['web', 'android', 'ios', 'flutter', 'react-native']);
    const cleanPlat = (platform || '').trim().toLowerCase();
    if (!allowed.has(cleanPlat) || !appIdentifier || appIdentifier.trim().length < 3) {
      return res.status(400).json({ error: 'Valid platform and application identifier (domain / package / bundle ID) are required.' });
    }

    const [app] = await db
      .select()
      .from(applications)
      .where(and(eq(applications.id, appId), eq(applications.companyId, companyId)))
      .limit(1);
    if (!app || !app.isActiveBinding || app.status !== 'active') {
      return res.status(403).json({
        errorCode: 'APPLICATION_NOT_AUTHORIZED',
        error: 'Platforms can only be registered under your currently active bound application.',
      });
    }

    const parsedOrigins = buildExplicitWebAllowlist({
      platform: cleanPlat,
      allowedDomainsInput: allowedOrigins,
      appIdentifier: appIdentifier.trim(),
    });
    if (!parsedOrigins.ok) {
      return res.status(400).json({ errorCode: 'WILDCARD_DOMAIN_NOT_ALLOWED', error: parsedOrigins.error });
    }
    if (cleanPlat === 'web' && parsedOrigins.allowlist.length === 0) {
      return res.status(400).json({
        errorCode: 'DOMAIN_ALLOWLIST_REQUIRED',
        error: 'Explicit allowed origins or valid web domain identifier required for Web platform registration.',
      });
    }

    const [created] = await db
      .insert(applicationPlatforms)
      .values({
        companyId,
        appId,
        platform: cleanPlat,
        appIdentifier: appIdentifier.trim(),
        certFingerprint: (certFingerprint || '').trim(),
        allowedOrigins: parsedOrigins.allowlist,
        status: 'active',
      })
      .returning();

    res.status(201).json({ platformRegistration: created });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('unique') || msg.includes('duplicate')) {
      return res.status(409).json({ error: 'This platform identifier is already registered for this application.' });
    }
    console.error('Register app platform error:', err);
    res.status(500).json({ error: 'Failed to register platform identifier' });
  }
});

portalRouter.delete('/apps/:id/platforms/:platformId', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const appId = Number(req.params.id);
  const platformId = Number(req.params.platformId);
  const deleted = await db
    .delete(applicationPlatforms)
    .where(
      and(
        eq(applicationPlatforms.id, platformId),
        eq(applicationPlatforms.appId, appId),
        eq(applicationPlatforms.companyId, companyId)
      )
    )
    .returning();
  if (deleted.length === 0) return res.status(404).json({ error: 'Platform registration not found' });
  res.json({ deleted: true });
});

portalRouter.delete('/apps/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const appId = Number(req.params.id);
    const [target] = await db
      .select()
      .from(applications)
      .where(and(eq(applications.id, appId), eq(applications.companyId, companyId)))
      .limit(1);
    if (!target) {
      return res.status(404).json({ error: 'Application not found' });
    }
    if (target.isActiveBinding) {
      return res.status(409).json({
        error: 'Cannot delete the currently bound application. Transfer your SDK license to a new application first.',
      });
    }
    await db.delete(applications).where(and(eq(applications.id, appId), eq(applications.companyId, companyId)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete app error:', err);
    res.status(500).json({ error: 'Failed to delete application' });
  }
});

// SDK Transfer Eligibility & Atomic Transactional Transfer (Application A -> Application B)
portalRouter.get('/applications/transfer-eligibility', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const cfg = await getPlatformGovernanceConfig();

    const [boundAppRows, licRows, subRows, historyRows] = await Promise.all([
      db
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.companyId, companyId),
            eq(applications.isActiveBinding, true),
            eq(applications.status, 'active')
          )
        )
        .limit(1),
      db
        .select()
        .from(licenses)
        .where(eq(licenses.companyId, companyId))
        .orderBy(desc(licenses.createdAt))
        .limit(1),
      db
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1),
      db
        .select()
        .from(applicationTransferLogs)
        .where(eq(applicationTransferLogs.companyId, companyId))
        .orderBy(desc(applicationTransferLogs.createdAt))
        .limit(20),
    ]);

    const boundApp = boundAppRows[0] ?? null;
    const license = licRows[0] ?? null;
    const activePlan = subRows[0]?.plan ?? null;

    const transfersEnabled = cfg.transfersEnabled !== false;
    const cooldownHours = typeof cfg.transferCooldownHours === 'number' ? cfg.transferCooldownHours : 24;
    const maxTransfers = Math.min(
      typeof cfg.maxTransferCount === 'number' ? cfg.maxTransferCount : 5,
      license?.maxTransferCount ?? activePlan?.transferLimit ?? 5
    );
    const manualApprovalRequired = Boolean(cfg.transferManualApproval);

    let cooldownEndsAt: string | null = null;
    let inCooldown = false;
    if (license?.lastTransferredAt && cooldownHours > 0) {
      const nextAllowed = new Date(license.lastTransferredAt).getTime() + cooldownHours * 3600 * 1000;
      if (Date.now() < nextAllowed) {
        inCooldown = true;
        cooldownEndsAt = new Date(nextAllowed).toISOString();
      }
    }

    const transferCount = license?.transferCount ?? 0;
    const hasPendingRequest = historyRows.some((h) => h.status === 'pending_approval');

    res.json({
      eligible:
        transfersEnabled &&
        Boolean(boundApp) &&
        Boolean(license && license.status === 'active') &&
        Boolean(subRows[0]) &&
        !inCooldown &&
        transferCount < maxTransfers &&
        !hasPendingRequest,
      transfersEnabled,
      manualApprovalRequired,
      cooldownHours,
      inCooldown,
      cooldownEndsAt,
      transferCount,
      maxTransferCount: maxTransfers,
      hasPendingRequest,
      recentAuthValid: isRecentAuth(req, 900),
      totpEnabled: Boolean(req.dbUser!.totpEnabled),
      boundApplication: boundApp,
      license,
    });
  } catch (err) {
    console.error('Transfer eligibility error:', err);
    res.status(500).json({ error: 'Failed to inspect transfer eligibility' });
  }
});

portalRouter.get('/applications/transfers', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const rows = await db
    .select()
    .from(applicationTransferLogs)
    .where(eq(applicationTransferLogs.companyId, companyId))
    .orderBy(desc(applicationTransferLogs.createdAt))
    .limit(50);
  res.json({ transfers: rows });
});

portalRouter.post('/applications/transfer', async (req: AuthRequest, res) => {
  const company = req.companyContext!.company;
  const user = req.dbUser!;

  const {
    newAppName,
    newPlatform,
    newIdentifier,
    certFingerprint,
    allowedDomains,
    description,
    reason,
    confirmTransfer,
    totpCode,
  } = req.body as {
    newAppName?: string;
    newPlatform?: string;
    newIdentifier?: string;
    certFingerprint?: string;
    allowedDomains?: string[];
    description?: string;
    reason?: string;
    confirmTransfer?: boolean;
    totpCode?: string;
  };

  if (!confirmTransfer) {
    return res.status(400).json({
      errorCode: 'CONFIRMATION_REQUIRED',
      error: 'You must explicitly confirm that the previous application will lose SDK authorization immediately.',
    });
  }

  if (!newAppName || newAppName.trim().length < 2) {
    return res.status(400).json({ error: 'New application name (min 2 chars) is required.' });
  }
  const cleanPlatform = (newPlatform || '').trim().toLowerCase();
  const validPlatforms = new Set(['web', 'android', 'ios', 'flutter', 'react-native']);
  if (!validPlatforms.has(cleanPlatform)) {
    return res.status(400).json({ error: 'Select a valid primary platform (web, android, ios, flutter, react-native).' });
  }
  if (!newIdentifier || newIdentifier.trim().length < 3) {
    return res.status(400).json({
      error: 'Application identity (Domain, Android Package Name, or iOS Bundle ID) is required.',
    });
  }

  // Require recent Google re-authentication (15 min) or valid 2FA TOTP code
  if (!isRecentAuth(req, 900)) {
    if (user.totpEnabled && totpCode && user.totpSecretEnc && user.totpIv && user.totpTag) {
      const secret = decryptSensitive(user.totpSecretEnc, user.totpIv, user.totpTag);
      if (!verifyTotpCode(secret, totpCode)) {
        return res.status(401).json({
          errorCode: 'INVALID_2FA_CODE',
          error: 'Invalid 6-digit authenticator code.',
        });
      }
    } else {
      return res.status(401).json({
        errorCode: 'REAUTH_REQUIRED',
        error: 'Recent authentication required to transfer your SDK license. Please confirm your identity.',
      });
    }
  } else if (user.totpEnabled && totpCode) {
    if (!user.totpSecretEnc || !user.totpIv || !user.totpTag) {
      return res.status(400).json({ error: '2FA configuration incomplete.' });
    }
    const secret = decryptSensitive(user.totpSecretEnc, user.totpIv, user.totpTag);
    if (!verifyTotpCode(secret, totpCode)) {
      return res.status(401).json({ errorCode: 'INVALID_2FA_CODE', error: 'Invalid 6-digit authenticator code.' });
    }
  }

  const cfg = await getPlatformGovernanceConfig();
  if (cfg.transfersEnabled === false) {
    return res.status(403).json({
      errorCode: 'TRANSFERS_DISABLED',
      error: 'SDK license transfers are currently disabled by INCORRUPT PRIVATE LIMITED.',
    });
  }

  const cooldownHours = typeof cfg.transferCooldownHours === 'number' ? cfg.transferCooldownHours : 24;
  const globalMaxTransfers = typeof cfg.maxTransferCount === 'number' ? cfg.maxTransferCount : 5;
  const manualApproval = Boolean(cfg.transferManualApproval);

  try {
    const cleanNewName = newAppName.trim();
    const cleanNewIdent = newIdentifier.trim();
    const cleanReason = (reason || 'Application migration').trim();
    const allowlistRes = buildExplicitWebAllowlist({
      platform: cleanPlatform,
      allowedDomainsInput: allowedDomains,
      appIdentifier: cleanNewIdent,
      website: company.website,
      requestOrigin:
        (typeof req.headers.origin === 'string' && req.headers.origin) ||
        (typeof req.headers.referer === 'string' && req.headers.referer) ||
        undefined,
    });
    if (!allowlistRes.ok) {
      return res.status(400).json({ errorCode: 'WILDCARD_DOMAIN_NOT_ALLOWED', error: allowlistRes.error });
    }
    if (cleanPlatform === 'web' && allowlistRes.allowlist.length === 0) {
      return res.status(400).json({
        errorCode: 'DOMAIN_ALLOWLIST_REQUIRED',
        error: 'Web SDK transfers require at least one explicit domain or origin (wildcards are disallowed).',
      });
    }
    const cleanOrigins = allowlistRes.allowlist;

    const txResult = await db.transaction(async (tx) => {
      // Lock license row for atomic transfer
      const licExec = await tx.execute(
        sql`SELECT * FROM licenses WHERE company_id = ${company.id} ORDER BY created_at DESC LIMIT 1 FOR UPDATE`
      );
      const lockedLicRow = licExec.rows[0] as Record<string, unknown> | undefined;
      if (!lockedLicRow) {
        throw new Error('LICENSE_NOT_FOUND');
      }
      if (lockedLicRow.status !== 'active') {
        throw new Error('LICENSE_NOT_ACTIVE');
      }
      if (lockedLicRow.expires_at && new Date(String(lockedLicRow.expires_at)) < new Date()) {
        throw new Error('LICENSE_EXPIRED');
      }

      const activeSubs = await tx
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(and(eq(subscriptions.companyId, company.id), eq(subscriptions.status, 'active')))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);

      if (activeSubs.length === 0) {
        throw new Error('SUBSCRIPTION_INACTIVE');
      }
      const sub = activeSubs[0].sub;
      if (sub.expiresAt && new Date(sub.expiresAt) < new Date()) {
        throw new Error('SUBSCRIPTION_EXPIRED');
      }

      const licenseId = Number(lockedLicRow.id);
      const transferCount = Number(lockedLicRow.transfer_count ?? 0);
      const licMaxTransfer = Number(lockedLicRow.max_transfer_count ?? globalMaxTransfers);
      const effectiveMaxTransfers = Math.min(globalMaxTransfers, licMaxTransfer);

      if (transferCount >= effectiveMaxTransfers) {
        throw new Error('TRANSFER_LIMIT_REACHED');
      }

      if (lockedLicRow.last_transferred_at && cooldownHours > 0) {
        const nextAllowed =
          new Date(String(lockedLicRow.last_transferred_at)).getTime() + cooldownHours * 3600 * 1000;
        if (Date.now() < nextAllowed) {
          throw new Error('TRANSFER_COOLDOWN_ACTIVE');
        }
      }

      const [oldApp] = await tx
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.companyId, company.id),
            eq(applications.isActiveBinding, true),
            eq(applications.status, 'active')
          )
        )
        .limit(1);

      if (!oldApp) {
        throw new Error('NO_ACTIVE_BOUND_APP');
      }

      if (
        oldApp.name.toLowerCase() === cleanNewName.toLowerCase() &&
        oldApp.bundleId.toLowerCase() === cleanNewIdent.toLowerCase() &&
        oldApp.primaryPlatform === cleanPlatform
      ) {
        throw new Error('SAME_APPLICATION_TARGET');
      }

      const recentTransfers = await tx
        .select({ c: count() })
        .from(applicationTransferLogs)
        .where(eq(applicationTransferLogs.companyId, company.id));
      const suspiciousFlag = Number(recentTransfers[0]?.c ?? 0) >= 3;

      // Manual approval mode if configured by Owner
      if (manualApproval) {
        const [newAppPending] = await tx
          .insert(applications)
          .values({
            companyId: company.id,
            name: cleanNewName,
            description: (description || `Pending SDK transfer target from ${oldApp.name}`).trim(),
            bundleId: cleanNewIdent,
            allowedDomains: cleanOrigins,
            platforms: Array.from(new Set([cleanPlatform, 'web', 'android', 'ios', 'flutter', 'react-native'])),
            primaryPlatform: cleanPlatform,
            isActiveBinding: false,
            status: 'disabled',
            gpsEnabled: oldApp.gpsEnabled,
            gpsRequired: oldApp.gpsRequired,
            geofenceLat: oldApp.geofenceLat,
            geofenceLng: oldApp.geofenceLng,
            geofenceRadiusM: oldApp.geofenceRadiusM,
            gpsAccuracyThresholdM: oldApp.gpsAccuracyThresholdM,
            livenessMode: oldApp.livenessMode,
            requiredChallenges: oldApp.requiredChallenges,
            voiceLanguage: oldApp.voiceLanguage,
            matchThreshold: oldApp.matchThreshold,
            duplicateThreshold: oldApp.duplicateThreshold,
            duplicateDetectionEnabled: oldApp.duplicateDetectionEnabled,
          })
          .returning();

        await tx.insert(applicationPlatforms).values({
          companyId: company.id,
          appId: newAppPending.id,
          platform: cleanPlatform,
          appIdentifier: cleanNewIdent,
          certFingerprint: (certFingerprint || '').trim(),
          allowedOrigins: cleanOrigins,
          status: 'active',
        });

        const [pendingLog] = await tx
          .insert(applicationTransferLogs)
          .values({
            companyId: company.id,
            licenseId,
            oldAppId: oldApp.id,
            newAppId: newAppPending.id,
            oldAppName: oldApp.name,
            newAppName: newAppPending.name,
            oldPlatform: oldApp.primaryPlatform,
            newPlatform: cleanPlatform,
            oldIdentifier: oldApp.bundleId,
            newIdentifier: cleanNewIdent,
            initiatedByUid: user.uid,
            initiatedByEmail: user.email,
            reason: cleanReason,
            status: 'pending_approval',
            suspiciousFlag,
            ipAddress: req.ip || '',
          })
          .returning();

        return { mode: 'pending_approval' as const, oldApp, newApp: newAppPending, transferLog: pendingLog };
      }

      // 6 & 7: Immediately deactivate ALL prior active applications for this company
      const now = new Date();
      await tx
        .update(applications)
        .set({
          isActiveBinding: false,
          status: 'transferred',
          unboundAt: now,
          updatedAt: now,
        })
        .where(and(eq(applications.companyId, company.id), eq(applications.isActiveBinding, true)));

      // 9 & 10: Insert and activate the new bound application (preserving security policy defaults unless overridden)
      const [newApp] = await tx
        .insert(applications)
        .values({
          companyId: company.id,
          name: cleanNewName,
          description: (description || `Bound via SDK Transfer from ${oldApp.name}`).trim(),
          bundleId: cleanNewIdent,
          allowedDomains: cleanOrigins,
          platforms: Array.from(new Set([cleanPlatform, 'web', 'android', 'ios', 'flutter', 'react-native'])),
          primaryPlatform: cleanPlatform,
          isActiveBinding: true,
          boundAt: now,
          gpsEnabled: oldApp.gpsEnabled,
          gpsRequired: oldApp.gpsRequired,
          geofenceLat: oldApp.geofenceLat,
          geofenceLng: oldApp.geofenceLng,
          geofenceRadiusM: oldApp.geofenceRadiusM,
          gpsAccuracyThresholdM: oldApp.gpsAccuracyThresholdM,
          livenessMode: oldApp.livenessMode,
          requiredChallenges: oldApp.requiredChallenges,
          voiceLanguage: oldApp.voiceLanguage,
          matchThreshold: oldApp.matchThreshold,
          duplicateThreshold: oldApp.duplicateThreshold,
          duplicateDetectionEnabled: oldApp.duplicateDetectionEnabled,
          status: 'active',
        })
        .returning();

      await tx.insert(applicationPlatforms).values({
        companyId: company.id,
        appId: newApp.id,
        platform: cleanPlatform,
        appIdentifier: cleanNewIdent,
        certFingerprint: (certFingerprint || '').trim(),
        allowedOrigins: cleanOrigins,
        status: 'active',
      });

      // 8 & 9: Re-bind license to Application B, invalidate offline entitlement token, preserve expiry & quotas
      const [updatedLicense] = await tx
        .update(licenses)
        .set({
          appId: newApp.id,
          transferCount: transferCount + 1,
          lastTransferredAt: now,
          offlineEntitlementToken: null,
          offlineExpiresAt: null,
        })
        .where(eq(licenses.id, licenseId))
        .returning();

      // Re-bind active single API credential to Application B
      await tx
        .update(apiKeys)
        .set({ appId: newApp.id })
        .where(and(eq(apiKeys.companyId, company.id), eq(apiKeys.status, 'active')));

      // 11: Record transfer log
      const [transferLog] = await tx
        .insert(applicationTransferLogs)
        .values({
          companyId: company.id,
          licenseId,
          oldAppId: oldApp.id,
          newAppId: newApp.id,
          oldAppName: oldApp.name,
          newAppName: newApp.name,
          oldPlatform: oldApp.primaryPlatform,
          newPlatform: cleanPlatform,
          oldIdentifier: oldApp.bundleId,
          newIdentifier: cleanNewIdent,
          initiatedByUid: user.uid,
          initiatedByEmail: user.email,
          reason: cleanReason,
          status: 'completed',
          suspiciousFlag,
          ipAddress: req.ip || '',
          completedAt: now,
        })
        .returning();

      return {
        mode: 'completed' as const,
        oldApp,
        newApp,
        license: updatedLicense,
        transferLog,
      };
    });

    await writeAuditLog({
      companyId: company.id,
      actorUid: user.uid,
      actorEmail: user.email,
      actorRole: user.role,
      action:
        txResult.mode === 'completed'
          ? 'SDK_APPLICATION_TRANSFERRED'
          : 'SDK_TRANSFER_PENDING_APPROVAL',
      resourceType: 'application_transfer',
      resourceId: String(txResult.transferLog.id),
      metadata: {
        oldAppId: txResult.oldApp.id,
        newAppId: txResult.newApp.id,
        newPlatform: cleanPlatform,
        newIdentifier: cleanNewIdent,
      },
      ipAddress: req.ip || '',
    });

    await recordSecurityEvent({
      companyId: company.id,
      actorUid: user.uid,
      actorEmail: user.email,
      eventType: txResult.transferLog.suspiciousFlag ? 'SUSPICIOUS_SDK_TRANSFER_FREQUENCY' : 'SDK_TRANSFER_EXECUTED',
      severity: txResult.transferLog.suspiciousFlag ? 'high' : 'low',
      description: `SDK license transfer ${txResult.mode} from '${txResult.oldApp.name}' (${txResult.oldApp.bundleId}) to '${txResult.newApp.name}' (${cleanNewIdent}).`,
      ipAddress: req.ip || '',
    });

    await createNotification({
      companyId: company.id,
      title:
        txResult.mode === 'completed' ? 'SDK License Transferred' : 'SDK Transfer Pending Review',
      message:
        txResult.mode === 'completed'
          ? `Your license and API key are now bound to '${txResult.newApp.name}' (${cleanNewIdent}). '${txResult.oldApp.name}' has been deactivated.`
          : `Transfer request to '${txResult.newApp.name}' submitted and awaiting INCORRUPT PRIVATE LIMITED review.`,
      type: txResult.mode === 'completed' ? 'success' : 'info',
    });

    res.status(txResult.mode === 'completed' ? 200 : 202).json(txResult);
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : '';
    const map: Record<string, { status: number; message: string }> = {
      LICENSE_NOT_FOUND: { status: 404, message: 'No license found for this company.' },
      LICENSE_NOT_ACTIVE: { status: 403, message: 'Only an active license can be transferred.' },
      LICENSE_EXPIRED: { status: 403, message: 'Cannot transfer an expired license. Renew subscription first.' },
      SUBSCRIPTION_INACTIVE: { status: 403, message: 'Active subscription required to transfer SDK.' },
      SUBSCRIPTION_EXPIRED: { status: 403, message: 'Subscription has expired.' },
      TRANSFER_LIMIT_REACHED: { status: 403, message: 'Maximum SDK transfer limit reached for your plan.' },
      TRANSFER_COOLDOWN_ACTIVE: { status: 429, message: 'SDK transfer cooldown is still active. Please wait before transferring again.' },
      NO_ACTIVE_BOUND_APP: { status: 404, message: 'No currently bound active application found.' },
      SAME_APPLICATION_TARGET: { status: 400, message: 'New application name, platform, and identifier must differ from the currently bound application.' },
    };
    if (map[code]) {
      return res.status(map[code].status).json({ errorCode: code, error: map[code].message });
    }
    console.error('SDK Transfer transaction failed (rolled back):', err);
    res.status(500).json({
      errorCode: 'TRANSFER_ROLLED_BACK',
      error: 'Transfer failed and was atomically rolled back. Previous application binding remains active.',
    });
  }
});

portalRouter.get('/licenses', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    await promotePendingSubscriptionIfDue(companyId);
    const rows = await db
      .select({
        license: licenses,
        appName: applications.name,
        appIdentifier: applications.bundleId,
        isActiveBinding: applications.isActiveBinding,
      })
      .from(licenses)
      .innerJoin(applications, eq(licenses.appId, applications.id))
      .where(eq(licenses.companyId, companyId))
      .orderBy(desc(licenses.createdAt));

    res.json({
      licenses: rows.map((r) => ({
        ...r.license,
        appName: r.appName,
        appIdentifier: r.appIdentifier,
        isActiveBinding: r.isActiveBinding,
      })),
    });
  } catch (err) {
    console.error('List licenses error:', err);
    res.status(500).json({ error: 'Failed to load licenses' });
  }
});

portalRouter.post('/licenses/:id/offline-token', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const licenseId = Number(req.params.id);
    const { subscription: activeSub } = await promotePendingSubscriptionIfDue(companyId);

    const [lic] = await db
      .select()
      .from(licenses)
      .where(and(eq(licenses.id, licenseId), eq(licenses.companyId, companyId)))
      .limit(1);

    if (!lic || lic.status !== 'active') {
      return res.status(403).json({ error: 'Active license required to mint offline entitlement.' });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + 24 * 60 * 60;
    const entitlementHash = computeEntitlementFingerprint({
      licenseKey: lic.licenseKey,
      companyId: lic.companyId,
      appId: lic.appId,
      tier: lic.tier,
      status: lic.status,
      allowedPlatforms: lic.allowedPlatforms,
      deviceLimit: lic.deviceLimit,
      apiLimitMonthly: lic.apiLimitMonthly,
      authLimitMonthly: lic.authLimitMonthly,
      enrollmentLimitMonthly: lic.enrollmentLimitMonthly,
      appLimit: lic.appLimit,
      gpsAccess: lic.gpsAccess,
      livenessAccess: lic.livenessAccess,
      duplicateDetectionEnabled: lic.duplicateDetectionEnabled,
      voiceInstructionsEnabled: lic.voiceInstructionsEnabled,
      transferCount: lic.transferCount,
      maxTransferCount: lic.maxTransferCount,
      expiresAt: lic.expiresAt,
      lastTransferredAt: lic.lastTransferredAt,
      subscriptionId: activeSub?.id ?? null,
      subscriptionPlanId: activeSub?.planId ?? null,
      subscriptionUpdatedAt: activeSub?.updatedAt ?? null,
    });
    const token = signOfflineEntitlement({
      lic: lic.licenseKey,
      cid: lic.companyId,
      aid: lic.appId,
      tier: lic.tier,
      platforms: lic.allowedPlatforms,
      deviceLimit: lic.deviceLimit,
      entitlementHash,
      iat: nowSec,
      exp: expSec,
    });

    const expDate = new Date(expSec * 1000);
    await db
      .update(licenses)
      .set({ offlineEntitlementToken: token, offlineExpiresAt: expDate })
      .where(eq(licenses.id, lic.id));

    res.json({ offlineEntitlementToken: token, expiresAt: expDate.toISOString() });
  } catch (err) {
    console.error('Mint offline token error:', err);
    res.status(500).json({ error: 'Failed to generate offline entitlement token' });
  }
});

portalRouter.get('/api-keys', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    await promotePendingSubscriptionIfDue(companyId);
    const rows = await db
      .select({
        id: apiKeys.id,
        appId: apiKeys.appId,
        appName: applications.name,
        isActiveBinding: applications.isActiveBinding,
        name: apiKeys.name,
        environment: apiKeys.environment,
        keyPrefix: apiKeys.keyPrefix,
        status: apiKeys.status,
        lastUsedAt: apiKeys.lastUsedAt,
        expiresAt: apiKeys.expiresAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .innerJoin(applications, eq(apiKeys.appId, applications.id))
      .where(eq(apiKeys.companyId, companyId))
      .orderBy(desc(apiKeys.createdAt));

    res.json({ apiKeys: rows });
  } catch (err) {
    console.error('List API keys error:', err);
    res.status(500).json({ error: 'Failed to fetch API keys' });
  }
});

// Single Active API Credential Policy: generating a new key revokes any existing active keys and binds to the active app
portalRouter.post('/api-keys', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const { appId, name, environment } = req.body as {
      appId?: number;
      name?: string;
      environment?: 'development' | 'production';
    };

    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: 'Key name (min 2 chars) is required.' });
    }

    const env: 'development' | 'production' =
      environment === 'production' ? 'production' : 'development';

    const [boundApp] = await db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.companyId, companyId),
          eq(applications.isActiveBinding, true),
          eq(applications.status, 'active')
        )
      )
      .limit(1);

    if (!boundApp) {
      return res.status(403).json({
        errorCode: 'APPLICATION_NOT_AUTHORIZED',
        error: 'No active bound application found for this workspace.',
      });
    }

    if (appId && Number(appId) !== boundApp.id) {
      return res.status(403).json({
        errorCode: 'APPLICATION_ALREADY_BOUND',
        error: `Single-Key Policy: API credentials can only be bound to your active application '${boundApp.name}'.`,
      });
    }

    if (env === 'production') {
      const activeSubs = await db
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);

      const activePlan = activeSubs[0]?.plan;
      if (!activePlan || activePlan.billingCycle === 'free') {
        return res.status(403).json({
          error:
            'Production API keys require an active paid or enterprise subscription verified by billing admin.',
        });
      }
    }

    const generated = generateApiKey(env);
    const created = await db.transaction(async (tx) => {
      // Revoke all previous active credentials so 1 client account keeps 1 active API credential
      await tx
        .update(apiKeys)
        .set({ status: 'revoked', revokedAt: new Date() })
        .where(and(eq(apiKeys.companyId, companyId), eq(apiKeys.status, 'active')));

      const [nextKey] = await tx
        .insert(apiKeys)
        .values({
          companyId,
          appId: boundApp.id,
          name: name.trim(),
          environment: env,
          keyPrefix: generated.keyPrefix,
          keyHash: generated.keyHash,
          status: 'active',
        })
        .returning({
          id: apiKeys.id,
          appId: apiKeys.appId,
          name: apiKeys.name,
          environment: apiKeys.environment,
          keyPrefix: apiKeys.keyPrefix,
          status: apiKeys.status,
          createdAt: apiKeys.createdAt,
        });
      return nextKey;
    });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `API_KEY_CREATED_${env.toUpperCase()}`,
      resourceType: 'api_key',
      resourceId: String(created.id),
      ipAddress: req.ip || '',
    });

    res.status(201).json({ apiKey: created, rawKey: generated.rawKey });
  } catch (err) {
    console.error('Create API key error:', err);
    res.status(500).json({ error: 'Failed to generate API key' });
  }
});

portalRouter.patch('/api-keys/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const keyId = Number(req.params.id);
    const { name } = req.body as { name?: string };
    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: 'Valid key label (min 2 chars) is required.' });
    }
    const [updated] = await db
      .update(apiKeys)
      .set({ name: name.trim() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.companyId, companyId)))
      .returning({
        id: apiKeys.id,
        appId: apiKeys.appId,
        name: apiKeys.name,
        environment: apiKeys.environment,
        keyPrefix: apiKeys.keyPrefix,
        status: apiKeys.status,
        lastUsedAt: apiKeys.lastUsedAt,
        createdAt: apiKeys.createdAt,
      });

    if (!updated) return res.status(404).json({ error: 'API key not found' });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'API_KEY_RENAMED',
      resourceType: 'api_key',
      resourceId: String(keyId),
      metadata: { name: updated.name },
      ipAddress: req.ip || '',
    });

    res.json({ apiKey: updated });
  } catch (err) {
    console.error('Rename API key error:', err);
    res.status(500).json({ error: 'Failed to rename API key' });
  }
});

portalRouter.post('/api-keys/:id/rotate', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const keyId = Number(req.params.id);

    const [existing] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.companyId, companyId)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'API key not found' });
    }

    const [boundApp] = await db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.companyId, companyId),
          eq(applications.isActiveBinding, true),
          eq(applications.status, 'active')
        )
      )
      .limit(1);
    const targetAppId = boundApp?.id ?? existing.appId;

    const env: 'development' | 'production' =
      existing.environment === 'production' ? 'production' : 'development';

    if (env === 'production') {
      const activeSubs = await db
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);
      const activePlan = activeSubs[0]?.plan;
      if (!activePlan || activePlan.billingCycle === 'free') {
        return res.status(403).json({
          error: 'Production API keys require an active paid or enterprise subscription.',
        });
      }
    }

    const generated = generateApiKey(env);
    const created = await db.transaction(async (tx) => {
      await tx
        .update(apiKeys)
        .set({ status: 'revoked', revokedAt: new Date() })
        .where(and(eq(apiKeys.companyId, companyId), eq(apiKeys.status, 'active')));

      const [nextKey] = await tx
        .insert(apiKeys)
        .values({
          companyId,
          appId: targetAppId,
          name: existing.name,
          environment: env,
          keyPrefix: generated.keyPrefix,
          keyHash: generated.keyHash,
          status: 'active',
        })
        .returning({
          id: apiKeys.id,
          appId: apiKeys.appId,
          name: apiKeys.name,
          environment: apiKeys.environment,
          keyPrefix: apiKeys.keyPrefix,
          status: apiKeys.status,
          createdAt: apiKeys.createdAt,
        });
      return nextKey;
    });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `API_KEY_ROTATED_${env.toUpperCase()}`,
      resourceType: 'api_key',
      resourceId: String(created.id),
      metadata: { rotatedFromId: keyId },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ apiKey: created, rawKey: generated.rawKey });
  } catch (err) {
    console.error('Rotate API key error:', err);
    res.status(500).json({ error: 'Failed to rotate API key' });
  }
});

portalRouter.delete('/api-keys/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const keyId = Number(req.params.id);
    const updated = await db
      .update(apiKeys)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.companyId, companyId)))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'API key not found' });
    }

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'API_KEY_REVOKED',
      resourceType: 'api_key',
      resourceId: String(keyId),
      ipAddress: req.ip || '',
    });

    res.json({ revoked: true });
  } catch (err) {
    console.error('Revoke API key error:', err);
    res.status(500).json({ error: 'Failed to revoke API key' });
  }
});

portalRouter.get('/analytics', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const [usage, sessions, appRows, deviceRows, templateRows, dupRows, pendingDelRows] = await Promise.all([
      db.select().from(usageRecords).where(eq(usageRecords.companyId, companyId)),
      db
        .select()
        .from(authSessions)
        .where(eq(authSessions.companyId, companyId))
        .orderBy(desc(authSessions.createdAt))
        .limit(100),
      db.select({ c: count() }).from(applications).where(eq(applications.companyId, companyId)),
      db.select({ c: count() }).from(devices).where(eq(devices.companyId, companyId)),
      db.select({ c: count() }).from(faceTemplates).where(eq(faceTemplates.companyId, companyId)),
      db.select({ c: count() }).from(duplicateDetectionEvents).where(eq(duplicateDetectionEvents.companyId, companyId)),
      db
        .select({ c: count() })
        .from(verificationDeletionRequests)
        .where(eq(verificationDeletionRequests.companyId, companyId)),
    ]);

    const totals = usage.reduce(
      (acc, r) => {
        acc.apiCalls += r.apiCalls;
        acc.authSuccess += r.authSuccessCount;
        acc.authFail += r.authFailCount;
        acc.enrolls += r.enrollCount;
        return acc;
      },
      { apiCalls: 0, authSuccess: 0, authFail: 0, enrolls: 0 }
    );

    res.json({
      totals: {
        ...totals,
        applications: Number(appRows[0]?.c ?? 0),
        devices: Number(deviceRows[0]?.c ?? 0),
        enrolledFaces: Number(templateRows[0]?.c ?? 0),
        duplicateAlerts: Number(dupRows[0]?.c ?? 0),
        deletionRequests: Number(pendingDelRows[0]?.c ?? 0),
      },
      usageByPeriod: usage,
      recentSessions: sessions,
    });
  } catch (err) {
    console.error('Portal analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

// Client Verification History (paginated, filterable, joined with pending deletion request status)
portalRouter.get('/verifications', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const typeFilter = typeof req.query.sessionType === 'string' ? req.query.sessionType : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize || 25)));

    const [sessions, appsList, delReqs] = await Promise.all([
      db
        .select()
        .from(authSessions)
        .where(eq(authSessions.companyId, companyId))
        .orderBy(desc(authSessions.createdAt))
        .limit(500),
      db.select().from(applications).where(eq(applications.companyId, companyId)),
      db
        .select()
        .from(verificationDeletionRequests)
        .where(eq(verificationDeletionRequests.companyId, companyId)),
    ]);

    const appNameMap = new Map(appsList.map((a) => [a.id, a.name]));
    const delBySession = new Map(
      delReqs.filter((d) => d.sessionId !== null).map((d) => [d.sessionId!, d])
    );

    let filtered = sessions.map((s) => {
      const del = delBySession.get(s.id);
      return {
        ...s,
        appName: appNameMap.get(s.appId) || `App #${s.appId}`,
        deletionRequest: del ? { id: del.id, requestCode: del.requestCode, status: del.status } : null,
      };
    });

    if (statusFilter !== 'all') {
      filtered = filtered.filter((s) => s.status === statusFilter);
    }
    if (typeFilter !== 'all') {
      filtered = filtered.filter((s) => s.sessionType === typeFilter);
    }
    if (search) {
      filtered = filtered.filter(
        (s) =>
          s.externalUserId.toLowerCase().includes(search) ||
          s.requestId.toLowerCase().includes(search) ||
          s.appName.toLowerCase().includes(search) ||
          s.errorCode.toLowerCase().includes(search)
      );
    }

    const total = filtered.length;
    const offset = (page - 1) * pageSize;
    res.json({
      verifications: filtered.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
    });
  } catch (err) {
    console.error('List verifications error:', err);
    res.status(500).json({ error: 'Failed to load verification history' });
  }
});

// Client Duplicate Face Alerts (cross_client tenant details strictly masked)
portalRouter.get('/duplicate-alerts', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const [rows, appList] = await Promise.all([
      db
        .select()
        .from(duplicateDetectionEvents)
        .where(eq(duplicateDetectionEvents.companyId, companyId))
        .orderBy(desc(duplicateDetectionEvents.createdAt))
        .limit(100),
      db.select().from(applications).where(eq(applications.companyId, companyId)),
    ]);

    const appMap = new Map(appList.map((a) => [a.id, a.name]));

    res.json({
      alerts: rows.map((r) => ({
        id: r.id,
        appId: r.appId,
        appName: appMap.get(r.appId) || `App #${r.appId}`,
        attemptedExternalUserId: r.attemptedExternalUserId,
        // Never leak another client's externalUserId or companyId on cross_client matches
        matchedExternalUserId:
          r.scope === 'same_client' ? r.matchedExternalUserId : '[Protected External Identity]',
        scope: r.scope,
        similarityScore: r.similarityScore,
        thresholdUsed: r.thresholdUsed,
        actionTaken: r.actionTaken,
        reviewStatus: r.reviewStatus,
        requestId: r.requestId,
        createdAt: r.createdAt,
      })),
    });
  } catch (err) {
    console.error('List duplicate alerts error:', err);
    res.status(500).json({ error: 'Failed to load duplicate alerts' });
  }
});

// Verification & Biometric Deletion Request System (Client submission + tracking)
portalRouter.get('/deletion-requests', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const rows = await db
      .select()
      .from(verificationDeletionRequests)
      .where(eq(verificationDeletionRequests.companyId, companyId))
      .orderBy(desc(verificationDeletionRequests.createdAt));
    res.json({ requests: rows });
  } catch (err) {
    console.error('List deletion requests error:', err);
    res.status(500).json({ error: 'Failed to load deletion requests' });
  }
});

portalRouter.post('/deletion-requests', async (req: AuthRequest, res) => {
  try {
    const company = req.companyContext!.company;
    const user = req.dbUser!;
    const { sessionId, externalUserId, reasonCode, explanation, confirmed } = req.body as {
      sessionId?: number;
      externalUserId?: string;
      reasonCode?: string;
      explanation?: string;
      confirmed?: boolean;
    };

    if (!confirmed) {
      return res.status(400).json({
        error: 'Explicit confirmation is required before submitting a biometric deletion request.',
      });
    }
    if (!reasonCode || !ALLOWED_DELETION_REASONS.has(reasonCode)) {
      return res.status(400).json({ error: 'Please select a valid structured deletion reason.' });
    }
    if (reasonCode === 'other' && (!explanation || explanation.trim().length < 5)) {
      return res.status(400).json({ error: 'Please enter a brief explanation when selecting "Other".' });
    }

    let targetAppId: number | null = null;
    let targetExtUserId = (externalUserId || '').trim();
    let targetSessionId: number | null = null;
    let targetTemplateId: number | null = null;

    if (sessionId) {
      const [sessionRow] = await db
        .select()
        .from(authSessions)
        .where(and(eq(authSessions.id, Number(sessionId)), eq(authSessions.companyId, company.id)))
        .limit(1);
      if (!sessionRow) {
        return res.status(404).json({ error: 'Verification session not found in your workspace.' });
      }
      targetSessionId = sessionRow.id;
      targetAppId = sessionRow.appId;
      targetExtUserId = sessionRow.externalUserId;

      const existingOpen = await db
        .select()
        .from(verificationDeletionRequests)
        .where(
          and(
            eq(verificationDeletionRequests.companyId, company.id),
            eq(verificationDeletionRequests.sessionId, sessionRow.id)
          )
        )
        .limit(1);
      if (existingOpen.length > 0 && existingOpen[0].status !== 'rejected') {
        return res.status(409).json({
          error: `A deletion request (${existingOpen[0].requestCode}) already exists for this verification record.`,
        });
      }
    }

    if (!targetExtUserId) {
      return res.status(400).json({ error: 'externalUserId or sessionId is required.' });
    }

    if (!targetAppId) {
      const [boundApp] = await db
        .select()
        .from(applications)
        .where(and(eq(applications.companyId, company.id), eq(applications.isActiveBinding, true)))
        .limit(1);
      if (!boundApp) {
        return res.status(404).json({ error: 'No application context found for deletion request.' });
      }
      targetAppId = boundApp.id;
    }

    const [tpl] = await db
      .select({ id: faceTemplates.id })
      .from(faceTemplates)
      .where(
        and(
          eq(faceTemplates.companyId, company.id),
          eq(faceTemplates.externalUserId, targetExtUserId)
        )
      )
      .limit(1);
    if (tpl) targetTemplateId = tpl.id;

    const requestCode = `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const [created] = await db.transaction(async (tx) => {
      const [reqRow] = await tx
        .insert(verificationDeletionRequests)
        .values({
          requestCode,
          companyId: company.id,
          appId: targetAppId!,
          sessionId: targetSessionId,
          faceTemplateId: targetTemplateId,
          externalUserId: targetExtUserId,
          requesterUid: user.uid,
          requesterEmail: user.email,
          reasonCode,
          explanation: (explanation || '').trim(),
          status: 'pending',
          deletionScope: {
            eraseFaceTemplate: true,
            scrubSessionTelemetry: Boolean(targetSessionId),
            preserveBillingAndUsage: true,
          },
        })
        .returning();

      await tx.insert(deletionAuditLogs).values({
        deletionRequestId: reqRow.id,
        companyId: company.id,
        actorUid: user.uid,
        actorRole: user.role,
        action: 'DELETION_REQUEST_SUBMITTED',
        details: {
          requestCode,
          reasonCode,
          externalUserId: targetExtUserId,
          sessionId: targetSessionId,
        },
      });

      return [reqRow];
    });

    await createNotification({
      companyId: company.id,
      title: 'Deletion Request Submitted',
      message: `Request ${requestCode} for User ID ${targetExtUserId} was queued for Owner review.`,
      type: 'info',
    });

    await writeAuditLog({
      companyId: company.id,
      actorUid: user.uid,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'DELETION_REQUEST_CREATED',
      resourceType: 'deletion_request',
      resourceId: requestCode,
      metadata: { reasonCode, externalUserId: targetExtUserId },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ request: created });
  } catch (err) {
    console.error('Create deletion request error:', err);
    res.status(500).json({ error: 'Failed to submit deletion request' });
  }
});

portalRouter.get('/security-events', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const rows = await db
    .select()
    .from(securityEvents)
    .where(eq(securityEvents.companyId, companyId))
    .orderBy(desc(securityEvents.createdAt))
    .limit(100);
  res.json({ events: rows });
});

portalRouter.get('/devices', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const rows = await db
      .select({
        device: devices,
        appName: applications.name,
      })
      .from(devices)
      .innerJoin(applications, eq(devices.appId, applications.id))
      .where(eq(devices.companyId, companyId))
      .orderBy(desc(devices.lastSeenAt));
    res.json({ devices: rows.map((r) => ({ ...r.device, appName: r.appName })) });
  } catch (err) {
    console.error('List devices error:', err);
    res.status(500).json({ error: 'Failed to load devices' });
  }
});

portalRouter.patch('/devices/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const deviceId = Number(req.params.id);
    const { isBlocked } = req.body as { isBlocked?: boolean };
    const [updated] = await db
      .update(devices)
      .set({ isBlocked: Boolean(isBlocked) })
      .where(and(eq(devices.id, deviceId), eq(devices.companyId, companyId)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Device not found' });
    res.json({ device: updated });
  } catch (err) {
    console.error('Update device error:', err);
    res.status(500).json({ error: 'Failed to update device' });
  }
});

portalRouter.get('/biometrics', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const rows = await db
      .select({
        id: faceTemplates.id,
        appId: faceTemplates.appId,
        appName: applications.name,
        externalUserId: faceTemplates.externalUserId,
        qualityScore: faceTemplates.qualityScore,
        landmarkCount: faceTemplates.landmarkCount,
        consentGrantedAt: faceTemplates.consentGrantedAt,
        consentVersion: faceTemplates.consentVersion,
        expiresAt: faceTemplates.expiresAt,
        createdAt: faceTemplates.createdAt,
      })
      .from(faceTemplates)
      .innerJoin(applications, eq(faceTemplates.appId, applications.id))
      .where(eq(faceTemplates.companyId, companyId))
      .orderBy(desc(faceTemplates.createdAt));

    res.json({ templates: rows });
  } catch (err) {
    console.error('List biometrics error:', err);
    res.status(500).json({ error: 'Failed to list biometric enrollments' });
  }
});

portalRouter.delete('/biometrics/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const id = Number(req.params.id);
    const deleted = await db
      .delete(faceTemplates)
      .where(and(eq(faceTemplates.id, id), eq(faceTemplates.companyId, companyId)))
      .returning();

    if (deleted.length === 0) {
      return res.status(404).json({ error: 'Biometric template not found' });
    }

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'BIOMETRIC_TEMPLATE_DELETED',
      resourceType: 'face_template',
      resourceId: String(id),
      metadata: { externalUserId: deleted[0].externalUserId },
      ipAddress: req.ip || '',
    });

    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete biometric error:', err);
    res.status(500).json({ error: 'Failed to delete biometric template' });
  }
});
