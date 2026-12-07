import { Router } from 'express';
import { eq, and, ne, count, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  devices,
  faceTemplates,
  authSessions,
  usageRecords,
  sdkVersions,
  platformSettings,
  duplicateDetectionEvents,
} from '../../db/schema.ts';
import { DEFAULT_TESTING_LAB_CONFIG } from '../../db/seed.ts';
import { requireSdkAuth, type SdkRequest } from '../middleware/sdkAuth.ts';
import {
  computeEntitlementFingerprint,
  decryptSensitive,
  encryptSensitive,
  signOfflineEntitlement,
  verifyOfflineEntitlement,
} from '../services/crypto.ts';
import {
  assessFaceQuality,
  evaluateBiometricMatch,
  evaluateLayeredLiveness,
  findDuplicateFaceCandidates,
  normalizeEmbedding,
  type DuplicateCandidateRecord,
  type FaceQualityInput,
  type LivenessSignalsInput,
} from '../services/faceEngine.ts';
import { evaluateGpsPolicy, type GpsPayload } from '../services/gpsEngine.ts';
import {
  createNotification,
  recordSecurityEvent,
  writeAuditLog,
} from '../services/auditService.ts';

export const sdkRouter = Router();

async function incrementUsage(
  companyId: number,
  appId: number,
  periodKey: string,
  delta: { apiCalls?: number; authSuccess?: number; authFail?: number; enrolls?: number }
) {
  await db
    .insert(usageRecords)
    .values({
      companyId,
      appId,
      periodKey,
      apiCalls: delta.apiCalls ?? 1,
      authSuccessCount: delta.authSuccess ?? 0,
      authFailCount: delta.authFail ?? 0,
      enrollCount: delta.enrolls ?? 0,
    })
    .onConflictDoUpdate({
      target: [usageRecords.appId, usageRecords.periodKey],
      set: {
        apiCalls: sql`${usageRecords.apiCalls} + ${delta.apiCalls ?? 1}`,
        authSuccessCount: sql`${usageRecords.authSuccessCount} + ${delta.authSuccess ?? 0}`,
        authFailCount: sql`${usageRecords.authFailCount} + ${delta.authFail ?? 0}`,
        enrollCount: sql`${usageRecords.enrollCount} + ${delta.enrolls ?? 0}`,
        updatedAt: new Date(),
      },
    });
}

async function getGlobalThresholds(): Promise<{
  crossClientDuplicateThreshold: number;
  sameClientDuplicateThreshold: number;
}> {
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'testing_lab_config'))
    .limit(1);
  const cfg = { ...DEFAULT_TESTING_LAB_CONFIG, ...(row?.value || {}) };
  return {
    sameClientDuplicateThreshold:
      typeof cfg.duplicateSimilarityThreshold === 'number' ? cfg.duplicateSimilarityThreshold : 0.88,
    crossClientDuplicateThreshold:
      typeof cfg.crossClientDuplicateThreshold === 'number' ? cfg.crossClientDuplicateThreshold : 0.90,
  };
}

function decryptTemplateCandidates(
  rows: (typeof faceTemplates.$inferSelect)[]
): DuplicateCandidateRecord[] {
  const out: DuplicateCandidateRecord[] = [];
  for (const row of rows) {
    try {
      const vec = JSON.parse(decryptSensitive(row.encryptedEmbedding, row.iv, row.authTag)) as number[];
      if (Array.isArray(vec) && vec.length >= 32) {
        out.push({
          templateId: row.id,
          companyId: row.companyId,
          appId: row.appId,
          externalUserId: row.externalUserId,
          embedding: vec,
        });
      }
    } catch {
      // Skip unreadable/corrupt legacy records gracefully
    }
  }
  return out;
}

function buildDuplicateVoicePrompts(scope: 'same_client' | 'cross_client', existingExternalUserId?: string) {
  if (scope === 'same_client' && existingExternalUserId) {
    return {
      en: `Warning. This face is already registered with User ID ${existingExternalUserId}. Duplicate account creation is not allowed.`,
      hi: `Chetavani. Yeh chehra pehle se User ID ${existingExternalUserId} ke saath registered hai. Kripya duplicate account na banayein.`,
      hinglish: `Yeh face pehle se User ID ${existingExternalUserId} ke saath registered hai. Kripya duplicate account na banayein.`,
    };
  }
  return {
    en: 'Duplicate face alert detected. This biometric profile matches an existing protected identity.',
    hi: 'Duplicate chehra pehchana gaya hai. Kripya support team se sampark karein.',
    hinglish: 'Duplicate face alert detected. Is identity ke liye enrollment allow nahi hai.',
  };
}

async function runDuplicateScan(params: {
  probeVec: number[];
  companyId: number;
  appId: number;
  attemptedExternalUserId: string;
  sameClientThreshold: number;
  crossClientThreshold: number;
  requestId: string;
}) {
  const allTemplates = await db.select().from(faceTemplates);
  const sameClientRows = allTemplates.filter(
    (t) =>
      t.companyId === params.companyId &&
      t.externalUserId.toLowerCase() !== params.attemptedExternalUserId.toLowerCase() &&
      (!t.expiresAt || new Date(t.expiresAt) > new Date())
  );
  const sameCandidates = decryptTemplateCandidates(sameClientRows);
  const sameMatch = findDuplicateFaceCandidates(
    params.probeVec,
    sameCandidates,
    params.sameClientThreshold
  );

  if (sameMatch) {
    return {
      isDuplicate: true as const,
      scope: 'same_client' as const,
      match: sameMatch,
      thresholdUsed: params.sameClientThreshold,
    };
  }

  const crossClientRows = allTemplates.filter(
    (t) =>
      t.companyId !== params.companyId &&
      (!t.expiresAt || new Date(t.expiresAt) > new Date())
  );
  const crossCandidates = decryptTemplateCandidates(crossClientRows);
  const crossMatch = findDuplicateFaceCandidates(
    params.probeVec,
    crossCandidates,
    params.crossClientThreshold
  );

  if (crossMatch) {
    return {
      isDuplicate: true as const,
      scope: 'cross_client' as const,
      match: crossMatch,
      thresholdUsed: params.crossClientThreshold,
    };
  }

  return { isDuplicate: false as const };
}

sdkRouter.post('/init', requireSdkAuth, async (req: SdkRequest, res) => {
  const requestId = req.requestId || '';
  try {
    const { application, company, license, subscription, platform, periodKey } = req.sdkContext!;
    const { sdkVersion, deviceFingerprint, deviceName, osVersion, appVersion } = req.body as {
      sdkVersion?: string;
      deviceFingerprint?: string;
      deviceName?: string;
      osVersion?: string;
      appVersion?: string;
    };

    const versionRows = await db
      .select()
      .from(sdkVersions)
      .where(and(eq(sdkVersions.platform, platform), eq(sdkVersions.isLatest, true)))
      .limit(1);

    const latestSdk = versionRows[0];
    let versionCompatible = true;
    if (latestSdk && sdkVersion && sdkVersion < latestSdk.minCompatibleVersion) {
      versionCompatible = false;
    }

    let deviceId: number | null = null;
    if (deviceFingerprint && deviceFingerprint.trim()) {
      const fp = deviceFingerprint.trim().slice(0, 128);
      const existingDev = await db
        .select()
        .from(devices)
        .where(and(eq(devices.appId, application.id), eq(devices.deviceFingerprint, fp)))
        .limit(1);

      if (existingDev.length > 0) {
        if (existingDev[0].isBlocked) {
          return res.status(403).json({
            success: false,
            requestId,
            errorCode: 'DEVICE_BLOCKED',
            message: 'This device has been blocked by the application administrator.',
          });
        }
        const [upd] = await db
          .update(devices)
          .set({ lastSeenAt: new Date(), osVersion: osVersion || existingDev[0].osVersion })
          .where(eq(devices.id, existingDev[0].id))
          .returning();
        deviceId = upd.id;
      } else {
        const [devCount] = await db
          .select({ c: count() })
          .from(devices)
          .where(eq(devices.appId, application.id));
        if (Number(devCount?.c ?? 0) >= license.deviceLimit) {
          return res.status(403).json({
            success: false,
            requestId,
            errorCode: 'DEVICE_LIMIT_EXCEEDED',
            message: `Device limit (${license.deviceLimit}) reached for this license.`,
          });
        }
        const [ins] = await db
          .insert(devices)
          .values({
            companyId: company.id,
            appId: application.id,
            deviceFingerprint: fp,
            deviceName: (deviceName || `${platform} device`).slice(0, 80),
            platform,
            osVersion: (osVersion || '').slice(0, 40),
            appVersion: (appVersion || '').slice(0, 40),
          })
          .returning();
        deviceId = ins.id;
      }
    }

    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1 });

    const nowSec = Math.floor(Date.now() / 1000);
    const entitlementHash = computeEntitlementFingerprint({
      licenseKey: license.licenseKey,
      companyId: company.id,
      appId: application.id,
      tier: license.tier,
      status: license.status,
      allowedPlatforms: license.allowedPlatforms,
      deviceLimit: license.deviceLimit,
      apiLimitMonthly: license.apiLimitMonthly,
      authLimitMonthly: license.authLimitMonthly,
      enrollmentLimitMonthly: license.enrollmentLimitMonthly,
      appLimit: license.appLimit,
      gpsAccess: license.gpsAccess,
      livenessAccess: license.livenessAccess,
      duplicateDetectionEnabled: license.duplicateDetectionEnabled,
      voiceInstructionsEnabled: license.voiceInstructionsEnabled,
      transferCount: license.transferCount,
      maxTransferCount: license.maxTransferCount,
      expiresAt: license.expiresAt,
      lastTransferredAt: license.lastTransferredAt,
      subscriptionId: subscription?.id ?? null,
      subscriptionPlanId: subscription?.planId ?? null,
      subscriptionUpdatedAt: subscription?.updatedAt ?? null,
    });
    const offlineEntitlementToken = signOfflineEntitlement({
      lic: license.licenseKey,
      cid: company.id,
      aid: application.id,
      tier: license.tier,
      platforms: license.allowedPlatforms,
      deviceLimit: license.deviceLimit,
      entitlementHash,
      iat: nowSec,
      exp: nowSec + 12 * 3600,
    });

    res.json({
      success: true,
      requestId,
      deviceId,
      versionCompatible,
      latestSdkVersion: latestSdk?.version || '2.4.0',
      policy: {
        appId: application.id,
        appName: application.name,
        bundleId: application.bundleId,
        isActiveBinding: application.isActiveBinding,
        livenessMode: application.livenessMode,
        requiredChallenges: application.requiredChallenges,
        voiceLanguage: application.voiceLanguage,
        matchThreshold: application.matchThreshold,
        duplicateDetectionEnabled:
          Boolean(license.duplicateDetectionEnabled) && application.duplicateDetectionEnabled,
        duplicateThreshold: application.duplicateThreshold,
        voiceInstructionsEnabled: Boolean(license.voiceInstructionsEnabled),
        gpsEnabled: Boolean(license.gpsAccess) && application.gpsEnabled,
        gpsRequired: Boolean(license.gpsAccess) && application.gpsRequired,
        geofenceRadiusM: application.geofenceRadiusM,
        gpsAccuracyThresholdM: application.gpsAccuracyThresholdM,
      },
      license: {
        tier: license.tier,
        status: license.status,
        expiresAt: license.expiresAt,
        apiLimitMonthly: license.apiLimitMonthly,
        authLimitMonthly: license.authLimitMonthly,
        enrollmentLimitMonthly: license.enrollmentLimitMonthly,
        deviceLimit: license.deviceLimit,
        appLimit: license.appLimit,
        gpsAccess: license.gpsAccess,
        livenessAccess: license.livenessAccess,
        duplicateDetectionEnabled: license.duplicateDetectionEnabled,
        voiceInstructionsEnabled: license.voiceInstructionsEnabled,
      },
      offlineEntitlementToken,
    });
  } catch (err) {
    console.error('SDK init error:', err);
    res.status(500).json({ success: false, requestId, errorCode: 'INIT_FAILED', message: 'SDK initialization failed.' });
  }
});

sdkRouter.post('/license/validate', requireSdkAuth, async (req: SdkRequest, res) => {
  const requestId = req.requestId || '';
  const { license, company, application, subscription, periodKey } = req.sdkContext!;
  const { offlineEntitlementToken } = req.body as { offlineEntitlementToken?: string };
  await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1 });

  let offlineValid = false;
  let offlineTokenReason = offlineEntitlementToken ? 'INVALID_OR_EXPIRED' : 'NOT_PROVIDED';
  if (offlineEntitlementToken) {
    const verified = verifyOfflineEntitlement(offlineEntitlementToken);
    if (verified) {
      const currentEntitlementHash = computeEntitlementFingerprint({
        licenseKey: license.licenseKey,
        companyId: company.id,
        appId: application.id,
        tier: license.tier,
        status: license.status,
        allowedPlatforms: license.allowedPlatforms,
        deviceLimit: license.deviceLimit,
        apiLimitMonthly: license.apiLimitMonthly,
        authLimitMonthly: license.authLimitMonthly,
        enrollmentLimitMonthly: license.enrollmentLimitMonthly,
        appLimit: license.appLimit,
        gpsAccess: license.gpsAccess,
        livenessAccess: license.livenessAccess,
        duplicateDetectionEnabled: license.duplicateDetectionEnabled,
        voiceInstructionsEnabled: license.voiceInstructionsEnabled,
        transferCount: license.transferCount,
        maxTransferCount: license.maxTransferCount,
        expiresAt: license.expiresAt,
        lastTransferredAt: license.lastTransferredAt,
        subscriptionId: subscription?.id ?? null,
        subscriptionPlanId: subscription?.planId ?? null,
        subscriptionUpdatedAt: subscription?.updatedAt ?? null,
      });
      const expectedPlatforms = [...license.allowedPlatforms].map(String).sort().join(',');
      const tokenPlatforms = Array.isArray(verified.platforms)
        ? [...verified.platforms].map(String).sort().join(',')
        : '';

      const claimsMatch =
        verified.lic === license.licenseKey &&
        verified.cid === company.id &&
        verified.aid === application.id &&
        verified.tier === license.tier &&
        verified.deviceLimit === license.deviceLimit &&
        tokenPlatforms === expectedPlatforms &&
        Boolean(verified.entitlementHash) &&
        verified.entitlementHash === currentEntitlementHash;

      offlineValid = claimsMatch;
      offlineTokenReason = claimsMatch ? 'VALID' : 'ENTITLEMENT_CHANGED_OR_REVOKED';
    }
  }

  res.json({
    valid: true,
    requestId,
    boundAppId: application.id,
    boundAppName: application.name,
    tier: license.tier,
    status: license.status,
    expiresAt: license.expiresAt,
    allowedPlatforms: license.allowedPlatforms,
    quotas: {
      apiLimitMonthly: license.apiLimitMonthly,
      authLimitMonthly: license.authLimitMonthly,
      enrollmentLimitMonthly: license.enrollmentLimitMonthly,
      deviceLimit: license.deviceLimit,
      gpsAccess: license.gpsAccess,
      livenessAccess: license.livenessAccess,
      duplicateDetectionEnabled: license.duplicateDetectionEnabled,
      voiceInstructionsEnabled: license.voiceInstructionsEnabled,
    },
    offlineTokenValid: offlineValid,
    offlineTokenReason,
  });
});

// Standalone Liveness Evaluation Endpoint
sdkRouter.post('/face/liveness', requireSdkAuth, async (req: SdkRequest, res) => {
  const requestId = req.requestId || '';
  const { application, company, periodKey } = req.sdkContext!;
  const { quality, liveness } = req.body as {
    quality?: FaceQualityInput;
    liveness?: LivenessSignalsInput;
  };

  const qualityRes = assessFaceQuality(
    quality || { faceCount: 1, luminance: 0.7, sharpness: 0.7, faceAreaRatio: 0.25 }
  );
  const livenessRes = evaluateLayeredLiveness(
    application.livenessMode,
    liveness || {
      blinkDetected: false,
      eyeOpenLeft: 1,
      eyeOpenRight: 1,
      smileScore: 0,
      headYawDeg: 0,
      headPitchDeg: 0,
      challengesCompleted: [],
      requiredChallenges: application.requiredChallenges,
      frameCount: 1,
      landmarkVariance: 0,
      textureVariance: 0,
      moireFlickerScore: 0,
      motionCorrelation: 0,
    }
  );

  await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1 });

  const passed = qualityRes.passed && livenessRes.passed;
  res.status(passed ? 200 : 403).json({
    success: passed,
    requestId,
    livenessPassed: livenessRes.passed,
    qualityPassed: qualityRes.passed,
    qualityScore: qualityRes.qualityScore,
    spoofRiskScore: livenessRes.spoofRiskScore,
    errorCode: !qualityRes.passed ? qualityRes.errorCode : livenessRes.errorCode,
    reasons: [...qualityRes.reasons, ...livenessRes.reasons],
    checks: livenessRes.checks,
    limitationsNote: livenessRes.limitationsNote,
  });
});

// Standalone 1:N Duplicate Face Detection Endpoint
sdkRouter.post('/face/duplicate-check', requireSdkAuth, async (req: SdkRequest, res) => {
  const requestId = req.requestId || '';
  const { application, company, periodKey } = req.sdkContext!;
  const { externalUserId, embedding } = req.body as {
    externalUserId?: string;
    embedding?: number[];
  };

  let probeVec: number[];
  try {
    probeVec = normalizeEmbedding(embedding);
  } catch (err: unknown) {
    return res.status(400).json({
      success: false,
      requestId,
      errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
      message: 'Valid normalized facial embedding vector is required.',
    });
  }

  const thresholds = await getGlobalThresholds();
  const sameThreshold = application.duplicateThreshold || thresholds.sameClientDuplicateThreshold;
  const scan = await runDuplicateScan({
    probeVec,
    companyId: company.id,
    appId: application.id,
    attemptedExternalUserId: (externalUserId || '').trim(),
    sameClientThreshold: sameThreshold,
    crossClientThreshold: thresholds.crossClientDuplicateThreshold,
    requestId,
  });

  await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1 });

  if (!scan.isDuplicate) {
    return res.json({
      success: true,
      requestId,
      isDuplicate: false,
      thresholdUsed: sameThreshold,
    });
  }

  const prompts = buildDuplicateVoicePrompts(
    scan.scope,
    scan.scope === 'same_client' ? scan.match.externalUserId : undefined
  );

  await db.insert(duplicateDetectionEvents).values({
    companyId: company.id,
    appId: application.id,
    attemptedExternalUserId: (externalUserId || 'unspecified').trim(),
    matchedCompanyId: scan.match.companyId,
    matchedAppId: scan.match.appId,
    matchedExternalUserId: scan.match.externalUserId,
    scope: scan.scope,
    similarityScore: scan.match.similarityScore,
    thresholdUsed: scan.thresholdUsed,
    actionTaken: 'flagged',
    reviewStatus: 'open',
    requestId,
  });

  // Never disclose another tenant's companyId or externalUserId on cross_client matches!
  if (scan.scope === 'same_client') {
    return res.status(409).json({
      success: false,
      requestId,
      isDuplicate: true,
      duplicateScope: 'same_client',
      errorCode: 'DUPLICATE_FACE_DETECTED',
      existingExternalUserId: scan.match.externalUserId,
      similarityScore: scan.match.similarityScore,
      thresholdUsed: scan.thresholdUsed,
      voicePrompts: prompts,
      message: prompts.hinglish,
    });
  }

  return res.status(409).json({
    success: false,
    requestId,
    isDuplicate: true,
    duplicateScope: 'cross_client',
    errorCode: 'DUPLICATE_FACE_DETECTED',
    similarityScore: scan.match.similarityScore,
    thresholdUsed: scan.thresholdUsed,
    voicePrompts: prompts,
    message: prompts.en,
  });
});

sdkRouter.post('/face/enroll', requireSdkAuth, async (req: SdkRequest, res) => {
  const startedAt = Date.now();
  const requestId = req.requestId || '';
  const { application, company, license, platform, periodKey } = req.sdkContext!;
  const {
    externalUserId,
    consentAccepted,
    consentVersion,
    embedding,
    quality,
    liveness,
    gps,
    deviceId,
    sdkVersion,
  } = req.body as {
    externalUserId?: string;
    consentAccepted?: boolean;
    consentVersion?: string;
    embedding?: number[];
    quality?: FaceQualityInput;
    liveness?: LivenessSignalsInput;
    gps?: GpsPayload;
    deviceId?: number;
    sdkVersion?: string;
  };

  if (!externalUserId || externalUserId.trim().length < 1) {
    return res.status(400).json({ success: false, requestId, errorCode: 'MISSING_USER_ID', message: 'externalUserId is required.' });
  }
  const cleanUserId = externalUserId.trim();

  if (!consentAccepted) {
    return res.status(400).json({
      success: false,
      requestId,
      errorCode: 'CONSENT_REQUIRED',
      message: 'Explicit biometric consent (consentAccepted: true) is mandatory prior to enrollment.',
    });
  }

  // Enforce monthly enrollment quota from active license
  const enrollQuotaRows = await db
    .select({
      totalEnrolls: sql<number>`coalesce(sum(${usageRecords.enrollCount}), 0)::int`,
    })
    .from(usageRecords)
    .where(and(eq(usageRecords.companyId, company.id), eq(usageRecords.periodKey, periodKey)));
  const currentEnrolls = Number(enrollQuotaRows[0]?.totalEnrolls ?? 0);
  if (license.enrollmentLimitMonthly > 0 && currentEnrolls >= license.enrollmentLimitMonthly) {
    return res.status(429).json({
      success: false,
      requestId,
      errorCode: 'ENROLLMENT_QUOTA_EXCEEDED',
      message: `Monthly enrollment limit (${license.enrollmentLimitMonthly}) reached for this license.`,
    });
  }

  let normalizedVec: number[];
  try {
    normalizedVec = normalizeEmbedding(embedding);
  } catch (err: unknown) {
    return res.status(400).json({
      success: false,
      requestId,
      errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
      message: 'Valid normalized facial embedding vector is required.',
    });
  }

  const qualityRes = assessFaceQuality(
    quality || { faceCount: 1, luminance: 0.7, sharpness: 0.7, faceAreaRatio: 0.25 }
  );
  if (!qualityRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType: 'enroll',
      platform,
      qualityScore: qualityRes.qualityScore,
      status: 'failed',
      errorCode: qualityRes.errorCode,
      failureReason: qualityRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(422).json({
      success: false,
      requestId,
      errorCode: qualityRes.errorCode,
      reasons: qualityRes.reasons,
      qualityScore: qualityRes.qualityScore,
    });
  }

  const livenessRes = evaluateLayeredLiveness(
    application.livenessMode,
    liveness || {
      blinkDetected: false,
      eyeOpenLeft: 1,
      eyeOpenRight: 1,
      smileScore: 0,
      headYawDeg: 0,
      headPitchDeg: 0,
      challengesCompleted: [],
      requiredChallenges: application.requiredChallenges,
      frameCount: 1,
      landmarkVariance: 0,
      textureVariance: 0,
      moireFlickerScore: 0,
      motionCorrelation: 0,
    }
  );
  if (!livenessRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType: 'enroll',
      platform,
      livenessPassed: false,
      spoofRiskScore: livenessRes.spoofRiskScore,
      qualityScore: qualityRes.qualityScore,
      status: 'blocked',
      errorCode: livenessRes.errorCode,
      failureReason: livenessRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(403).json({
      success: false,
      requestId,
      errorCode: livenessRes.errorCode,
      reasons: livenessRes.reasons,
      spoofRiskScore: livenessRes.spoofRiskScore,
      checks: livenessRes.checks,
      limitationsNote: livenessRes.limitationsNote,
    });
  }

  const gpsRes = evaluateGpsPolicy(
    {
      gpsEnabled: Boolean(license.gpsAccess) && application.gpsEnabled,
      gpsRequired: Boolean(license.gpsAccess) && application.gpsRequired,
      geofenceLat: application.geofenceLat,
      geofenceLng: application.geofenceLng,
      geofenceRadiusM: application.geofenceRadiusM,
      accuracyThresholdM: application.gpsAccuracyThresholdM,
    },
    gps
  );
  if (!gpsRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType: 'enroll',
      platform,
      livenessPassed: true,
      gpsLat: gps?.latitude ?? null,
      gpsLng: gps?.longitude ?? null,
      gpsAccuracyM: gps?.accuracyMeters ?? null,
      gpsMockRisk: gpsRes.mockRiskDetected,
      gpsPassed: false,
      gpsStatus: gpsRes.gpsStatus,
      status: 'blocked',
      errorCode: gpsRes.errorCode,
      failureReason: gpsRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(403).json({
      success: false,
      requestId,
      errorCode: gpsRes.errorCode,
      gpsStatus: gpsRes.gpsStatus,
      reasons: gpsRes.reasons,
      securityAdvisory: gpsRes.securityAdvisory,
    });
  }

  // 1:N Duplicate Face Detection prior to saving template
  if (license.duplicateDetectionEnabled && application.duplicateDetectionEnabled) {
    const thresholds = await getGlobalThresholds();
    const sameThreshold = application.duplicateThreshold || thresholds.sameClientDuplicateThreshold;
    const scan = await runDuplicateScan({
      probeVec: normalizedVec,
      companyId: company.id,
      appId: application.id,
      attemptedExternalUserId: cleanUserId,
      sameClientThreshold: sameThreshold,
      crossClientThreshold: thresholds.crossClientDuplicateThreshold,
      requestId,
    });

    if (scan.isDuplicate) {
      const prompts = buildDuplicateVoicePrompts(
        scan.scope,
        scan.scope === 'same_client' ? scan.match.externalUserId : undefined
      );

      await db.insert(duplicateDetectionEvents).values({
        companyId: company.id,
        appId: application.id,
        attemptedExternalUserId: cleanUserId,
        matchedCompanyId: scan.match.companyId,
        matchedAppId: scan.match.appId,
        matchedExternalUserId: scan.match.externalUserId,
        scope: scan.scope,
        similarityScore: scan.match.similarityScore,
        thresholdUsed: scan.thresholdUsed,
        actionTaken: 'blocked',
        reviewStatus: 'open',
        requestId,
      });

      await recordSecurityEvent({
        companyId: company.id,
        eventType: scan.scope === 'same_client' ? 'DUPLICATE_FACE_SAME_CLIENT' : 'DUPLICATE_FACE_CROSS_CLIENT',
        severity: scan.scope === 'cross_client' ? 'high' : 'medium',
        description:
          scan.scope === 'same_client'
            ? `Blocked duplicate enrollment for '${cleanUserId}': matches existing '${scan.match.externalUserId}' (${(scan.match.similarityScore * 100).toFixed(1)}%).`
            : `Blocked cross-client duplicate face match on company #${company.id} ('${cleanUserId}') matching company #${scan.match.companyId} (${(scan.match.similarityScore * 100).toFixed(1)}%).`,
        requestId,
        ipAddress: req.ip || '',
      });

      await createNotification({
        companyId: company.id,
        title: 'Duplicate Face Alert',
        message:
          scan.scope === 'same_client'
            ? `Enrollment blocked for User ID ${cleanUserId}: biometric face already registered under User ID ${scan.match.externalUserId}.`
            : `Enrollment blocked for User ID ${cleanUserId}: duplicate face alert triggered for review.`,
        type: 'warning',
      });

      await db.insert(authSessions).values({
        companyId: company.id,
        appId: application.id,
        externalUserId: cleanUserId,
        deviceId: deviceId || null,
        sessionType: 'enroll',
        platform,
        similarityScore: scan.match.similarityScore,
        livenessPassed: true,
        spoofRiskScore: livenessRes.spoofRiskScore,
        qualityScore: qualityRes.qualityScore,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        gpsAccuracyM: gps?.accuracyMeters ?? null,
        gpsMockRisk: gpsRes.mockRiskDetected,
        gpsPassed: gpsRes.passed,
        gpsStatus: gpsRes.gpsStatus,
        status: 'blocked',
        errorCode: 'DUPLICATE_FACE_DETECTED',
        failureReason:
          scan.scope === 'same_client'
            ? `Matched existing User ID ${scan.match.externalUserId}`
            : 'Matched protected cross-client biometric record',
        requestId,
        durationMs: Date.now() - startedAt,
        sdkVersion: sdkVersion || '2.4.0',
        ipAddress: req.ip || '',
      });

      await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });

      if (scan.scope === 'same_client') {
        return res.status(409).json({
          success: false,
          enrolled: false,
          requestId,
          isDuplicate: true,
          duplicateScope: 'same_client',
          errorCode: 'DUPLICATE_FACE_DETECTED',
          existingExternalUserId: scan.match.externalUserId,
          similarityScore: scan.match.similarityScore,
          thresholdUsed: scan.thresholdUsed,
          voicePrompts: prompts,
          message: prompts.hinglish,
        });
      }

      // Cross-client response strictly withholds other company's identity or externalUserId
      return res.status(409).json({
        success: false,
        enrolled: false,
        requestId,
        isDuplicate: true,
        duplicateScope: 'cross_client',
        errorCode: 'DUPLICATE_FACE_DETECTED',
        similarityScore: scan.match.similarityScore,
        thresholdUsed: scan.thresholdUsed,
        voicePrompts: prompts,
        message: prompts.en,
      });
    }
  }

  const enc = encryptSensitive(JSON.stringify(normalizedVec));
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + company.retentionDays);

  await db
    .insert(faceTemplates)
    .values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      encryptedEmbedding: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      qualityScore: qualityRes.qualityScore,
      landmarkCount: 478,
      consentGrantedAt: new Date(),
      consentVersion: consentVersion || 'v1.0',
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [faceTemplates.appId, faceTemplates.externalUserId],
      set: {
        encryptedEmbedding: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        qualityScore: qualityRes.qualityScore,
        consentGrantedAt: new Date(),
        expiresAt,
        updatedAt: new Date(),
      },
    });

  const [session] = await db
    .insert(authSessions)
    .values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType: 'enroll',
      platform,
      similarityScore: 1,
      livenessPassed: true,
      livenessChallenges: liveness?.challengesCompleted || [],
      spoofRiskScore: livenessRes.spoofRiskScore,
      qualityScore: qualityRes.qualityScore,
      gpsLat: gps?.latitude ?? null,
      gpsLng: gps?.longitude ?? null,
      gpsAccuracyM: gps?.accuracyMeters ?? null,
      gpsMockRisk: gpsRes.mockRiskDetected,
      gpsPassed: true,
      gpsStatus: gpsRes.gpsStatus,
      status: 'passed',
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    })
    .returning();

  await incrementUsage(company.id, application.id, periodKey, {
    apiCalls: 1,
    enrolls: 1,
  });

  res.status(201).json({
    success: true,
    enrolled: true,
    requestId,
    sessionId: session.id,
    timestamp: session.createdAt,
    externalUserId: cleanUserId,
    qualityScore: qualityRes.qualityScore,
    livenessPassed: true,
    spoofRiskScore: livenessRes.spoofRiskScore,
    gpsPassed: gpsRes.passed,
    gpsStatus: gpsRes.gpsStatus,
    retentionExpiresAt: expiresAt.toISOString(),
  });
});

async function handleVerification(
  req: SdkRequest,
  res: any,
  sessionType: 'verify' | 'login'
) {
  const startedAt = Date.now();
  const requestId = req.requestId || '';
  const { application, company, license, platform, periodKey } = req.sdkContext!;
  const { externalUserId, embedding, quality, liveness, gps, deviceId, sdkVersion } = req.body as {
    externalUserId?: string;
    embedding?: number[];
    quality?: FaceQualityInput;
    liveness?: LivenessSignalsInput;
    gps?: GpsPayload;
    deviceId?: number;
    sdkVersion?: string;
  };

  if (!externalUserId || !externalUserId.trim()) {
    return res.status(400).json({ success: false, requestId, errorCode: 'MISSING_USER_ID', message: 'externalUserId is required.' });
  }
  const cleanUserId = externalUserId.trim();

  // Enforce monthly auth verification quota
  const authQuotaRows = await db
    .select({
      totalAuths: sql<number>`coalesce(${usageRecords.authSuccessCount} + ${usageRecords.authFailCount}, 0)::int`,
    })
    .from(usageRecords)
    .where(and(eq(usageRecords.companyId, company.id), eq(usageRecords.periodKey, periodKey)));
  const currentAuths = Number(authQuotaRows[0]?.totalAuths ?? 0);
  if (license.authLimitMonthly > 0 && currentAuths >= license.authLimitMonthly) {
    return res.status(429).json({
      success: false,
      verified: false,
      requestId,
      errorCode: 'AUTH_QUOTA_EXCEEDED',
      message: `Monthly verification quota (${license.authLimitMonthly}) reached for this license.`,
    });
  }

  let probeVec: number[];
  try {
    probeVec = normalizeEmbedding(embedding);
  } catch (err: unknown) {
    return res.status(400).json({
      success: false,
      requestId,
      errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
      message: 'Valid normalized facial embedding vector is required.',
    });
  }

  const [template] = await db
    .select()
    .from(faceTemplates)
    .where(
      and(
        eq(faceTemplates.appId, application.id),
        eq(faceTemplates.companyId, company.id),
        eq(faceTemplates.externalUserId, cleanUserId)
      )
    )
    .limit(1);

  if (!template) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType,
      platform,
      status: 'failed',
      errorCode: 'TEMPLATE_NOT_FOUND',
      failureReason: 'No enrolled biometric template found for this user.',
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(404).json({
      success: false,
      verified: false,
      requestId,
      errorCode: 'TEMPLATE_NOT_FOUND',
      message: 'No enrolled biometric template found for this user.',
    });
  }

  if (template.expiresAt && new Date(template.expiresAt) < new Date()) {
    return res.status(403).json({
      success: false,
      verified: false,
      requestId,
      errorCode: 'TEMPLATE_EXPIRED',
      message: 'Biometric template exceeded retention window and must be re-enrolled.',
    });
  }

  const qualityRes = assessFaceQuality(
    quality || { faceCount: 1, luminance: 0.7, sharpness: 0.7, faceAreaRatio: 0.25 }
  );
  if (!qualityRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType,
      platform,
      qualityScore: qualityRes.qualityScore,
      status: 'failed',
      errorCode: qualityRes.errorCode,
      failureReason: qualityRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(422).json({
      success: false,
      verified: false,
      requestId,
      errorCode: qualityRes.errorCode,
      reasons: qualityRes.reasons,
    });
  }

  const livenessRes = evaluateLayeredLiveness(
    application.livenessMode,
    liveness || {
      blinkDetected: false,
      eyeOpenLeft: 1,
      eyeOpenRight: 1,
      smileScore: 0,
      headYawDeg: 0,
      headPitchDeg: 0,
      challengesCompleted: [],
      requiredChallenges: application.requiredChallenges,
      frameCount: 1,
      landmarkVariance: 0,
      textureVariance: 0,
      moireFlickerScore: 0,
      motionCorrelation: 0,
    }
  );
  if (!livenessRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType,
      platform,
      livenessPassed: false,
      spoofRiskScore: livenessRes.spoofRiskScore,
      qualityScore: qualityRes.qualityScore,
      status: 'blocked',
      errorCode: livenessRes.errorCode,
      failureReason: livenessRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(403).json({
      success: false,
      verified: false,
      requestId,
      errorCode: livenessRes.errorCode,
      reasons: livenessRes.reasons,
      spoofRiskScore: livenessRes.spoofRiskScore,
      checks: livenessRes.checks,
      limitationsNote: livenessRes.limitationsNote,
    });
  }

  const gpsRes = evaluateGpsPolicy(
    {
      gpsEnabled: Boolean(license.gpsAccess) && application.gpsEnabled,
      gpsRequired: Boolean(license.gpsAccess) && application.gpsRequired,
      geofenceLat: application.geofenceLat,
      geofenceLng: application.geofenceLng,
      geofenceRadiusM: application.geofenceRadiusM,
      accuracyThresholdM: application.gpsAccuracyThresholdM,
    },
    gps
  );
  if (!gpsRes.passed) {
    await db.insert(authSessions).values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType,
      platform,
      livenessPassed: true,
      gpsLat: gps?.latitude ?? null,
      gpsLng: gps?.longitude ?? null,
      gpsAccuracyM: gps?.accuracyMeters ?? null,
      gpsMockRisk: gpsRes.mockRiskDetected,
      gpsPassed: false,
      gpsStatus: gpsRes.gpsStatus,
      status: 'blocked',
      errorCode: gpsRes.errorCode,
      failureReason: gpsRes.reasons.join('; '),
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    });
    await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1, authFail: 1 });
    return res.status(403).json({
      success: false,
      verified: false,
      requestId,
      errorCode: gpsRes.errorCode,
      gpsStatus: gpsRes.gpsStatus,
      reasons: gpsRes.reasons,
      securityAdvisory: gpsRes.securityAdvisory,
    });
  }

  const enrolledVec = JSON.parse(
    decryptSensitive(template.encryptedEmbedding, template.iv, template.authTag)
  ) as number[];

  const matchEval = evaluateBiometricMatch(probeVec, enrolledVec, application.matchThreshold, {
    disallowNeuralFallback: true,
  });
  const similarityScore = matchEval.similarityScore;
  const verified = matchEval.verified;

  const [session] = await db
    .insert(authSessions)
    .values({
      companyId: company.id,
      appId: application.id,
      externalUserId: cleanUserId,
      deviceId: deviceId || null,
      sessionType,
      platform,
      similarityScore,
      livenessPassed: true,
      livenessChallenges: liveness?.challengesCompleted || [],
      spoofRiskScore: livenessRes.spoofRiskScore,
      qualityScore: qualityRes.qualityScore,
      gpsLat: gps?.latitude ?? null,
      gpsLng: gps?.longitude ?? null,
      gpsAccuracyM: gps?.accuracyMeters ?? null,
      gpsMockRisk: gpsRes.mockRiskDetected,
      gpsPassed: gpsRes.passed,
      gpsStatus: gpsRes.gpsStatus,
      status: verified ? 'passed' : 'failed',
      errorCode: verified ? '' : 'FACE_MISMATCH',
      failureReason: verified ? '' : matchEval.rejectionReason,
      requestId,
      durationMs: Date.now() - startedAt,
      sdkVersion: sdkVersion || '2.4.0',
      ipAddress: req.ip || '',
    })
    .returning();

  await incrementUsage(company.id, application.id, periodKey, {
    apiCalls: 1,
    authSuccess: verified ? 1 : 0,
    authFail: verified ? 0 : 1,
  });

  res.status(verified ? 200 : 401).json({
    success: verified,
    verified,
    requestId,
    sessionId: session.id,
    timestamp: session.createdAt,
    externalUserId: cleanUserId,
    similarityScore,
    threshold: application.matchThreshold,
    livenessPassed: true,
    spoofRiskScore: livenessRes.spoofRiskScore,
    gpsPassed: gpsRes.passed,
    gpsStatus: gpsRes.gpsStatus,
    gpsDistanceMeters: gpsRes.distanceMeters,
    errorCode: verified ? '' : 'FACE_MISMATCH',
    verificationDetails: {
      qualityScore: qualityRes.qualityScore,
      livenessChecks: livenessRes.checks,
      gpsAdvisory: gpsRes.securityAdvisory,
      matchingMode: matchEval.mode,
      subspaces: matchEval.subspaces,
    },
  });
}

sdkRouter.post('/face/verify', requireSdkAuth, (req: SdkRequest, res) =>
  handleVerification(req, res, 'verify')
);

sdkRouter.post('/face/login', requireSdkAuth, (req: SdkRequest, res) =>
  handleVerification(req, res, 'login')
);

sdkRouter.delete('/face/template/:externalUserId', requireSdkAuth, async (req: SdkRequest, res) => {
  const requestId = req.requestId || '';
  const { application, company, periodKey } = req.sdkContext!;
  const externalUserId = req.params.externalUserId.trim();
  const deleted = await db
    .delete(faceTemplates)
    .where(
      and(
        eq(faceTemplates.appId, application.id),
        eq(faceTemplates.companyId, company.id),
        eq(faceTemplates.externalUserId, externalUserId)
      )
    )
    .returning();

  await incrementUsage(company.id, application.id, periodKey, { apiCalls: 1 });

  await writeAuditLog({
    companyId: company.id,
    actorUid: `sdk:${application.id}`,
    actorRole: 'sdk',
    action: 'SDK_BIOMETRIC_ERASED',
    resourceType: 'face_template',
    resourceId: externalUserId,
    ipAddress: req.ip || '',
  });

  res.json({ deleted: deleted.length > 0, externalUserId, requestId });
});
