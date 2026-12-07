import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  users,
  auditLogs,
  securityEvents,
  demoChallengeSessions,
  demoVerificationRecords,
  demoVerificationAttempts,
  demoDeletionLogs,
  faceTemplates,
} from '../src/db/schema.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import {
  createDemoVerificationRouter,
  demoVerificationRouter,
} from '../src/server/routes/demoVerification.ts';
import { adminRouter } from '../src/server/routes/admin.ts';
import {
  decryptSensitiveWithKeyStatus,
  encryptSensitive,
  validateBiometricSecurityConfig,
} from '../src/server/services/crypto.ts';
import { evaluateBiometricMatch } from '../src/server/services/faceEngine.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function makeNormalized512(seed: number, noiseAmp = 0): number[] {
  const vec = new Array<number>(512).fill(0);
  // Populate all 4 subspaces ([0..127] neural, [128..255] geom, [256..383] hog, [384..511] lbp)
  for (let i = 0; i < 512; i++) {
    const base = Math.sin((i + 1) * (seed * 1.37 + 0.5)) * Math.cos((i + 3) * (seed * 0.73 + 0.2));
    const jitter = noiseAmp > 0 ? Math.sin(i * 19.3 + seed) * noiseAmp : 0;
    vec[i] = base + jitter;
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

function makeFallbackOnly512(seed: number): number[] {
  const vec = new Array<number>(512).fill(0);
  // Leave [0..127] neural subspace strictly zeroed (non-neural fallback vector)
  for (let i = 128; i < 512; i++) {
    vec[i] = Math.sin((i + 1) * (seed * 1.37 + 0.5)) * Math.cos((i + 3) * (seed * 0.73 + 0.2));
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

const VALID_QUALITY = {
  faceCount: 1,
  luminance: 0.62,
  brightness: 0.62,
  sharpness: 0.78,
  blurScore: 0.22,
  faceAreaRatio: 0.28,
  facePosition: 'centered' as const,
  occluded: false,
  eyeOcclusionScore: 0.05,
  mouthOcclusionScore: 0.04,
};

const VALID_LIVENESS = {
  blinkDetected: true,
  eyeOpenLeft: 0.85,
  eyeOpenRight: 0.84,
  smileScore: 0.25,
  headYawDeg: 1.2,
  headPitchDeg: 0.4,
  headRollDeg: 0.2,
  challengesCompleted: ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
  frameCount: 18,
  landmarkVariance: 0.0042,
  textureVariance: 0.52,
  moireFlickerScore: 0.12,
  boundaryContrast: 0.41,
  motionCorrelation: 0.86,
};

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function issueChallenge(
  baseUrl: string,
  clientSessionId: string
): Promise<{ challengeId: string; challengeToken: string; clientSessionId: string; issuedAtMs: number }> {
  const res = await fetch(`${baseUrl}/api/demo-verification/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ consentAccepted: true, clientSessionId }),
  });
  assert(res.status === 201, `Expected 201 on /challenge, got ${res.status}`);
  const data = await res.json();
  assert(
    typeof data.challengeToken === 'string' && Array.isArray(data.requiredChallenges),
    'Malformed challenge response'
  );
  return {
    challengeId: data.challengeId,
    challengeToken: data.challengeToken,
    clientSessionId: data.clientSessionId,
    issuedAtMs: Date.now(),
  };
}

function testCryptoProductionFailClosedAndRotation() {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    BIOMETRIC_MASTER_KEY: process.env.BIOMETRIC_MASTER_KEY,
    BIOMETRIC_MASTER_KEY_PREVIOUS: process.env.BIOMETRIC_MASTER_KEY_PREVIOUS,
    LICENSE_SIGNING_SECRET: process.env.LICENSE_SIGNING_SECRET,
    REQUIRE_PERSISTENT_BIOMETRIC_KEY: process.env.REQUIRE_PERSISTENT_BIOMETRIC_KEY,
  };

  try {
    // 1. Production mode without BIOMETRIC_MASTER_KEY must fail closed
    process.env.NODE_ENV = 'production';
    delete process.env.BIOMETRIC_MASTER_KEY;
    delete process.env.BIOMETRIC_MASTER_KEY_PREVIOUS;
    process.env.LICENSE_SIGNING_SECRET = 'prod-signing-secret-with-high-entropy-987654';
    let threwMissingProd = false;
    try {
      validateBiometricSecurityConfig();
    } catch (err: unknown) {
      threwMissingProd = err instanceof Error && err.message.includes('FATAL');
    }
    assert(threwMissingProd, 'Production mode without BIOMETRIC_MASTER_KEY must throw FATAL');

    // 2. Placeholder / weak key must be rejected even in dev
    process.env.NODE_ENV = 'development';
    process.env.BIOMETRIC_MASTER_KEY = 'changeme_secret_here_placeholder_1234567890';
    let threwPlaceholder = false;
    try {
      validateBiometricSecurityConfig();
    } catch {
      threwPlaceholder = true;
    }
    assert(threwPlaceholder, 'Placeholder BIOMETRIC_MASTER_KEY must be rejected');

    process.env.BIOMETRIC_MASTER_KEY = 'too_short';
    let threwShort = false;
    try {
      validateBiometricSecurityConfig();
    } catch {
      threwShort = true;
    }
    assert(threwShort, 'Short BIOMETRIC_MASTER_KEY must be rejected');

    // 3. Key rotation ring: encrypt with Key v1, rotate to Key v2 + PREVIOUS=Key v1
    const keyV1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const keyV2 = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';
    process.env.NODE_ENV = 'production';
    process.env.BIOMETRIC_MASTER_KEY = keyV1;
    delete process.env.BIOMETRIC_MASTER_KEY_PREVIOUS;
    const sampleSecret = JSON.stringify({ biometricSample: [0.123, -0.456] });
    const encV1 = encryptSensitive(sampleSecret);

    // Rotate to v2 keeping v1 in BIOMETRIC_MASTER_KEY_PREVIOUS
    process.env.BIOMETRIC_MASTER_KEY = keyV2;
    process.env.BIOMETRIC_MASTER_KEY_PREVIOUS = keyV1;
    validateBiometricSecurityConfig();
    const decRotated = decryptSensitiveWithKeyStatus(encV1.ciphertext, encV1.iv, encV1.authTag);
    assert(decRotated.plaintext === sampleSecret, 'Key rotation decryption plaintext mismatch');
    assert(decRotated.usedPreviousKey === true, 'Expected usedPreviousKey === true after rotation');

    // Removing v1 from ring must fail decryption cleanly
    delete process.env.BIOMETRIC_MASTER_KEY_PREVIOUS;
    let threwWrongKey = false;
    try {
      decryptSensitiveWithKeyStatus(encV1.ciphertext, encV1.iv, encV1.authTag);
    } catch {
      threwWrongKey = true;
    }
    assert(threwWrongKey, 'Decryption without matching primary/previous key must fail');
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function runDemoVerificationSuite() {
  const testStartedAt = new Date();
  const tag = Date.now().toString(36);
  const clientUid = `qa-client-${tag}`;
  const adminUid = `qa-admin-${tag}`;
  const createdRecordIds: number[] = [];
  const createdChallengeIds: string[] = [];
  let server: http.Server | null = null;
  let rateServer: http.Server | null = null;
  const origVerifyIdToken = adminAuth.verifyIdToken.bind(adminAuth);

  // Set deterministic persistent secrets for the test run so challenge tokens stay valid across helper checks
  const prevMaster = process.env.BIOMETRIC_MASTER_KEY;
  const prevSigning = process.env.LICENSE_SIGNING_SECRET;

  try {
    console.log('\n=== INCORRUPT FaceAuth Public Demo Security & Reliability Suite ===');

    // Step 0: Priority 3 cryptographic fail-closed & key rotation checks
    testCryptoProductionFailClosedAndRotation();
    console.log('  [PASS] 0. Biometric master key production fail-closed + rotation ring verified');

    process.env.BIOMETRIC_MASTER_KEY =
      prevMaster || '7f9e1a3b5c7d9e0f2a4b6c8d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f';
    process.env.LICENSE_SIGNING_SECRET =
      prevSigning || 'inc-qa-hmac-signing-secret-9c8b7a6f5e4d3c2b1a';

    // Stub Firebase token decoding strictly for isolated test harness identities
    (adminAuth as any).verifyIdToken = async (token: string) => {
      if (token === 'qa-client-token') {
        return { uid: clientUid, email: `${clientUid}@test.local`, email_verified: true, name: 'QA Client' };
      }
      if (token === 'qa-admin-token') {
        return { uid: adminUid, email: `${adminUid}@incorrupt.local`, email_verified: true, name: 'QA Owner' };
      }
      throw new Error('Invalid test token');
    };

    // Pre-seed QA users cleanly
    await db.insert(users).values([
      { uid: clientUid, email: `${clientUid}@test.local`, displayName: 'QA Client', role: 'company_owner' },
      { uid: adminUid, email: `${adminUid}@incorrupt.local`, displayName: 'QA Owner', role: 'super_admin' },
    ]);

    const app = express();
    app.use(['/api/demo-verification', '/api/v1/demo-verification'], express.json({ limit: '64kb' }));
    app.use(express.json({ limit: '2mb' }));
    app.use('/api/demo-verification', demoVerificationRouter);
    app.use('/api/admin', adminRouter);

    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const initialTemplatesCount = (await db.select().from(faceTemplates)).length;

    // 1. Public policy & trust-model transparency endpoint
    const infoRes = await fetch(`${baseUrl}/api/demo-verification/info`);
    assert(infoRes.status === 200, `Expected 200 on /info, got ${infoRes.status}`);
    const infoJson = await infoRes.json();
    assert(infoJson.duplicateThreshold === 0.9, 'Expected duplicateThreshold 0.90');
    assert(infoJson.neuralModelRequired === true, 'Expected neuralModelRequired true');
    assert(
      typeof infoJson.trustModel?.architecturalLimitation === 'string' &&
        infoJson.trustModel.architecturalLimitation.length > 20,
      'Missing architectural limitation disclosure in /info'
    );
    console.log('  [PASS] 1. Public demo policy & trust-model disclosure verified');

    // 2. Challenge issuance consent gate + unchallenged/forged/timing rejections
    const chNoConsent = await fetch(`${baseUrl}/api/demo-verification/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consentAccepted: false }),
    });
    assert(chNoConsent.status === 400, `Expected 400 on /challenge without consent, got ${chNoConsent.status}`);

    const vecA = makeNormalized512(11.5);
    const unchallengedRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(unchallengedRes.status === 403, `Expected 403 without challengeToken, got ${unchallengedRes.status}`);
    assert((await unchallengedRes.json()).errorCode === 'DEMO_CHALLENGE_REQUIRED', 'Expected DEMO_CHALLENGE_REQUIRED');

    // Pre-issue challenges we'll let mature past 1200ms while running fast negative checks
    const chFaceA = await issueChallenge(baseUrl, `sess-a-${tag}`);
    const chTooFast = await issueChallenge(baseUrl, `sess-fast-${tag}`);
    const chFallback = await issueChallenge(baseUrl, `sess-fallback-${tag}`);
    const chSpoofSeq = await issueChallenge(baseUrl, `sess-seq-${tag}`);
    createdChallengeIds.push(
      chFaceA.challengeId,
      chTooFast.challengeId,
      chFallback.challengeId,
      chSpoofSeq.challengeId
    );

    // Forged challenge token / session mismatch -> 403
    const forgedRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: `${chFaceA.challengeToken}tampered`,
        clientSessionId: chFaceA.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(forgedRes.status === 403, `Expected 403 on forged challengeToken, got ${forgedRes.status}`);

    // Timing guard: instant submission (< 1200ms) -> 400 CHALLENGE_COMPLETED_TOO_FAST
    const tooFastRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chTooFast.challengeToken,
        clientSessionId: chTooFast.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(tooFastRes.status === 400, `Expected 400 CHALLENGE_COMPLETED_TOO_FAST, got ${tooFastRes.status}`);
    assert((await tooFastRes.json()).errorCode === 'CHALLENGE_COMPLETED_TOO_FAST', 'Expected CHALLENGE_COMPLETED_TOO_FAST');

    // Payload size guard (64kb limit) -> 413
    const oversizedPadding = 'A'.repeat(70 * 1024);
    const oversizedRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ padding: oversizedPadding }),
    });
    assert(oversizedRes.status === 413, `Expected 413 Payload Too Large (>64kb), got ${oversizedRes.status}`);
    console.log('  [PASS] 2. Challenge session, HMAC verification, timing guard, and 64KB limit verified');

    // 3. Dedicated sliding-window rate limiter check -> 429 with Retry-After
    const rateApp = express();
    rateApp.use(express.json({ limit: '64kb' }));
    rateApp.use(
      '/api/demo-verification',
      createDemoVerificationRouter({ verifyMaxPerWindow: 2, windowMs: 60_000, minCompletionMs: 0 })
    );
    rateServer = http.createServer(rateApp);
    await new Promise<void>((resolve) => rateServer!.listen(0, '127.0.0.1', resolve));
    const ratePort = (rateServer.address() as { port: number }).port;
    const rateUrl = `http://127.0.0.1:${ratePort}`;

    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${rateUrl}/api/demo-verification/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consentAccepted: false }),
      });
      assert(r.status === 400, `Expected 400 before limit hit, got ${r.status}`);
    }
    const limitedRes = await fetch(`${rateUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consentAccepted: false }),
    });
    assert(limitedRes.status === 429, `Expected 429 DEMO_VERIFY_RATE_LIMITED on 3rd burst, got ${limitedRes.status}`);
    assert(Boolean(limitedRes.headers.get('retry-after')), 'Missing Retry-After header on 429');
    console.log('  [PASS] 3. Per-IP sliding-window rate limiter (429 + Retry-After) verified');

    // Wait remaining time up to 1250ms so mature challenge tokens pass minimum completion window
    const elapsed = Date.now() - chFaceA.issuedAtMs;
    if (elapsed < 1260) {
      await sleep(1260 - elapsed);
    }

    // 4. Priority 2 checks: Fallback zeroed-[0..127] vector rejection (422) + unit downgrade guard + server-enforced challenge sequence
    const fallbackVec = makeFallbackOnly512(21.4);
    const downgradeMatch = evaluateBiometricMatch(fallbackVec, vecA, 0.9, {
      requireNeuralDescriptor: true,
      disallowNeuralFallback: true,
    });
    assert(!downgradeMatch.verified, 'evaluateBiometricMatch must reject neural fallback');

    const fallbackRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chFallback.challengeToken,
        clientSessionId: chFallback.clientSessionId,
        embedding: fallbackVec,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(fallbackRes.status === 422, `Expected 422 NEURAL_DESCRIPTOR_REQUIRED, got ${fallbackRes.status}`);
    assert((await fallbackRes.json()).errorCode === 'NEURAL_DESCRIPTOR_REQUIRED', 'Expected NEURAL_DESCRIPTOR_REQUIRED');

    // Server must enforce DB-stored requiredChallenges even if client tries to overwrite requiredChallenges: ['look_straight']
    const spoofSeqRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chSpoofSeq.challengeToken,
        clientSessionId: chSpoofSeq.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: {
          ...VALID_LIVENESS,
          requiredChallenges: ['look_straight'],
          challengesCompleted: ['look_straight'],
        },
      }),
    });
    assert(spoofSeqRes.status === 400, `Expected 400 ACTIVE_CHALLENGE_FAILED when ignoring client requiredChallenges, got ${spoofSeqRes.status}`);
    assert((await spoofSeqRes.json()).errorCode === 'ACTIVE_CHALLENGE_FAILED', 'Expected ACTIVE_CHALLENGE_FAILED');
    console.log('  [PASS] 4. Neural descriptor gate (422) & server-enforced challenge sequence verified');

    // 5. Quality & Liveness rejection with valid challenges
    const chLowLight = await issueChallenge(baseUrl, `sess-light-${tag}`);
    const chStaticSpoof = await issueChallenge(baseUrl, `sess-spoof-${tag}`);
    createdChallengeIds.push(chLowLight.challengeId, chStaticSpoof.challengeId);

    // First-time enrollment of Face A (uses already-matured chFaceA)
    const enrollARes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chFaceA.challengeToken,
        clientSessionId: chFaceA.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
        voiceLanguage: 'en',
      }),
    });
    assert(enrollARes.status === 201, `Expected 201 for first Face A verification, got ${enrollARes.status}`);
    const enrollAJson = await enrollARes.json();
    assert(enrollAJson.verified === true && enrollAJson.verificationRef?.startsWith('DEMO-VER-'), 'Missing Face A ref');
    assert(enrollAJson.hasNeuralDescriptor === true, 'Missing hasNeuralDescriptor=true');
    assert(!('encryptedEmbedding' in enrollAJson), 'Raw encrypted template leaked in response!');

    const [recA] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.recordCode, enrollAJson.verificationRef));
    assert(recA && recA.status === 'active', 'Face A record should be active in DB');
    createdRecordIds.push(recA.id);

    // Verify replay protection on consumed chFaceA token -> 409 DEMO_CHALLENGE_REPLAYED
    const replayARes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chFaceA.challengeToken,
        clientSessionId: chFaceA.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(replayARes.status === 409, `Expected 409 DEMO_CHALLENGE_REPLAYED on reuse, got ${replayARes.status}`);
    assert((await replayARes.json()).errorCode === 'DEMO_CHALLENGE_REPLAYED', 'Expected DEMO_CHALLENGE_REPLAYED');
    console.log(`  [PASS] 5. Face A enrolled (${recA.recordCode}) and challenge replay blocked (409)`);

    // Verify zero pollution in client production face_templates
    const afterTemplatesCount = (await db.select().from(faceTemplates)).length;
    assert(afterTemplatesCount === initialTemplatesCount, 'Production face_templates must remain untouched!');

    // Wait remaining time for chLowLight & chStaticSpoof + pre-issue Face A repeat, Face B, and 5x Race Face C
    const chRepeatA = await issueChallenge(baseUrl, `sess-repeat-a-${tag}`);
    const chFaceB = await issueChallenge(baseUrl, `sess-b-${tag}`);
    const chRaceList = await Promise.all(
      Array.from({ length: 5 }).map((_, idx) => issueChallenge(baseUrl, `race-${idx}-${tag}`))
    );
    createdChallengeIds.push(
      chRepeatA.challengeId,
      chFaceB.challengeId,
      ...chRaceList.map((c) => c.challengeId)
    );
    await sleep(1260);

    // 6. Quality & Spoof gates on matured challenges
    const lowLightRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chLowLight.challengeToken,
        clientSessionId: chLowLight.clientSessionId,
        embedding: vecA,
        quality: { ...VALID_QUALITY, luminance: 0.08, brightness: 0.08 },
        liveness: VALID_LIVENESS,
      }),
    });
    assert(lowLightRes.status === 400, `Expected 400 for low light, got ${lowLightRes.status}`);
    assert((await lowLightRes.json()).errorCode === 'LOW_LIGHT', 'Expected LOW_LIGHT errorCode');

    const staticSpoofRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chStaticSpoof.challengeToken,
        clientSessionId: chStaticSpoof.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: { ...VALID_LIVENESS, frameCount: 1, landmarkVariance: 0.00001 },
      }),
    });
    assert(staticSpoofRes.status === 400, `Expected 400 for spoof signal, got ${staticSpoofRes.status}`);
    assert((await staticSpoofRes.json()).errorCode === 'PHOTO_SPOOF_SUSPECTED', 'Expected PHOTO_SPOOF_SUSPECTED');
    console.log('  [PASS] 6. Quality (LOW_LIGHT) and layered anti-spoof (PHOTO_SPOOF_SUSPECTED) gates verified');

    // 7. Returning same Face A (slightly perturbed vector) -> MUST BE BLOCKED 409 WITHOUT leaking visitor metadata
    const vecASlightlyMoved = makeNormalized512(11.5, 0.04);
    const repeatARes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chRepeatA.challengeToken,
        clientSessionId: chRepeatA.clientSessionId,
        embedding: vecASlightlyMoved,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
        voiceLanguage: 'hi',
      }),
    });
    assert(repeatARes.status === 409, `Expected 409 ALREADY_VERIFIED_DEMO on repeat Face A, got ${repeatARes.status}`);
    const repeatAJson = await repeatARes.json();
    assert(repeatAJson.errorCode === 'ALREADY_VERIFIED_DEMO' && repeatAJson.verifiedAt, 'Missing 409 errorCode/verifiedAt');
    assert(!('verificationRef' in repeatAJson), 'Must NOT leak prior visitor verificationRef in 409 response!');
    assert(!('similarityScore' in repeatAJson), 'Must NOT leak similarityScore in 409 response!');

    const [recARefreshed] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.id, recA.id));
    assert(recARefreshed.blockedAttemptCount === 1, 'Expected blockedAttemptCount === 1');
    console.log('  [PASS] 7. Returning Face A cleanly blocked (409 ALREADY_VERIFIED_DEMO) with zero metadata leakage');

    // 8. Distinct Face B -> allowed
    const vecB = makeNormalized512(47.2);
    const enrollBRes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chFaceB.challengeToken,
        clientSessionId: chFaceB.clientSessionId,
        embedding: vecB,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(enrollBRes.status === 201, `Expected 201 for distinct Face B, got ${enrollBRes.status}`);
    const enrollBJson = await enrollBRes.json();
    const [recB] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.recordCode, enrollBJson.verificationRef));
    createdRecordIds.push(recB.id);
    console.log(`  [PASS] 8. Distinct Face B enrolled independently (${recB.recordCode})`);

    // 9. Concurrent identical Face C submissions (5 distinct valid challenges) -> advisory lock guarantees 1 winner & 4 blocks
    const vecC = makeNormalized512(93.8);
    const concurrentResponses = await Promise.all(
      chRaceList.map((ch) =>
        fetch(`${baseUrl}/api/demo-verification/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentAccepted: true,
            challengeToken: ch.challengeToken,
            clientSessionId: ch.clientSessionId,
            embedding: vecC,
            quality: VALID_QUALITY,
            liveness: VALID_LIVENESS,
          }),
        })
      )
    );
    const statuses = concurrentResponses.map((r) => r.status);
    const createdCount = statuses.filter((s) => s === 201).length;
    const blockedCount = statuses.filter((s) => s === 409).length;
    assert(createdCount === 1 && blockedCount === 4, `Expected 1x201 and 4x409 under advisory lock, got ${statuses.join(',')}`);
    const winnerBody = await concurrentResponses[statuses.indexOf(201)].json();
    const [recC] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.recordCode, winnerBody.verificationRef));
    createdRecordIds.push(recC.id);
    console.log('  [PASS] 9. Concurrent same-face race prevented cleanly by PostgreSQL advisory lock (1x201, 4x409)');

    // 10. Admin RBAC checks
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/demo-verifications`);
    assert(unauthAdmin.status === 401, `Expected 401 unauth, got ${unauthAdmin.status}`);

    const clientAdmin = await fetch(`${baseUrl}/api/admin/demo-verifications`, {
      headers: { Authorization: 'Bearer qa-client-token' },
    });
    assert(clientAdmin.status === 403, `Expected 403 for non-admin, got ${clientAdmin.status}`);

    const adminStatsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: { Authorization: 'Bearer qa-admin-token' },
    });
    assert(adminStatsRes.status === 200, 'Expected 200 on admin stats');
    const adminStatsJson = await adminStatsRes.json();
    assert(adminStatsJson.stats?.demoStats?.activeDemoRecords >= 3, 'Missing demoStats in admin /stats');

    const adminListRes = await fetch(`${baseUrl}/api/admin/demo-verifications`, {
      headers: { Authorization: 'Bearer qa-admin-token' },
    });
    assert(adminListRes.status === 200, 'Expected 200 on admin demo list');
    const adminListJson = await adminListRes.json();
    for (const row of adminListJson.records || []) {
      assert(!('encryptedEmbedding' in row) && !('iv' in row) && !('authTag' in row), 'Biometric fields leaked to admin list!');
    }

    const csvRes = await fetch(`${baseUrl}/api/admin/demo-verifications/export?format=csv`, {
      headers: { Authorization: 'Bearer qa-admin-token' },
    });
    assert(csvRes.status === 200, 'Expected 200 on CSV export');
    const csvText = await csvRes.text();
    assert(csvText.includes(recA.recordCode) && !csvText.includes('encryptedEmbedding'), 'CSV export invalid');
    console.log('  [PASS] 10. Admin RBAC, stats, sanitized listing & CSV export verified');

    // 11. Super Admin deletion with mandatory confirmation + reason
    const badDelRes = await fetch(`${baseUrl}/api/admin/demo-verifications/${recA.id}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer qa-admin-token' },
      body: JSON.stringify({ confirmed: false, reason: 'ok' }),
    });
    assert(badDelRes.status === 400, `Expected 400 for unconfirmed/short-reason delete, got ${badDelRes.status}`);

    const goodDelRes = await fetch(`${baseUrl}/api/admin/demo-verifications/${recA.id}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer qa-admin-token' },
      body: JSON.stringify({ confirmed: true, reason: 'Automated QA reset approval' }),
    });
    assert(goodDelRes.status === 200, `Expected 200 on admin delete, got ${goodDelRes.status}`);

    const [recADeleted] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.id, recA.id));
    assert(
      recADeleted.status === 'deleted' &&
        recADeleted.encryptedEmbedding === null &&
        recADeleted.iv === null &&
        recADeleted.authTag === null,
      'Deleted record must erase encrypted embedding!'
    );

    const delLogs = await db
      .select()
      .from(demoDeletionLogs)
      .where(eq(demoDeletionLogs.recordId, recA.id));
    assert(delLogs.length === 1 && delLogs[0].erasedTemplate === true, 'Deletion audit log missing');
    console.log('  [PASS] 11. Super Admin template erasure + immutable audit log verified');

    // 12. Face A can re-verify cleanly after Super Admin deletion
    const chReEnrollA = await issueChallenge(baseUrl, `sess-reenroll-${tag}`);
    createdChallengeIds.push(chReEnrollA.challengeId);
    await sleep(1260);

    const reEnrollARes = await fetch(`${baseUrl}/api/demo-verification/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentAccepted: true,
        challengeToken: chReEnrollA.challengeToken,
        clientSessionId: chReEnrollA.clientSessionId,
        embedding: vecA,
        quality: VALID_QUALITY,
        liveness: VALID_LIVENESS,
      }),
    });
    assert(reEnrollARes.status === 201, `Expected 201 after admin deletion, got ${reEnrollARes.status}`);
    const reEnrollAJson = await reEnrollARes.json();
    const [recANew] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.recordCode, reEnrollAJson.verificationRef));
    createdRecordIds.push(recANew.id);
    console.log(`  [PASS] 12. Re-verification allowed cleanly after admin deletion (${recANew.recordCode})`);

    console.log('\nALL 12 PUBLIC DEMO SECURITY & RELIABILITY CHECKS PASSED!\n');
  } finally {
    if (prevMaster === undefined) delete process.env.BIOMETRIC_MASTER_KEY;
    else process.env.BIOMETRIC_MASTER_KEY = prevMaster;
    if (prevSigning === undefined) delete process.env.LICENSE_SIGNING_SECRET;
    else process.env.LICENSE_SIGNING_SECRET = prevSigning;

    (adminAuth as any).verifyIdToken = origVerifyIdToken;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (rateServer) {
      await new Promise<void>((resolve) => rateServer!.close(() => resolve()));
    }
    if (createdRecordIds.length > 0) {
      await db.delete(demoDeletionLogs).where(inArray(demoDeletionLogs.recordId, createdRecordIds));
      await db.delete(demoVerificationAttempts).where(inArray(demoVerificationAttempts.recordId, createdRecordIds));
      await db.delete(demoVerificationRecords).where(inArray(demoVerificationRecords.id, createdRecordIds));
    }
    if (createdChallengeIds.length > 0) {
      await db.delete(demoChallengeSessions).where(inArray(demoChallengeSessions.challengeId, createdChallengeIds));
    }
    const recentAtts = await db.select().from(demoVerificationAttempts);
    const orphanQaAttemptIds = recentAtts
      .filter((a) => new Date(a.createdAt) >= testStartedAt)
      .filter((a) =>
        [
          'DEMO_CHALLENGE_REQUIRED',
          'DEMO_CHALLENGE_INVALID_OR_EXPIRED',
          'CHALLENGE_COMPLETED_TOO_FAST',
          'DEMO_CHALLENGE_REPLAYED',
          'NEURAL_DESCRIPTOR_REQUIRED',
          'ACTIVE_CHALLENGE_FAILED',
          'LOW_LIGHT',
          'PHOTO_SPOOF_SUSPECTED',
          'DEMO_CONSENT_REQUIRED',
        ].includes(a.errorCode)
      )
      .map((a) => a.id);
    if (orphanQaAttemptIds.length > 0) {
      await db.delete(demoVerificationAttempts).where(inArray(demoVerificationAttempts.id, orphanQaAttemptIds));
    }
    await db.delete(securityEvents).where(eq(securityEvents.actorUid, clientUid));
    await db.delete(auditLogs).where(eq(auditLogs.actorUid, adminUid));
    await db.delete(users).where(inArray(users.uid, [clientUid, adminUid]));
  }
}

runDemoVerificationSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
