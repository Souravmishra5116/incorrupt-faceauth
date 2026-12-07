import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  demoChallengeSessions,
  demoVerificationRecords,
  demoVerificationAttempts,
} from '../../db/schema.ts';
import {
  decryptSensitiveWithKeyStatus,
  encryptSensitive,
  signDemoChallengeToken,
  verifyDemoChallengeToken,
} from '../services/crypto.ts';
import {
  assessFaceQuality,
  evaluateBiometricMatch,
  evaluateLayeredLiveness,
  normalizeEmbedding,
  type FaceQualityInput,
  type FacePositionState,
  type LivenessSignalsInput,
} from '../services/faceEngine.ts';

// High-precision duplicate threshold; benchmarked via scripts/benchmark-face-engine.ts
const DEMO_DUPLICATE_THRESHOLD = 0.90;
const DEMO_ADVISORY_LOCK_KEY = 9842101;
const DEMO_CONSENT_VERSION = 'demo-v1.0';
const CHALLENGE_TTL_MS = 180_000; // 3 minutes
const MIN_CHALLENGE_COMPLETION_MS = 1_200; // minimum human interaction time

const ALLOWED_CHALLENGES = new Set([
  'look_straight',
  'turn_left',
  'turn_right',
  'look_up',
  'look_down',
  'blink',
  'smile',
  'return_center',
]);

const ALLOWED_FACE_POSITIONS = new Set<FacePositionState>([
  'centered',
  'too_far',
  'too_close',
  'too_high',
  'too_low',
  'too_left',
  'too_right',
  'no_face',
]);

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;

function makeCode(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function buildServerChallengeSequence(): string[] {
  const middle = ['turn_left', 'turn_right', 'blink'];
  for (let i = middle.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [middle[i], middle[j]] = [middle[j], middle[i]];
  }
  return ['look_straight', ...middle, 'return_center'];
}

export function createSlidingWindowRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  errorCode: string;
}) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const ipKey = (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 128);

    const existing = buckets.get(ipKey) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        verified: false,
        status: 'rate_limited',
        errorCode: options.errorCode,
        retryAfterSeconds: retryAfterSec,
        message: 'Too many demo verification requests. Please wait before retrying.',
      });
    }

    recent.push(now);
    buckets.set(ipKey, recent);

    // Bounded eviction to prevent unbounded memory growth under IP spray
    if (buckets.size > 2000) {
      for (const [k, list] of buckets.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          buckets.delete(k);
        }
        if (buckets.size <= 1500) break;
      }
    }

    next();
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function parseStrictEmbedding512(raw: unknown): { ok: true; vec: number[] } | { ok: false; code: string; message: string } {
  if (!Array.isArray(raw) || raw.length !== 512) {
    return {
      ok: false,
      code: 'INVALID_EMBEDDING_DIMENSION',
      message: 'Public demo verification requires a valid 512-dimensional facial biometric vector.',
    };
  }

  for (const val of raw) {
    if (typeof val !== 'number' || !Number.isFinite(val) || Math.abs(val) > 100) {
      return {
        ok: false,
        code: 'INVALID_EMBEDDING_VALUE',
        message: 'Biometric feature vector contains non-finite or out-of-range values.',
      };
    }
  }

  // Reject degenerate low-variance/constant arrays crafted to bypass normalization
  const mean = raw.reduce((s, v) => s + v, 0) / 512;
  const variance = raw.reduce((s, v) => s + (v - mean) * (v - mean), 0) / 512;
  if (variance < 1e-7) {
    return {
      ok: false,
      code: 'DEGENERATE_EMBEDDING_VECTOR',
      message: 'Biometric feature vector lacks valid facial feature variance.',
    };
  }

  try {
    const normalized = normalizeEmbedding(raw);
    const hasNeural = normalized.slice(0, 128).some((v) => Math.abs(v) > 1e-6);
    if (!hasNeural) {
      return {
        ok: false,
        code: 'NEURAL_DESCRIPTOR_REQUIRED',
        message:
          'ResNet-34 neural identity descriptor is required for public demo duplicate protection. Fallback geometry/HOG/LBP descriptors alone cannot guarantee uniqueness.',
      };
    }
    return { ok: true, vec: normalized };
  } catch (err: unknown) {
    return {
      ok: false,
      code: err instanceof Error ? err.message : 'INVALID_EMBEDDING_VECTOR',
      message: 'Biometric feature vector failed normalization.',
    };
  }
}

function parseStrictQualityInput(raw: unknown): FaceQualityInput | null {
  if (!isPlainObject(raw)) return null;
  if (
    !Number.isInteger(raw.faceCount) ||
    !isFiniteInRange(raw.faceCount, 0, 10) ||
    !isFiniteInRange(raw.luminance, 0, 1) ||
    !isFiniteInRange(raw.sharpness, 0, 1) ||
    !isFiniteInRange(raw.faceAreaRatio, 0, 1)
  ) {
    return null;
  }
  if (raw.brightness !== undefined && !isFiniteInRange(raw.brightness, 0, 1)) return null;
  if (raw.blurScore !== undefined && !isFiniteInRange(raw.blurScore, 0, 1)) return null;
  if (raw.eyeOcclusionScore !== undefined && !isFiniteInRange(raw.eyeOcclusionScore, 0, 1)) return null;
  if (raw.mouthOcclusionScore !== undefined && !isFiniteInRange(raw.mouthOcclusionScore, 0, 1)) return null;
  if (raw.occluded !== undefined && typeof raw.occluded !== 'boolean') return null;
  if (
    raw.facePosition !== undefined &&
    (typeof raw.facePosition !== 'string' || !ALLOWED_FACE_POSITIONS.has(raw.facePosition as FacePositionState))
  ) {
    return null;
  }

  return {
    faceCount: raw.faceCount as number,
    luminance: raw.luminance as number,
    brightness: raw.brightness as number | undefined,
    sharpness: raw.sharpness as number,
    blurScore: raw.blurScore as number | undefined,
    faceAreaRatio: raw.faceAreaRatio as number,
    facePosition: raw.facePosition as FacePositionState | undefined,
    occluded: raw.occluded as boolean | undefined,
    eyeOcclusionScore: raw.eyeOcclusionScore as number | undefined,
    mouthOcclusionScore: raw.mouthOcclusionScore as number | undefined,
  };
}

function parseStrictLivenessInput(
  raw: unknown,
  serverRequiredChallenges: string[]
): LivenessSignalsInput | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.blinkDetected !== 'boolean' ||
    !isFiniteInRange(raw.eyeOpenLeft, 0, 1) ||
    !isFiniteInRange(raw.eyeOpenRight, 0, 1) ||
    !isFiniteInRange(raw.smileScore, 0, 1) ||
    !isFiniteInRange(raw.headYawDeg, -90, 90) ||
    !isFiniteInRange(raw.headPitchDeg, -90, 90) ||
    !Number.isInteger(raw.frameCount) ||
    !isFiniteInRange(raw.frameCount, 0, 10000) ||
    !isFiniteInRange(raw.landmarkVariance, 0, 1) ||
    !isFiniteInRange(raw.textureVariance, 0, 1) ||
    !isFiniteInRange(raw.moireFlickerScore, 0, 1) ||
    !isFiniteInRange(raw.motionCorrelation, 0, 1) ||
    !Array.isArray(raw.challengesCompleted) ||
    raw.challengesCompleted.length > 16
  ) {
    return null;
  }
  if (raw.headRollDeg !== undefined && !isFiniteInRange(raw.headRollDeg, -90, 90)) return null;
  if (raw.boundaryContrast !== undefined && !isFiniteInRange(raw.boundaryContrast, 0, 1)) return null;

  const challengesCompleted: string[] = [];
  for (const ch of raw.challengesCompleted) {
    if (typeof ch !== 'string' || !ALLOWED_CHALLENGES.has(ch)) {
      return null;
    }
    challengesCompleted.push(ch);
  }

  return {
    blinkDetected: raw.blinkDetected as boolean,
    eyeOpenLeft: raw.eyeOpenLeft as number,
    eyeOpenRight: raw.eyeOpenRight as number,
    smileScore: raw.smileScore as number,
    headYawDeg: raw.headYawDeg as number,
    headPitchDeg: raw.headPitchDeg as number,
    headRollDeg: raw.headRollDeg as number | undefined,
    challengesCompleted,
    requiredChallenges: serverRequiredChallenges, // ALWAYS server-enforced, never trusted from client
    frameCount: raw.frameCount as number,
    landmarkVariance: raw.landmarkVariance as number,
    textureVariance: raw.textureVariance as number,
    moireFlickerScore: raw.moireFlickerScore as number,
    boundaryContrast: raw.boundaryContrast as number | undefined,
    motionCorrelation: raw.motionCorrelation as number,
  };
}

export function createDemoVerificationRouter(rateConfig?: {
  challengeMaxPerWindow?: number;
  verifyMaxPerWindow?: number;
  windowMs?: number;
  minCompletionMs?: number;
}) {
  const router = Router();
  const windowMs = rateConfig?.windowMs ?? 10 * 60 * 1000;
  const challengeLimiter = createSlidingWindowRateLimiter({
    maxRequests: rateConfig?.challengeMaxPerWindow ?? 30,
    windowMs,
    errorCode: 'DEMO_CHALLENGE_RATE_LIMITED',
  });
  const verifyLimiter = createSlidingWindowRateLimiter({
    maxRequests: rateConfig?.verifyMaxPerWindow ?? 25,
    windowMs,
    errorCode: 'DEMO_VERIFY_RATE_LIMITED',
  });
  const minCompletionMs = rateConfig?.minCompletionMs ?? MIN_CHALLENGE_COMPLETION_MS;

  router.get('/info', async (_req, res) => {
    try {
      res.json({
        consentVersion: DEMO_CONSENT_VERSION,
        duplicateThreshold: DEMO_DUPLICATE_THRESHOLD,
        challengeTtlSeconds: CHALLENGE_TTL_MS / 1000,
        neuralModelRequired: true,
        trustModel: {
          mode: 'client_extracted_server_matched',
          serverVerified: [
            'single_use_challenge_nonce',
            'session_binding_and_ttl',
            'minimum_interaction_timing',
            'strict_schema_and_512d_neural_checks',
            'aes256_gcm_template_storage',
            'advisory_locked_1_to_N_duplicate_prevention',
          ],
          architecturalLimitation:
            'Feature embeddings, quality scores, and liveness telemetry are computed client-side in the browser without uploading raw camera frames. Server checks cannot independently prove raw-frame liveness against a modified HTTP client.',
        },
        isolationPolicy:
          'Public live demo biometric templates are stored strictly in an isolated demo registry, AES-256-GCM encrypted at rest, and never mixed with client production or Testing Lab workspaces.',
        retentionNotice:
          'Each human face may verify only once in the public demo unless an authorized INCORRUPT PRIVATE LIMITED Super Admin explicitly deletes the verification record. Raw camera images are never stored.',
      });
    } catch (err) {
      console.error('Demo verification info error:', err);
      res.status(500).json({ error: 'Failed to load demo verification policy' });
    }
  });

  router.post('/challenge', challengeLimiter, async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        return res.status(400).json({
          errorCode: 'INVALID_REQUEST_BODY',
          message: 'JSON request body is required.',
        });
      }

      if (req.body.consentAccepted !== true) {
        return res.status(400).json({
          errorCode: 'DEMO_CONSENT_REQUIRED',
          message: 'Explicit consent must be accepted before requesting a live verification challenge.',
        });
      }

      const rawSid = typeof req.body.clientSessionId === 'string' ? req.body.clientSessionId.trim() : '';
      const clientSessionId = SESSION_ID_REGEX.test(rawSid)
        ? rawSid
        : `demo-${crypto.randomBytes(12).toString('hex')}`;

      const challengeId = makeCode('DEMO-CH');
      const nonce = crypto.randomBytes(24).toString('hex');
      const requiredChallenges = buildServerChallengeSequence();
      const issuedAt = Date.now();
      const expiresAt = new Date(issuedAt + CHALLENGE_TTL_MS);
      const ipAddress = (req.ip || '').slice(0, 128);
      const userAgent = (req.headers['user-agent'] || '').toString().slice(0, 300);

      await db.insert(demoChallengeSessions).values({
        challengeId,
        clientSessionId,
        nonceHash: sha256Hex(nonce),
        requiredChallenges,
        ipHash: sha256Hex(ipAddress),
        userAgentHash: sha256Hex(userAgent),
        status: 'issued',
        issuedAt: new Date(issuedAt),
        expiresAt,
      });

      const challengeToken = signDemoChallengeToken({
        cid: challengeId,
        sid: clientSessionId,
        nonce,
        ch: requiredChallenges,
        iat: issuedAt,
        exp: expiresAt.getTime(),
      });

      return res.status(201).json({
        challengeId,
        clientSessionId,
        challengeToken,
        requiredChallenges,
        expiresAt: expiresAt.toISOString(),
        minCompletionMs,
      });
    } catch (err) {
      console.error('Demo challenge issuance error:', err);
      return res.status(500).json({
        errorCode: 'CHALLENGE_ISSUE_FAILED',
        message: 'Failed to issue verification challenge session.',
      });
    }
  });

  router.post('/verify', verifyLimiter, async (req, res) => {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({
        verified: false,
        status: 'invalid_payload',
        errorCode: 'INVALID_REQUEST_BODY',
        message: 'Valid JSON object payload is required.',
      });
    }

    const body = req.body;
    const voiceLanguage =
      body.voiceLanguage === 'hi' || body.voiceLanguage === 'hinglish' ? body.voiceLanguage : 'en';
    const ipAddress = (req.ip || '').slice(0, 128);
    const userAgent = (req.headers['user-agent'] || '').toString().slice(0, 300);

    try {
      // 1. Explicit biometric consent gate
      if (body.consentAccepted !== true) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'rejected_consent',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'DEMO_CONSENT_REQUIRED',
          reason: 'Explicit biometric verification consent is required before verification.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });

        return res.status(400).json({
          verified: false,
          status: 'consent_required',
          errorCode: 'DEMO_CONSENT_REQUIRED',
          message: 'Explicit consent for live demo biometric verification is required.',
        });
      }

      // 2. Server-verifiable challenge token & session validation (signature, session binding, minimum duration)
      const rawToken = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
      const rawSessionId = typeof body.clientSessionId === 'string' ? body.clientSessionId.trim() : '';

      if (!rawToken || !SESSION_ID_REGEX.test(rawSessionId)) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'DEMO_CHALLENGE_REQUIRED',
          reason: 'Missing or malformed server challenge token or session identifier.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(403).json({
          verified: false,
          status: 'challenge_required',
          errorCode: 'DEMO_CHALLENGE_REQUIRED',
          message: 'A valid server-issued demo challenge session is required.',
        });
      }

      const verifiedToken = verifyDemoChallengeToken(rawToken);
      if (!verifiedToken || verifiedToken.sid !== rawSessionId) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'DEMO_CHALLENGE_INVALID_OR_EXPIRED',
          reason: 'Challenge token signature invalid, expired, or bound to a different session.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(403).json({
          verified: false,
          status: 'challenge_invalid',
          errorCode: 'DEMO_CHALLENGE_INVALID_OR_EXPIRED',
          message: 'Verification challenge session expired or invalid. Please start a fresh session.',
        });
      }

      if (Date.now() - verifiedToken.iat < minCompletionMs) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'CHALLENGE_COMPLETED_TOO_FAST',
          reason: 'Verification submitted faster than realistic physical liveness challenge duration.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(400).json({
          verified: false,
          status: 'challenge_too_fast',
          errorCode: 'CHALLENGE_COMPLETED_TOO_FAST',
          message: 'Liveness challenge completed too quickly. Please perform each step naturally.',
        });
      }

      // 3. Atomic single-use DB consumption (prevents replay attacks across concurrent or repeated requests)
      const consumedRows = await db
        .update(demoChallengeSessions)
        .set({
          status: 'consumed',
          consumedAt: new Date(),
        })
        .where(
          and(
            eq(demoChallengeSessions.challengeId, verifiedToken.cid),
            eq(demoChallengeSessions.clientSessionId, verifiedToken.sid),
            eq(demoChallengeSessions.nonceHash, sha256Hex(verifiedToken.nonce)),
            eq(demoChallengeSessions.status, 'issued'),
            gt(demoChallengeSessions.expiresAt, new Date())
          )
        )
        .returning();

      if (consumedRows.length === 0) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'DEMO_CHALLENGE_REPLAYED',
          reason: 'Challenge session was already consumed, replayed, or expired.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(409).json({
          verified: false,
          status: 'challenge_replayed',
          errorCode: 'DEMO_CHALLENGE_REPLAYED',
          message: 'This verification session has already been used or expired. Please start a new scan.',
        });
      }

      const consumedChallenge = consumedRows[0];
      const serverRequiredChallenges = Array.isArray(consumedChallenge.requiredChallenges)
        ? consumedChallenge.requiredChallenges
        : verifiedToken.ch;

      // 4. Strict schema validation of quality, liveness, and 512-dim neural+hybrid embedding
      const parsedQuality = parseStrictQualityInput(body.quality);
      if (!parsedQuality) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'rejected_quality',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'INVALID_QUALITY_PAYLOAD',
          reason: 'Quality telemetry failed strict field/range validation.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(400).json({
          verified: false,
          status: 'invalid_quality',
          errorCode: 'INVALID_QUALITY_PAYLOAD',
          message: 'Valid facial capture quality metrics are required.',
        });
      }

      const parsedLiveness = parseStrictLivenessInput(body.liveness, serverRequiredChallenges);
      if (!parsedLiveness) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'rejected_liveness',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'INVALID_LIVENESS_PAYLOAD',
          reason: 'Liveness telemetry failed strict field/range validation.',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
        return res.status(400).json({
          verified: false,
          status: 'invalid_liveness',
          errorCode: 'INVALID_LIVENESS_PAYLOAD',
          message: 'Valid layered liveness challenge telemetry is required.',
        });
      }

      const parsedVec = parseStrictEmbedding512(body.embedding);
      if (!parsedVec.ok) {
        const statusCode = parsedVec.code === 'NEURAL_DESCRIPTOR_REQUIRED' ? 422 : 400;
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: parsedVec.code,
          reason: parsedVec.message,
          voiceLanguage,
          challengesCompleted: parsedLiveness.challengesCompleted,
          ipAddress,
          userAgent,
        });
        return res.status(statusCode).json({
          verified: false,
          status: 'invalid_embedding',
          errorCode: parsedVec.code,
          message: parsedVec.message,
        });
      }
      const probeVec = parsedVec.vec;

      // 5. Face Quality gate
      const qualityRes = assessFaceQuality(parsedQuality);
      if (!qualityRes.passed) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'rejected_quality',
          qualityScore: qualityRes.qualityScore,
          livenessScore: 0,
          errorCode: qualityRes.errorCode || 'QUALITY_FAILED',
          reason: qualityRes.reasons.join(' '),
          voiceLanguage,
          challengesCompleted: parsedLiveness.challengesCompleted,
          ipAddress,
          userAgent,
        });

        return res.status(400).json({
          verified: false,
          status: 'quality_failed',
          errorCode: qualityRes.errorCode || 'QUALITY_FAILED',
          message: qualityRes.reasons.join(' ') || 'Face quality check did not pass.',
          quality: qualityRes,
        });
      }

      // 6. Layered Liveness evaluation against server-enforced challenge sequence
      const livenessRes = evaluateLayeredLiveness('layered', parsedLiveness);
      const livenessConfidence = Number(Math.max(0, 1 - livenessRes.spoofRiskScore).toFixed(4));

      if (!livenessRes.passed) {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'rejected_liveness',
          qualityScore: qualityRes.qualityScore,
          livenessScore: livenessConfidence,
          errorCode: livenessRes.errorCode || 'LIVENESS_FAILED',
          reason: livenessRes.reasons.join(' '),
          voiceLanguage,
          challengesCompleted: parsedLiveness.challengesCompleted,
          ipAddress,
          userAgent,
        });

        return res.status(400).json({
          verified: false,
          status: 'liveness_failed',
          errorCode: livenessRes.errorCode || 'LIVENESS_FAILED',
          message: livenessRes.reasons.join(' ') || 'Liveness verification failed.',
          quality: qualityRes,
          liveness: livenessRes,
        });
      }

      // 7. Atomic 1:N Biometric Uniqueness Check + Enrollment under PostgreSQL Advisory Transaction Lock
      let unreadableTemplateCount = 0;
      const txResult = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${DEMO_ADVISORY_LOCK_KEY})`);

        const activeRecords = await tx
          .select()
          .from(demoVerificationRecords)
          .where(eq(demoVerificationRecords.status, 'active'));

        let bestMatch: {
          record: typeof demoVerificationRecords.$inferSelect;
          similarityScore: number;
        } | null = null;

        for (const rec of activeRecords) {
          if (!rec.encryptedEmbedding || !rec.iv || !rec.authTag) continue;
          try {
            const dec = decryptSensitiveWithKeyStatus(rec.encryptedEmbedding, rec.iv, rec.authTag);
            const candidateVec = JSON.parse(dec.plaintext) as number[];
            const match = evaluateBiometricMatch(probeVec, candidateVec, DEMO_DUPLICATE_THRESHOLD, {
              requireNeuralDescriptor: true,
              disallowNeuralFallback: true,
            });
            if (match.verified && (!bestMatch || match.similarityScore > bestMatch.similarityScore)) {
              bestMatch = {
                record: rec,
                similarityScore: match.similarityScore,
              };
            }
          } catch {
            unreadableTemplateCount += 1;
          }
        }

        if (unreadableTemplateCount > 0) {
          console.warn(
            `[DemoSecurity] ${unreadableTemplateCount} active demo record(s) could not be decrypted with current/previous BIOMETRIC_MASTER_KEY ring.`
          );
        }

        if (bestMatch) {
          const now = new Date();
          await tx
            .update(demoVerificationRecords)
            .set({
              blockedAttemptCount: sql`${demoVerificationRecords.blockedAttemptCount} + 1`,
              lastBlockedAt: now,
              updatedAt: now,
            })
            .where(eq(demoVerificationRecords.id, bestMatch.record.id));

          await tx.insert(demoVerificationAttempts).values({
            attemptCode: makeCode('DEMO-ATT'),
            recordId: bestMatch.record.id,
            matchedRecordId: bestMatch.record.id,
            outcome: 'blocked_already_verified',
            similarityScore: bestMatch.similarityScore,
            qualityScore: qualityRes.qualityScore,
            livenessScore: livenessConfidence,
            errorCode: 'ALREADY_VERIFIED_DEMO',
            reason: 'Biometric face matched an existing active demo verification record.',
            voiceLanguage,
            challengesCompleted: parsedLiveness.challengesCompleted,
            ipAddress,
            userAgent,
          });

          return {
            duplicate: true as const,
            verifiedAt: bestMatch.record.verifiedAt,
          };
        }

        const encrypted = encryptSensitive(JSON.stringify(probeVec));
        const recordCode = makeCode('DEMO-VER');
        const now = new Date();
        const [inserted] = await tx
          .insert(demoVerificationRecords)
          .values({
            recordCode,
            encryptedEmbedding: encrypted.ciphertext,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            embeddingDim: probeVec.length,
            hasNeuralDescriptor: true,
            status: 'active',
            qualityScore: qualityRes.qualityScore,
            livenessScore: livenessConfidence,
            livenessPassed: true,
            challengesCompleted: parsedLiveness.challengesCompleted,
            voiceLanguage,
            consentAccepted: true,
            consentVersion:
              typeof body.consentVersion === 'string' && body.consentVersion.trim()
                ? body.consentVersion.trim().slice(0, 32)
                : DEMO_CONSENT_VERSION,
            blockedAttemptCount: 0,
            clientSessionId: rawSessionId,
            ipAddress,
            userAgent,
            verifiedAt: now,
          })
          .returning();

        await tx.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          recordId: inserted.id,
          matchedRecordId: null,
          outcome: 'verified_enrolled',
          similarityScore: null,
          qualityScore: qualityRes.qualityScore,
          livenessScore: livenessConfidence,
          errorCode: '',
          reason: 'First-time public live demo face verification completed successfully.',
          voiceLanguage,
          challengesCompleted: parsedLiveness.challengesCompleted,
          ipAddress,
          userAgent,
        });

        return {
          duplicate: false as const,
          verificationRef: inserted.recordCode,
          verifiedAt: inserted.verifiedAt,
        };
      });

      if (txResult.duplicate) {
        // Strictly omit matched record code, similarity score, or any other visitor metadata
        return res.status(409).json({
          verified: false,
          status: 'already_verified',
          errorCode: 'ALREADY_VERIFIED_DEMO',
          verifiedAt: txResult.verifiedAt,
          message: 'Your face is already verified. You cannot verify again.',
        });
      }

      return res.status(201).json({
        verified: true,
        status: 'verified',
        verificationRef: txResult.verificationRef,
        verifiedAt: txResult.verifiedAt,
        qualityScore: qualityRes.qualityScore,
        livenessScore: livenessConfidence,
        hasNeuralDescriptor: true,
        trustModel: {
          livenessSignalSource: 'client_extracted_browser_sdk',
          challengeSessionVerified: true,
          limitation:
            'Liveness and capture quality telemetry were evaluated on client-extracted SDK metrics without uploading raw video frames.',
        },
        message: 'Face verification successful.',
      });
    } catch (err) {
      console.error('Public demo verification error:', err);
      try {
        await db.insert(demoVerificationAttempts).values({
          attemptCode: makeCode('DEMO-ATT'),
          outcome: 'error',
          qualityScore: 0,
          livenessScore: 0,
          errorCode: 'DEMO_INTERNAL_ERROR',
          reason: err instanceof Error ? err.message.slice(0, 240) : 'Unexpected server error',
          voiceLanguage,
          challengesCompleted: [],
          ipAddress,
          userAgent,
        });
      } catch {
        // ignore fallback logging failure
      }
      return res.status(500).json({
        verified: false,
        status: 'error',
        errorCode: 'DEMO_INTERNAL_ERROR',
        message: 'Failed to process live demo face verification.',
      });
    }
  });

  return router;
}

export const demoVerificationRouter = createDemoVerificationRouter();
