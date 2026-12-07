import { Router } from 'express';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  apiKeys,
  applications,
  licenses,
  platformSettings,
  testUsers,
  testFaceTemplates,
  testSessions,
  testPerformanceRecords,
} from '../../db/schema.ts';
import { DEFAULT_TESTING_LAB_CONFIG } from '../../db/seed.ts';
import { requireAuth, requireCompanyContext, type AuthRequest } from '../middleware/auth.ts';
import { decryptSensitive, encryptSensitive, hashApiKey } from '../services/crypto.ts';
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
import { writeAuditLog } from '../services/auditService.ts';

export const testingLabRouter = Router();

testingLabRouter.use(requireAuth, requireCompanyContext);

async function validateOptionalBackendCredentials(
  companyId: number,
  rawApiKey?: string,
  licenseKey?: string
): Promise<{ ok: true; app?: typeof applications.$inferSelect; license?: typeof licenses.$inferSelect } | { ok: false; status: number; errorCode: string; message: string }> {
  if (!rawApiKey && !licenseKey) {
    return { ok: true };
  }
  if (!rawApiKey || !licenseKey) {
    return {
      ok: false,
      status: 401,
      errorCode: 'MISSING_CREDENTIALS',
      message: 'Both API Key and License Key are required for Backend API Testing Mode.',
    };
  }

  const keyHash = hashApiKey(rawApiKey.trim());
  const [keyRec] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.companyId, companyId)))
    .limit(1);

  if (!keyRec) {
    return { ok: false, status: 401, errorCode: 'INVALID_API_KEY', message: 'API key not found for this workspace.' };
  }
  if (keyRec.status !== 'active' || keyRec.revokedAt) {
    return { ok: false, status: 403, errorCode: 'API_KEY_REVOKED', message: 'API key has been revoked.' };
  }
  if (keyRec.expiresAt && new Date(keyRec.expiresAt) < new Date()) {
    return { ok: false, status: 403, errorCode: 'API_KEY_EXPIRED', message: 'API key has expired.' };
  }

  const [lic] = await db
    .select()
    .from(licenses)
    .where(
      and(
        eq(licenses.licenseKey, licenseKey.trim()),
        eq(licenses.appId, keyRec.appId),
        eq(licenses.companyId, companyId)
      )
    )
    .limit(1);

  if (!lic) {
    return { ok: false, status: 403, errorCode: 'INVALID_LICENSE', message: 'License key does not match the selected application.' };
  }
  if (lic.status === 'revoked') {
    return { ok: false, status: 403, errorCode: 'LICENSE_REVOKED', message: lic.revokedReason || 'Your license has been revoked.' };
  }
  if (lic.status === 'suspended') {
    return { ok: false, status: 403, errorCode: 'LICENSE_SUSPENDED', message: 'Your license is currently suspended.' };
  }
  if (lic.status === 'expired' || (lic.expiresAt && new Date(lic.expiresAt) < new Date())) {
    return { ok: false, status: 403, errorCode: 'LICENSE_EXPIRED', message: 'Your license has expired.' };
  }

  const [app] = await db
    .select()
    .from(applications)
    .where(and(eq(applications.id, keyRec.appId), eq(applications.companyId, companyId)))
    .limit(1);

  if (!app || app.status !== 'active' || !app.isActiveBinding) {
    return {
      ok: false,
      status: 403,
      errorCode: 'APPLICATION_NOT_AUTHORIZED',
      message: 'Application is disabled or no longer the active bound application.',
    };
  }

  db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, keyRec.id)).catch(() => {});

  return { ok: true, app, license: lic };
}

testingLabRouter.get('/settings', async (req: AuthRequest, res) => {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'testing_lab_config'))
      .limit(1);
    res.json({
      config: { ...DEFAULT_TESTING_LAB_CONFIG, ...(row?.value || {}) },
    });
  } catch (err) {
    console.error('Testing lab settings error:', err);
    res.status(500).json({ error: 'Failed to load testing lab settings' });
  }
});

// Test Users CRUD
testingLabRouter.get('/users', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const enrolledFilter = typeof req.query.enrolled === 'string' ? req.query.enrolled : 'all';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

    const [usersRows, templateRows, sessionRows] = await Promise.all([
      db.select().from(testUsers).where(eq(testUsers.companyId, companyId)).orderBy(desc(testUsers.createdAt)),
      db.select().from(testFaceTemplates).where(eq(testFaceTemplates.companyId, companyId)),
      db
        .select()
        .from(testSessions)
        .where(eq(testSessions.companyId, companyId))
        .orderBy(desc(testSessions.createdAt)),
    ]);

    const tplMap = new Map(templateRows.map((t) => [t.testUserId, t]));

    let enriched = usersRows.map((u) => {
      const tpl = tplMap.get(u.id);
      const userSessions = sessionRows.filter(
        (s) => s.testUserId === u.id || s.externalUserId === u.externalUserId
      );
      return {
        ...u,
        enrolled: Boolean(tpl),
        templateId: tpl?.id ?? null,
        qualityScore: tpl?.qualityScore ?? null,
        embeddingDim: tpl?.embeddingDim ?? null,
        enrolledAt: tpl?.updatedAt ?? null,
        sessionCount: userSessions.length,
        lastVerification: userSessions[0] ?? null,
        recentHistory: userSessions.slice(0, 10),
      };
    });

    if (search) {
      enriched = enriched.filter(
        (u) =>
          u.fullName.toLowerCase().includes(search) ||
          u.externalUserId.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.department.toLowerCase().includes(search)
      );
    }
    if (enrolledFilter === 'enrolled') {
      enriched = enriched.filter((u) => u.enrolled);
    } else if (enrolledFilter === 'unenrolled') {
      enriched = enriched.filter((u) => !u.enrolled);
    }
    if (statusFilter !== 'all') {
      enriched = enriched.filter((u) => u.status === statusFilter);
    }

    res.json({ users: enriched });
  } catch (err) {
    console.error('List test users error:', err);
    res.status(500).json({ error: 'Failed to load test users' });
  }
});

testingLabRouter.post('/users', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const { externalUserId, fullName, email, department, notes } = req.body as Record<string, unknown>;

    if (typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({ error: 'Full name (min 2 chars) is required.' });
    }

    const extId =
      typeof externalUserId === 'string' && externalUserId.trim().length >= 2
        ? externalUserId.trim()
        : `qa_${fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36).slice(-4)}`;

    const [created] = await db
      .insert(testUsers)
      .values({
        companyId,
        createdByUid: req.dbUser!.uid,
        externalUserId: extId,
        fullName: fullName.trim(),
        email: typeof email === 'string' ? email.trim() : '',
        department: typeof department === 'string' && department.trim() ? department.trim() : 'QA Lab',
        notes: typeof notes === 'string' ? notes.trim() : '',
        status: 'active',
      })
      .returning();

    res.status(201).json({ user: created });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('unique') || msg.includes('duplicate')) {
      return res.status(409).json({ error: 'A test user with that External User ID already exists.' });
    }
    console.error('Create test user error:', err);
    res.status(500).json({ error: 'Failed to create test user' });
  }
});

testingLabRouter.patch('/users/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const userId = Number(req.params.id);
    const body = req.body as Record<string, unknown>;

    const [existing] = await db
      .select()
      .from(testUsers)
      .where(and(eq(testUsers.id, userId), eq(testUsers.companyId, companyId)))
      .limit(1);

    if (!existing) return res.status(404).json({ error: 'Test user not found' });

    const [updated] = await db
      .update(testUsers)
      .set({
        fullName:
          typeof body.fullName === 'string' && body.fullName.trim()
            ? body.fullName.trim()
            : existing.fullName,
        email: typeof body.email === 'string' ? body.email.trim() : existing.email,
        department:
          typeof body.department === 'string' ? body.department.trim() : existing.department,
        notes: typeof body.notes === 'string' ? body.notes.trim() : existing.notes,
        status: body.status === 'active' || body.status === 'disabled' ? body.status : existing.status,
        updatedAt: new Date(),
      })
      .where(and(eq(testUsers.id, userId), eq(testUsers.companyId, companyId)))
      .returning();

    res.json({ user: updated });
  } catch (err) {
    console.error('Update test user error:', err);
    res.status(500).json({ error: 'Failed to update test user' });
  }
});

testingLabRouter.delete('/users/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const userId = Number(req.params.id);
    const deleted = await db
      .delete(testUsers)
      .where(and(eq(testUsers.id, userId), eq(testUsers.companyId, companyId)))
      .returning();

    if (deleted.length === 0) return res.status(404).json({ error: 'Test user not found' });
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete test user error:', err);
    res.status(500).json({ error: 'Failed to delete test user' });
  }
});

testingLabRouter.delete('/users/:id/template', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const userId = Number(req.params.id);
    const deleted = await db
      .delete(testFaceTemplates)
      .where(and(eq(testFaceTemplates.testUserId, userId), eq(testFaceTemplates.companyId, companyId)))
      .returning();
    res.json({ deleted: deleted.length > 0 });
  } catch (err) {
    console.error('Delete test template error:', err);
    res.status(500).json({ error: 'Failed to delete test face template' });
  }
});

testingLabRouter.post('/users/:id/reset', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const userId = Number(req.params.id);
    const [u] = await db
      .select()
      .from(testUsers)
      .where(and(eq(testUsers.id, userId), eq(testUsers.companyId, companyId)))
      .limit(1);
    if (!u) return res.status(404).json({ error: 'Test user not found' });

    await db.transaction(async (tx) => {
      await tx
        .delete(testFaceTemplates)
        .where(and(eq(testFaceTemplates.testUserId, userId), eq(testFaceTemplates.companyId, companyId)));
      await tx
        .delete(testSessions)
        .where(and(eq(testSessions.testUserId, userId), eq(testSessions.companyId, companyId)));
    });

    res.json({ reset: true });
  } catch (err) {
    console.error('Reset test user error:', err);
    res.status(500).json({ error: 'Failed to reset test user' });
  }
});

// Backend API Testing Mode: Enroll & Verify strictly inside Testing Lab tables
testingLabRouter.post('/enroll', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const {
      externalUserId,
      fullName,
      consentAccepted,
      embedding,
      quality,
      liveness,
      gps,
      apiKey,
      licenseKey,
      voiceLanguage,
      durationMs,
      gpsEnabled,
      gpsRequired,
      geofenceLat,
      geofenceLng,
      geofenceRadiusM,
      gpsAccuracyThresholdM,
      livenessMode,
    } = req.body as {
      externalUserId?: string;
      fullName?: string;
      consentAccepted?: boolean;
      embedding?: number[];
      quality?: FaceQualityInput;
      liveness?: LivenessSignalsInput;
      gps?: GpsPayload;
      apiKey?: string;
      licenseKey?: string;
      voiceLanguage?: string;
      durationMs?: number;
      gpsEnabled?: boolean;
      gpsRequired?: boolean;
      geofenceLat?: number | null;
      geofenceLng?: number | null;
      geofenceRadiusM?: number;
      gpsAccuracyThresholdM?: number;
      livenessMode?: string;
    };

    const credCheck = await validateOptionalBackendCredentials(companyId, apiKey, licenseKey);
    if (!credCheck.ok) {
      return res.status(credCheck.status).json({
        success: false,
        enrolled: false,
        errorCode: credCheck.errorCode,
        message: credCheck.message,
      });
    }

    if (!externalUserId || !externalUserId.trim()) {
      return res.status(400).json({ success: false, errorCode: 'MISSING_USER_ID', message: 'External User ID is required.' });
    }
    if (!consentAccepted) {
      return res.status(400).json({ success: false, errorCode: 'CONSENT_REQUIRED', message: 'Biometric consent is required.' });
    }

    let normalizedVec: number[];
    try {
      normalizedVec = normalizeEmbedding(embedding);
    } catch (err: unknown) {
      return res.status(400).json({
        success: false,
        errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
        message: 'Valid facial embedding vector is required.',
      });
    }

    const cleanExtId = externalUserId.trim();

    // Ensure test_users row exists
    let [testUser] = await db
      .select()
      .from(testUsers)
      .where(and(eq(testUsers.companyId, companyId), eq(testUsers.externalUserId, cleanExtId)))
      .limit(1);

    if (!testUser) {
      [testUser] = await db
        .insert(testUsers)
        .values({
          companyId,
          createdByUid: req.dbUser!.uid,
          externalUserId: cleanExtId,
          fullName: (fullName && fullName.trim()) || cleanExtId,
          department: 'Testing Lab',
          status: 'active',
        })
        .returning();
    }

    const qualityRes = assessFaceQuality(
      quality || { faceCount: 1, luminance: 0.7, sharpness: 0.7, faceAreaRatio: 0.25 }
    );
    if (!qualityRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: testUser.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'enroll',
        qualityScore: qualityRes.qualityScore,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'failed',
        errorCode: qualityRes.errorCode,
        details: { reasons: qualityRes.reasons },
      });
      return res.status(422).json({
        success: false,
        enrolled: false,
        errorCode: qualityRes.errorCode,
        reasons: qualityRes.reasons,
      });
    }

    const effectiveMode = livenessMode || credCheck.app?.livenessMode || 'layered';
    const livenessRes = evaluateLayeredLiveness(
      effectiveMode,
      liveness || {
        blinkDetected: false,
        eyeOpenLeft: 1,
        eyeOpenRight: 1,
        smileScore: 0,
        headYawDeg: 0,
        headPitchDeg: 0,
        challengesCompleted: [],
        frameCount: 1,
        landmarkVariance: 0,
        textureVariance: 0,
        moireFlickerScore: 0,
        motionCorrelation: 0,
      }
    );
    if (!livenessRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: testUser.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'enroll',
        livenessPassed: false,
        spoofRiskScore: livenessRes.spoofRiskScore,
        qualityScore: qualityRes.qualityScore,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'blocked',
        errorCode: livenessRes.errorCode,
        details: { reasons: livenessRes.reasons, checks: livenessRes.checks },
      });
      return res.status(403).json({
        success: false,
        enrolled: false,
        errorCode: livenessRes.errorCode,
        reasons: livenessRes.reasons,
        spoofRiskScore: livenessRes.spoofRiskScore,
      });
    }

    const gpsRes = evaluateGpsPolicy(
      {
        gpsEnabled: gpsEnabled ?? credCheck.app?.gpsEnabled ?? true,
        gpsRequired: gpsRequired ?? credCheck.app?.gpsRequired ?? false,
        geofenceLat: geofenceLat !== undefined ? geofenceLat : (credCheck.app?.geofenceLat ?? null),
        geofenceLng: geofenceLng !== undefined ? geofenceLng : (credCheck.app?.geofenceLng ?? null),
        geofenceRadiusM: gpsRequired ? (geofenceRadiusM ?? credCheck.app?.geofenceRadiusM ?? 500) : (geofenceRadiusM ?? 500),
        accuracyThresholdM: gpsAccuracyThresholdM ?? credCheck.app?.gpsAccuracyThresholdM ?? 300,
      },
      gps
    );
    if (!gpsRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: testUser.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'enroll',
        livenessPassed: true,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        gpsAccuracyM: gps?.accuracyMeters ?? null,
        gpsDistanceM: gpsRes.distanceMeters,
        gpsPassed: false,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'blocked',
        errorCode: gpsRes.errorCode,
        details: { reasons: gpsRes.reasons, gpsStatus: gpsRes.gpsStatus },
      });
      return res.status(403).json({
        success: false,
        enrolled: false,
        errorCode: gpsRes.errorCode,
        gpsStatus: gpsRes.gpsStatus,
        reasons: gpsRes.reasons,
      });
    }

    const enc = encryptSensitive(JSON.stringify(normalizedVec));
    await db
      .insert(testFaceTemplates)
      .values({
        companyId,
        testUserId: testUser.id,
        encryptedEmbedding: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        embeddingDim: normalizedVec.length,
        qualityScore: qualityRes.qualityScore,
        consentGrantedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: testFaceTemplates.testUserId,
        set: {
          encryptedEmbedding: enc.ciphertext,
          iv: enc.iv,
          authTag: enc.authTag,
          embeddingDim: normalizedVec.length,
          qualityScore: qualityRes.qualityScore,
          consentGrantedAt: new Date(),
          updatedAt: new Date(),
        },
      });

    const [session] = await db
      .insert(testSessions)
      .values({
        companyId,
        testUserId: testUser.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'enroll',
        similarityScore: 1,
        livenessPassed: true,
        challengesCompleted: liveness?.challengesCompleted || [],
        spoofRiskScore: livenessRes.spoofRiskScore,
        qualityScore: qualityRes.qualityScore,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        gpsAccuracyM: gps?.accuracyMeters ?? null,
        gpsDistanceM: gpsRes.distanceMeters,
        gpsPassed: true,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'passed',
        details: { gpsStatus: gpsRes.gpsStatus, checks: livenessRes.checks },
      })
      .returning();

    res.status(201).json({
      success: true,
      enrolled: true,
      sessionId: session.id,
      timestamp: session.createdAt,
      externalUserId: cleanExtId,
      embeddingDim: normalizedVec.length,
      qualityScore: qualityRes.qualityScore,
      livenessPassed: true,
      spoofRiskScore: livenessRes.spoofRiskScore,
      gpsPassed: gpsRes.passed,
      gpsStatus: gpsRes.gpsStatus,
    });
  } catch (err) {
    console.error('Testing lab enroll error:', err);
    res.status(500).json({ success: false, errorCode: 'INTERNAL_ERROR', message: 'Testing Lab enrollment failed.' });
  }
});

testingLabRouter.post('/verify', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const {
      externalUserId,
      embedding,
      quality,
      liveness,
      gps,
      apiKey,
      licenseKey,
      matchThreshold,
      voiceLanguage,
      durationMs,
      gpsEnabled,
      gpsRequired,
      geofenceLat,
      geofenceLng,
      geofenceRadiusM,
      gpsAccuracyThresholdM,
      livenessMode,
    } = req.body as {
      externalUserId?: string;
      embedding?: number[];
      quality?: FaceQualityInput;
      liveness?: LivenessSignalsInput;
      gps?: GpsPayload;
      apiKey?: string;
      licenseKey?: string;
      matchThreshold?: number;
      voiceLanguage?: string;
      durationMs?: number;
      gpsEnabled?: boolean;
      gpsRequired?: boolean;
      geofenceLat?: number | null;
      geofenceLng?: number | null;
      geofenceRadiusM?: number;
      gpsAccuracyThresholdM?: number;
      livenessMode?: string;
    };

    const credCheck = await validateOptionalBackendCredentials(companyId, apiKey, licenseKey);
    if (!credCheck.ok) {
      return res.status(credCheck.status).json({
        success: false,
        verified: false,
        errorCode: credCheck.errorCode,
        message: credCheck.message,
      });
    }

    if (!externalUserId || !externalUserId.trim()) {
      return res.status(400).json({ success: false, verified: false, errorCode: 'MISSING_USER_ID', message: 'External User ID is required.' });
    }

    let probeVec: number[];
    try {
      probeVec = normalizeEmbedding(embedding);
    } catch (err: unknown) {
      return res.status(400).json({
        success: false,
        verified: false,
        errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
        message: 'Valid normalized facial embedding vector is required.',
      });
    }

    const cleanExtId = externalUserId.trim();
    const [userRow] = await db
      .select()
      .from(testUsers)
      .where(and(eq(testUsers.companyId, companyId), eq(testUsers.externalUserId, cleanExtId)))
      .limit(1);

    if (!userRow) {
      return res.status(404).json({
        success: false,
        verified: false,
        errorCode: 'TEST_USER_NOT_FOUND',
        message: 'Test user not found. Enroll face first.',
      });
    }

    if (userRow.status !== 'active') {
      return res.status(403).json({
        success: false,
        verified: false,
        errorCode: 'USER_DISABLED',
        message: 'Test user is disabled.',
      });
    }

    const [template] = await db
      .select()
      .from(testFaceTemplates)
      .where(and(eq(testFaceTemplates.testUserId, userRow.id), eq(testFaceTemplates.companyId, companyId)))
      .limit(1);

    if (!template) {
      return res.status(404).json({
        success: false,
        verified: false,
        errorCode: 'TEMPLATE_NOT_FOUND',
        message: 'No enrolled test face template for this user.',
      });
    }

    const qualityRes = assessFaceQuality(
      quality || { faceCount: 1, luminance: 0.7, sharpness: 0.7, faceAreaRatio: 0.25 }
    );
    if (!qualityRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: userRow.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'verify',
        qualityScore: qualityRes.qualityScore,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'failed',
        errorCode: qualityRes.errorCode,
        details: { reasons: qualityRes.reasons },
      });
      return res.status(422).json({
        success: false,
        verified: false,
        errorCode: qualityRes.errorCode,
        reasons: qualityRes.reasons,
      });
    }

    const effectiveMode = livenessMode || credCheck.app?.livenessMode || 'layered';
    const livenessRes = evaluateLayeredLiveness(
      effectiveMode,
      liveness || {
        blinkDetected: false,
        eyeOpenLeft: 1,
        eyeOpenRight: 1,
        smileScore: 0,
        headYawDeg: 0,
        headPitchDeg: 0,
        challengesCompleted: [],
        frameCount: 1,
        landmarkVariance: 0,
        textureVariance: 0,
        moireFlickerScore: 0,
        motionCorrelation: 0,
      }
    );
    if (!livenessRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: userRow.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'verify',
        livenessPassed: false,
        spoofRiskScore: livenessRes.spoofRiskScore,
        qualityScore: qualityRes.qualityScore,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'blocked',
        errorCode: livenessRes.errorCode,
        details: { reasons: livenessRes.reasons, checks: livenessRes.checks },
      });
      return res.status(403).json({
        success: false,
        verified: false,
        errorCode: livenessRes.errorCode,
        reasons: livenessRes.reasons,
        spoofRiskScore: livenessRes.spoofRiskScore,
        checks: livenessRes.checks,
      });
    }

    const gpsRes = evaluateGpsPolicy(
      {
        gpsEnabled: gpsEnabled ?? credCheck.app?.gpsEnabled ?? true,
        gpsRequired: gpsRequired ?? credCheck.app?.gpsRequired ?? false,
        geofenceLat: geofenceLat !== undefined ? geofenceLat : (credCheck.app?.geofenceLat ?? null),
        geofenceLng: geofenceLng !== undefined ? geofenceLng : (credCheck.app?.geofenceLng ?? null),
        geofenceRadiusM: geofenceRadiusM ?? credCheck.app?.geofenceRadiusM ?? 500,
        accuracyThresholdM: gpsAccuracyThresholdM ?? credCheck.app?.gpsAccuracyThresholdM ?? 300,
      },
      gps
    );
    if (!gpsRes.passed) {
      await db.insert(testSessions).values({
        companyId,
        testUserId: userRow.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'verify',
        livenessPassed: true,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        gpsAccuracyM: gps?.accuracyMeters ?? null,
        gpsDistanceM: gpsRes.distanceMeters,
        gpsPassed: false,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: 'blocked',
        errorCode: gpsRes.errorCode,
        details: { reasons: gpsRes.reasons, gpsStatus: gpsRes.gpsStatus },
      });
      return res.status(403).json({
        success: false,
        verified: false,
        errorCode: gpsRes.errorCode,
        gpsStatus: gpsRes.gpsStatus,
        reasons: gpsRes.reasons,
      });
    }

    const enrolledVec = JSON.parse(
      decryptSensitive(template.encryptedEmbedding, template.iv, template.authTag)
    ) as number[];

    const effectiveThreshold =
      typeof matchThreshold === 'number' && matchThreshold >= 0.5 && matchThreshold <= 0.98
        ? matchThreshold
        : (credCheck.app?.matchThreshold ?? 0.78);

    const matchEval = evaluateBiometricMatch(probeVec, enrolledVec, effectiveThreshold);
    const similarityScore = matchEval.similarityScore;
    const verified = matchEval.verified;

    const [session] = await db
      .insert(testSessions)
      .values({
        companyId,
        testUserId: userRow.id,
        externalUserId: cleanExtId,
        mode: 'backend',
        sessionType: 'verify',
        similarityScore,
        livenessPassed: true,
        challengesCompleted: liveness?.challengesCompleted || [],
        spoofRiskScore: livenessRes.spoofRiskScore,
        qualityScore: qualityRes.qualityScore,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        gpsAccuracyM: gps?.accuracyMeters ?? null,
        gpsDistanceM: gpsRes.distanceMeters,
        gpsPassed: gpsRes.passed,
        voiceLanguage: voiceLanguage || 'en',
        durationMs: Number(durationMs || 0),
        status: verified ? 'passed' : 'failed',
        errorCode: verified ? '' : 'FACE_MISMATCH',
        details: {
          gpsStatus: gpsRes.gpsStatus,
          threshold: effectiveThreshold,
          checks: livenessRes.checks,
          matchingMode: matchEval.mode,
          subspaces: matchEval.subspaces,
        },
      })
      .returning();

    res.status(verified ? 200 : 401).json({
      success: verified,
      verified,
      sessionId: session.id,
      timestamp: session.createdAt,
      externalUserId: cleanExtId,
      similarityScore,
      threshold: effectiveThreshold,
      matchingMode: matchEval.mode,
      subspaces: matchEval.subspaces,
      livenessPassed: true,
      spoofRiskScore: livenessRes.spoofRiskScore,
      gpsPassed: gpsRes.passed,
      gpsStatus: gpsRes.gpsStatus,
      gpsDistanceMeters: gpsRes.distanceMeters,
      errorCode: verified ? '' : 'FACE_MISMATCH',
      message: verified
        ? 'Face Verification Successful. Identity confirmed.'
        : matchEval.rejectionReason || `Face not matched (similarity ${(similarityScore * 100).toFixed(1)}% < threshold ${(effectiveThreshold * 100).toFixed(0)}%).`,
    });
  } catch (err) {
    console.error('Testing lab verify error:', err);
    res.status(500).json({ success: false, verified: false, errorCode: 'INTERNAL_ERROR', message: 'Verification failed.' });
  }
});

// Isolated Testing Lab 1:N Duplicate Face Detection (scans test_face_templates for this company only)
testingLabRouter.post('/duplicate-check', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const { externalUserId, embedding, threshold } = req.body as {
      externalUserId?: string;
      embedding?: number[];
      threshold?: number;
    };

    let probeVec: number[];
    try {
      probeVec = normalizeEmbedding(embedding);
    } catch (err: unknown) {
      return res.status(400).json({
        success: false,
        errorCode: err instanceof Error ? err.message : 'INVALID_EMBEDDING',
        message: 'Valid normalized facial embedding vector is required.',
      });
    }

    const effectiveThreshold =
      typeof threshold === 'number' && threshold >= 0.5 && threshold <= 0.99 ? threshold : 0.88;

    const [tplRows, userRows] = await Promise.all([
      db.select().from(testFaceTemplates).where(eq(testFaceTemplates.companyId, companyId)),
      db.select().from(testUsers).where(eq(testUsers.companyId, companyId)),
    ]);

    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const candidates: DuplicateCandidateRecord[] = [];
    for (const row of tplRows) {
      const u = userMap.get(row.testUserId);
      if (!u) continue;
      if (externalUserId && u.externalUserId.toLowerCase() === externalUserId.trim().toLowerCase()) {
        continue;
      }
      try {
        const vec = JSON.parse(decryptSensitive(row.encryptedEmbedding, row.iv, row.authTag)) as number[];
        if (Array.isArray(vec) && vec.length >= 32) {
          candidates.push({
            templateId: row.id,
            companyId,
            appId: 0,
            externalUserId: u.externalUserId,
            embedding: vec,
          });
        }
      } catch {
        // skip
      }
    }

    const best = findDuplicateFaceCandidates(probeVec, candidates, effectiveThreshold);
    if (!best) {
      return res.json({
        success: true,
        isDuplicate: false,
        scannedTemplates: candidates.length,
        thresholdUsed: effectiveThreshold,
      });
    }

    return res.status(200).json({
      success: true,
      isDuplicate: true,
      existingExternalUserId: best.externalUserId,
      similarityScore: best.similarityScore,
      thresholdUsed: effectiveThreshold,
      voicePrompts: {
        en: `Warning. This face is already registered with User ID ${best.externalUserId}. Duplicate account creation is not allowed.`,
        hi: `Chetavani. Yeh chehra pehle se User ID ${best.externalUserId} ke saath registered hai. Kripya duplicate account na banayein.`,
        hinglish: `Yeh face pehle se User ID ${best.externalUserId} ke saath registered hai. Kripya duplicate account na banayein.`,
      },
    });
  } catch (err) {
    console.error('Testing lab duplicate check error:', err);
    res.status(500).json({ success: false, error: 'Failed to run duplicate check' });
  }
});

// Sessions & Performance Telemetry (isolated to test_sessions & test_performance_records)
testingLabRouter.get('/sessions', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const rows = await db
    .select()
    .from(testSessions)
    .where(eq(testSessions.companyId, companyId))
    .orderBy(desc(testSessions.createdAt))
    .limit(150);
  res.json({ sessions: rows });
});

testingLabRouter.post('/sessions', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const b = req.body as Record<string, unknown>;
    const [created] = await db
      .insert(testSessions)
      .values({
        companyId,
        testUserId: typeof b.testUserId === 'number' ? b.testUserId : null,
        externalUserId: typeof b.externalUserId === 'string' ? b.externalUserId : 'local_user',
        mode: b.mode === 'local' ? 'local' : 'backend',
        sessionType: typeof b.sessionType === 'string' ? b.sessionType : 'verify',
        similarityScore: typeof b.similarityScore === 'number' ? b.similarityScore : null,
        livenessPassed: Boolean(b.livenessPassed),
        challengesCompleted: Array.isArray(b.challengesCompleted) ? b.challengesCompleted.map(String) : [],
        spoofRiskScore: typeof b.spoofRiskScore === 'number' ? b.spoofRiskScore : 0,
        qualityScore: typeof b.qualityScore === 'number' ? b.qualityScore : 0,
        gpsLat: typeof b.gpsLat === 'number' ? b.gpsLat : null,
        gpsLng: typeof b.gpsLng === 'number' ? b.gpsLng : null,
        gpsAccuracyM: typeof b.gpsAccuracyM === 'number' ? b.gpsAccuracyM : null,
        gpsDistanceM: typeof b.gpsDistanceM === 'number' ? b.gpsDistanceM : null,
        gpsPassed: b.gpsPassed !== undefined ? Boolean(b.gpsPassed) : true,
        voiceLanguage: typeof b.voiceLanguage === 'string' ? b.voiceLanguage : 'en',
        durationMs: typeof b.durationMs === 'number' ? Math.round(b.durationMs) : 0,
        status: b.status === 'passed' || b.status === 'blocked' ? b.status : 'failed',
        errorCode: typeof b.errorCode === 'string' ? b.errorCode : '',
        details: typeof b.details === 'object' && b.details !== null ? (b.details as Record<string, unknown>) : {},
      })
      .returning();
    res.status(201).json({ session: created });
  } catch (err) {
    console.error('Create test session error:', err);
    res.status(500).json({ error: 'Failed to record test session' });
  }
});

testingLabRouter.delete('/sessions/:id', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const id = Number(req.params.id);
  const deleted = await db
    .delete(testSessions)
    .where(and(eq(testSessions.id, id), eq(testSessions.companyId, companyId)))
    .returning();
  res.json({ deleted: deleted.length > 0 });
});

testingLabRouter.get('/performance', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const rows = await db
    .select()
    .from(testPerformanceRecords)
    .where(eq(testPerformanceRecords.companyId, companyId))
    .orderBy(desc(testPerformanceRecords.createdAt))
    .limit(100);
  res.json({ records: rows });
});

testingLabRouter.post('/performance', async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const b = req.body as Record<string, unknown>;
    const [created] = await db
      .insert(testPerformanceRecords)
      .values({
        companyId,
        mode: b.mode === 'local' ? 'local' : 'backend',
        detectionMs: Number(b.detectionMs || 0),
        embeddingMs: Number(b.embeddingMs || 0),
        matchingMs: Number(b.matchingMs || 0),
        totalDurationMs: Number(b.totalDurationMs || 0),
        fps: Number(b.fps || 0),
        cameraResolution: typeof b.cameraResolution === 'string' ? b.cameraResolution : '640x480',
        platform: typeof b.platform === 'string' ? b.platform : 'web',
      })
      .returning();
    res.status(201).json({ record: created });
  } catch (err) {
    console.error('Record performance error:', err);
    res.status(500).json({ error: 'Failed to record performance benchmark' });
  }
});

testingLabRouter.delete('/performance/:id', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const id = Number(req.params.id);
  const deleted = await db
    .delete(testPerformanceRecords)
    .where(and(eq(testPerformanceRecords.id, id), eq(testPerformanceRecords.companyId, companyId)))
    .returning();
  res.json({ deleted: deleted.length > 0 });
});

// Strict Isolated Bulk Deletes & Lab Reset (NEVER deletes production tables)
testingLabRouter.post('/delete/selected-users', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const { ids } = req.body as { ids?: number[] };
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Select at least one test user ID.' });
  }
  const cleanIds = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const deleted = await db
    .delete(testUsers)
    .where(and(eq(testUsers.companyId, companyId), inArray(testUsers.id, cleanIds)))
    .returning();
  res.json({ deletedCount: deleted.length });
});

testingLabRouter.delete('/delete/all-users', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const deleted = await db
    .delete(testUsers)
    .where(eq(testUsers.companyId, companyId))
    .returning();
  res.json({ deletedCount: deleted.length });
});

testingLabRouter.delete('/delete/all-templates', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const deleted = await db
    .delete(testFaceTemplates)
    .where(eq(testFaceTemplates.companyId, companyId))
    .returning();
  res.json({ deletedCount: deleted.length });
});

testingLabRouter.delete('/delete/all-sessions', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const [delSessions, delPerf] = await Promise.all([
    db.delete(testSessions).where(eq(testSessions.companyId, companyId)).returning(),
    db.delete(testPerformanceRecords).where(eq(testPerformanceRecords.companyId, companyId)).returning(),
  ]);
  res.json({ deletedSessions: delSessions.length, deletedPerformance: delPerf.length });
});

testingLabRouter.post('/delete/reset-lab', async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const { confirmation } = req.body as { confirmation?: string };
  if (confirmation !== 'RESET TEST LAB') {
    return res.status(400).json({ error: 'Confirmation phrase must match "RESET TEST LAB" exactly.' });
  }

  const summary = await db.transaction(async (tx) => {
    const t = await tx.delete(testFaceTemplates).where(eq(testFaceTemplates.companyId, companyId)).returning();
    const s = await tx.delete(testSessions).where(eq(testSessions.companyId, companyId)).returning();
    const p = await tx.delete(testPerformanceRecords).where(eq(testPerformanceRecords.companyId, companyId)).returning();
    const u = await tx.delete(testUsers).where(eq(testUsers.companyId, companyId)).returning();
    return {
      templatesDeleted: t.length,
      sessionsDeleted: s.length,
      performanceDeleted: p.length,
      usersDeleted: u.length,
    };
  });

  await writeAuditLog({
    companyId,
    actorUid: req.dbUser!.uid,
    actorEmail: req.dbUser!.email,
    actorRole: req.dbUser!.role,
    action: 'TESTING_LAB_RESET',
    resourceType: 'testing_lab',
    resourceId: String(companyId),
    metadata: summary,
    ipAddress: req.ip || '',
  });

  res.json({ reset: true, summary });
});
