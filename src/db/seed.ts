import crypto from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  roles,
  permissions,
  plans,
  paymentMethods,
  sdkVersions,
  documentation,
  platformSettings,
  platformCompanyProfile,
  companies,
  applications,
  applicationPlatforms,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;

export const OWNER_ORGANIZATION = 'INCORRUPT PRIVATE LIMITED';

export const DEFAULT_TESTING_LAB_CONFIG: Record<string, unknown> = {
  defaultVoiceLanguage: 'en',
  voiceEnabledByDefault: true,
  defaultChallenges: ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
  defaultMatchThreshold: 0.78,
  duplicateSimilarityThreshold: 0.88,
  crossClientDuplicateThreshold: 0.90,
  gpsDefaultEnabled: true,
  gpsDefaultRequired: false,
  gpsDefaultRadiusM: 500,
  gpsAccuracyThresholdM: 300,
  maxChallengeRetries: 2,
  challengeTimeoutMs: 12000,
  maxAppLimitFree: 1,
  maxDeviceLimitFree: 15,
  transfersEnabled: true,
  transferCooldownHours: 24,
  maxTransferCount: 5,
  transferManualApproval: false,
};

export async function ensureSeedData(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      console.error('Database seed warning:', err);
    });
  }
  return seedPromise;
}

const DOC_ARTICLES = [
  {
    slug: 'overview-architecture',
    title: '1. Overview & Architecture',
    category: 'Architecture',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'End-to-end zero-trust biometric authentication pipeline across edge devices and Cloud SQL.',
    contentMarkdown:
      '## System Architecture\n\nINCORRUPT FaceAuth separates edge computer vision from centralized entitlement and encrypted biometric matching:\n- **Edge Capture**: MediaPipe 478-landmark mesh (Web), CameraX + ML Kit (Android), AVFoundation + Vision (iOS).\n- **512-dim Neural + Hybrid Embedding**: Combines 128-dim ResNet-34 neural descriptor (`faceRecognitionNet`), 128-dim roll-aligned 3D anatomical geometry, 128-dim 64×64 Tan-Triggs multi-scale L2-Hys HOG, and 128-dim Uniform LBP micro-texture features.\n- **AES-256-GCM Storage**: Raw facial photos are discarded; only encrypted embeddings and explicit consent metadata are persisted.\n- **Entitlement Authority**: Every SDK request authenticates `X-API-Key` + `X-License-Key`, enforcing plan limits, platform scope, and explicit domain allowlists.',
    codeExample: `// Architecture Flow\nCamera Frame -> 478 Landmarks + Eye-Aligned ResNet-34 + 64x64 HOG/LBP (512-dim)\n  -> Quality & Position Gate -> Voice-Guided Liveness State Machine\n  -> Optional GPS Risk Check -> POST /api/v1/sdk/face/verify -> Subspace & Cosine Match >= Threshold`,
    sortOrder: 1,
  },
  {
    slug: 'installation-dependencies',
    title: '2. Installation & Dependencies',
    category: 'Setup',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Install official Web, Android, iOS, Flutter, or React Native packages from the Client Portal.',
    contentMarkdown:
      '## Installing the SDK\n\nDownload the latest ZIP archive from **SDKs & Docs** in the Client Portal or configure package dependencies directly:\n- **Web**: `@mediapipe/tasks-vision@^1.2.3`\n- **Android**: `androidx.camera:camera-camera2`, `com.google.mlkit:face-detection:16.1.7`, `play-services-location`\n- **iOS**: System frameworks `AVFoundation`, `Vision`, `CoreLocation`, `AVFAudio` (Swift Package Manager)\n- **Flutter / React Native**: Bridges to the native Android and iOS SDK modules.',
    codeExample: `npm install @mediapipe/tasks-vision\n# Or download the verified SDK archive:\nGET /api/sdk-download/web`,
    sortOrder: 2,
  },
  {
    slug: 'sdk-initialization',
    title: '3. SDK Initialization & Policy Sync',
    category: 'Setup',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Validate license, register device fingerprint, and fetch app-level security policies.',
    contentMarkdown:
      '## Initializing the Client\n\nCall `POST /api/v1/sdk/init` at startup before opening the camera. The response returns your application `livenessMode`, `matchThreshold`, `requiredChallenges`, `voiceLanguage`, `gpsEnabled`, `gpsRequired`, and a short-lived signed `offlineEntitlementToken`.',
    codeExample: `POST /api/v1/sdk/init\nHeaders:\n  X-API-Key: inc_dev_your_key\n  X-License-Key: INC-FREE-XXXXXX-XXXXXX\n  X-SDK-Platform: web\nBody:\n  { "sdkVersion": "2.4.0", "deviceFingerprint": "web-chrome-1920x1080" }`,
    sortOrder: 3,
  },
  {
    slug: 'api-key-setup',
    title: '4. API Key Setup, Rotation & Security',
    category: 'Credentials',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Manage Development vs Production API keys, one-time reveal handling, rotation, and revocation.',
    contentMarkdown:
      '## API Key Lifecycle\n\n- **Development Keys (`inc_dev_...`)**: Active immediately on Free Sandbox for QA and Testing Lab.\n- **Production Keys (`inc_live_...`)**: Require an approved Paid or Enterprise subscription.\n- **Zero-Exposure Policy**: The server stores only the SHA-256 hash and masked prefix. Raw keys are displayed **once** upon generation or rotation via the secure modal—never stored in `localStorage`.\n- **Rotation**: Rotating a key immediately revokes the prior key and mints a replacement.',
    codeExample: `// Always pass API Key via server config or build-time secure injection:\nconst sdk = new IncorruptFaceAuthWeb({\n  apiBaseUrl: 'https://your-domain.example',\n  apiKey: process.env.INCORRUPT_API_KEY!,\n  licenseKey: process.env.INCORRUPT_LICENSE_KEY!,\n});`,
    sortOrder: 4,
  },
  {
    slug: 'license-setup',
    title: '5. License Setup & Offline Entitlements',
    category: 'Credentials',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Configure application licenses, quotas, platform limits, and 24-hour signed offline tokens.',
    contentMarkdown:
      '## Licensing & Quotas\n\nEvery application receives a unique `INC-...` license key bound to its plan tier (`free`, `paid`, `enterprise`), allowed platforms, monthly API/auth quotas, and active device limit. Super Admins can suspend, revoke, or extend licenses at any time.',
    codeExample: `POST /api/v1/sdk/license/validate\nHeaders:\n  X-API-Key: inc_dev_...\n  X-License-Key: INC-FREE-...\nBody:\n  { "offlineEntitlementToken": "<optional-jwt-like-hmac-token>" }`,
    sortOrder: 5,
  },
  {
    slug: 'camera-gps-permissions',
    title: '6. Automatic Camera & GPS Permissions',
    category: 'Sensors',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Auto-activation camera flow, multi-camera selection, and configurable GPS behavior.',
    contentMarkdown:
      '## Camera & Location Rules\n\n1. **Camera Permission**: Automatically requested when Face Verification starts; switches cleanly between front/rear lenses and releases all media tracks on completion or cancellation.\n2. **GPS Capture**: Triggered automatically when `gpsEnabled` is true.\n- If `gpsRequired` is true and permission is denied, verification aborts with `GPS_PERMISSION_DENIED`.\n- If `gpsRequired` is false and permission is denied, verification proceeds with `gpsStatus: "denied"` or `"unavailable"`.',
    codeExample: `const gps = await sdk.captureLocation(); // Returns { latitude, longitude, accuracyMeters, timestampMs, permissionStatus }`,
    sortOrder: 6,
  },
  {
    slug: 'face-enrollment',
    title: '7. Face Enrollment & Biometric Consent',
    category: 'Biometrics',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Capture centered high-quality face embeddings after explicit user consent.',
    contentMarkdown:
      '## Enrolling Users\n\nEnrollment validates explicit consent (`consentAccepted: true`), single-face framing, brightness/blur quality, layered liveness, and optional GPS rules before encrypting the 512-dim Neural + Hybrid embedding with AES-256-GCM.',
    codeExample: `await sdk.submitBiometric('enroll', {\n  externalUserId: 'emp_1042',\n  consentAccepted: true,\n  consentVersion: 'v1.0',\n  embedding,\n  quality,\n  liveness,\n  gps,\n});`,
    sortOrder: 7,
  },
  {
    slug: 'face-verification',
    title: '8. Face Login & 1:1 Verification',
    category: 'Biometrics',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Execute real 1:1 cosine similarity matching and audit session logging.',
    contentMarkdown:
      '## Verification Pipeline\n\n`POST /api/v1/sdk/face/verify` decrypts the enrolled template in memory, computes cosine similarity against the live probe vector, enforces `application.matchThreshold`, and logs `similarityScore`, `livenessPassed`, `spoofRiskScore`, `gpsStatus`, and `status` (`passed` | `failed` | `blocked`).',
    codeExample: `const result = await sdk.submitBiometric('verify', {\n  externalUserId: 'emp_1042',\n  embedding,\n  quality,\n  liveness,\n  gps,\n});\n// -> { verified: true, similarityScore: 0.914, threshold: 0.78, gpsStatus: "captured" }`,
    sortOrder: 8,
  },
  {
    slug: 'voice-guided-auth',
    title: '9. Voice-Guided Verification (EN / HI / Hinglish)',
    category: 'Voice & UX',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Multilingual real-time spoken instructions synchronized with subtitles and the verification state machine.',
    contentMarkdown:
      '## Multilingual Voice Engine\n\nSupports **English (`en`)**, **Hindi (`hi`)**, and **Hinglish (`hinglish`)** via Web Speech API (`speechSynthesis`) on Web, Android `TextToSpeech`, and iOS `AVSpeechSynthesizer`.\n\nVoice success announcements (`"Face Verification Successful..."`) are strictly gated behind real backend confirmation (`verified === true`) or verified local mathematical threshold checks—never triggered early.',
    codeExample: `const voice = new VoiceGuidanceEngine({ language: 'hinglish', volume: 0.9, rate: 1.0 });\nvoice.speakStep('welcome'); // "Face Verification shuru ho raha hai. Apna chehra camera ke samne rakhein."`,
    sortOrder: 9,
  },
  {
    slug: 'liveness-challenges',
    title: '10. Active Liveness Challenge State Machine',
    category: 'Security',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Randomized real-time detection of straight gaze, yaw turns, pitch tilts, blinks, and smiles.',
    contentMarkdown:
      '## Randomized Liveness Challenges\n\nSupported challenges verified against live MediaPipe/MLKit/Vision frame telemetry:\n- `look_straight` (|yaw| < 8°, |pitch| < 9°)\n- `turn_left` / `turn_right` (head yaw >= 11°)\n- `look_up` / `look_down` (head pitch <= -8° / >= 9°)\n- `blink` (eye openness dip < 0.45 and recovery)\n- `smile` (mouth smile score >= 0.45)\n- `return_center` (re-stabilize frontal pose for final embedding capture).',
    codeExample: `const machine = new LivenessChallengeStateMachine({\n  requiredChallenges: ['look_straight', 'turn_left', 'blink', 'return_center'],\n  timeoutMs: 12000,\n  maxRetries: 2,\n});`,
    sortOrder: 10,
  },
  {
    slug: 'anti-spoofing-limitations',
    title: '11. Anti-Spoofing & Honest Sensor Limitations',
    category: 'Security',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Multi-layer photo/screen/video replay defenses and explicit RGB sensor boundaries.',
    contentMarkdown:
      '## Layered Anti-Spoofing\n\n1. **Temporal Landmark Micro-Motion**: Detects static printed photos (`PHOTO_SPOOF_SUSPECTED`).\n2. **Skin Texture & Boundary Contrast**: Flags flat media and cut-out replays.\n3. **Moiré & Refresh Flicker Analysis**: Flags phone/monitor screen replays (`SCREEN_REPLAY_SUSPECTED`).\n4. **Depth Parallax Correlation**: Flags planar video replays (`VIDEO_REPLAY_SUSPECTED`).\n\n**Sensor Limitation**: Commodity RGB cameras lack dedicated IR/ToF depth mapping against precision 3D masks or kernel-level virtual camera injection.',
    codeExample: `// Evaluate spoofRiskScore (< 0.45 required to pass)\nconst evalResult = evaluateLayeredLiveness('layered', livenessSignals);`,
    sortOrder: 11,
  },
  {
    slug: 'face-embedding-matching',
    title: '12. Face Embedding Extraction & Thresholds',
    category: 'Biometrics',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: '512-dimensional ResNet-34 Neural + Hybrid biometric embedding pipeline and subspace threshold tuning.',
    contentMarkdown:
      '## True Embedding Pipeline\n\nLandmark points alone measure only face shape. INCORRUPT combines four distinct 128-dim subspaces into a 512-dim biometric descriptor:\n- **128-dim ResNet-34 Neural Identity** (eye-aligned 150×150 face recognition network)\n- **128-dim Roll-Aligned 3D Anatomical Geometry** (relative inter-ocular ratios)\n- **128-dim 64×64 Tan-Triggs Multi-Scale HOG** (illumination-normalized gradient structure)\n- **128-dim Uniform LBP Micro-Texture** (skin surface texture histogram).\n\nRecommended threshold: `0.78` balanced (up to `0.85` for high-security fintech).',
    codeExample: `// Subspace-validated 1:1 matching\nconst res = evaluateBiometricMatch(probe512, enrolled512, application.matchThreshold);\nconst verified = res.verified;`,
    sortOrder: 12,
  },
  {
    slug: 'error-handling-codes',
    title: '13. Standardized Error Codes Reference',
    category: 'Reference',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Complete list of entitlement, quality, liveness, matching, and GPS error codes.',
    contentMarkdown:
      '## Error Handling\n\nAlways inspect `errorCode` and `reasons[]` on non-2xx SDK responses to drive localized voice explanations and retry UI.',
    codeExample: `MISSING_CREDENTIALS | INVALID_API_KEY | API_KEY_REVOKED | API_KEY_EXPIRED\nINVALID_LICENSE | LICENSE_REVOKED | LICENSE_SUSPENDED | LICENSE_EXPIRED\nPRODUCTION_ENTITLEMENT_REQUIRED | PLATFORM_NOT_LICENSED | DOMAIN_NOT_ALLOWED\nMONTHLY_QUOTA_EXCEEDED | RATE_LIMITED | DEVICE_BLOCKED | DEVICE_LIMIT_EXCEEDED\nNO_FACE_DETECTED | MULTI_FACE_DETECTED | LOW_LIGHT | POOR_CAMERA_QUALITY\nFACE_TOO_SMALL | FACE_TOO_CLOSE | FACE_MISALIGNED | FACE_OCCLUDED\nPHOTO_SPOOF_SUSPECTED | SCREEN_REPLAY_SUSPECTED | VIDEO_REPLAY_SUSPECTED\nACTIVE_CHALLENGE_FAILED | FACE_MISMATCH | TEMPLATE_NOT_FOUND | CONSENT_REQUIRED\nGPS_PERMISSION_DENIED | GPS_LOCATION_REQUIRED | GPS_MOCK_LOCATION_DETECTED | GPS_OUTSIDE_GEOFENCE`,
    sortOrder: 13,
  },
  {
    slug: 'biometric-deletion-retention',
    title: '14. Biometric Deletion & Retention Compliance',
    category: 'Compliance',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Retention policies, right-to-erasure APIs, and isolated Testing Lab reset safety.',
    contentMarkdown:
      '## Privacy & Deletion\n\n- Configure retention days (1–3650) in Client Portal -> Biometrics & Privacy.\n- Delete single production templates via `DELETE /api/v1/sdk/face/template/:externalUserId`.\n- Testing Lab users, templates, and sessions live in strictly isolated tables (`test_users`, `test_face_templates`, `test_sessions`) so resetting tests never touches customer production data.',
    codeExample: `DELETE /api/v1/sdk/face/template/emp_1042\nHeaders:\n  X-API-Key: inc_live_...\n  X-License-Key: INC-PAID-...`,
    sortOrder: 14,
  },
  {
    slug: 'android-integration',
    title: '15. Android SDK Guide (Kotlin / CameraX / ML Kit)',
    category: 'Platform SDKs',
    sdkPlatform: 'android',
    sdkVersion: '2.4.0',
    summary: 'Complete Android integration with CameraX, ML Kit landmarks, TextToSpeech, and FusedLocation.',
    contentMarkdown:
      '## Android Kotlin SDK\n\nIncludes `IncorruptFaceAuth`, `FaceAuthVoiceGuide` (Android `TextToSpeech` for EN/HI/Hinglish), `FusedLocationProviderClient` with `isMock`/`isFromMockProvider` checks, and full enrollment/verification/deletion methods.',
    codeExample: `val sdk = IncorruptFaceAuth(context, FaceAuthConfig(apiBaseUrl, apiKey, licenseKey))\nsdk.initialize()\nsdk.speakGuidance("en", "Center your face in the frame")\nsdk.fetchLocation { gps -> sdk.verifyFace("usr_8821", embedding, liveness, gps) }`,
    sortOrder: 15,
  },
  {
    slug: 'ios-integration',
    title: '16. iOS SDK Guide (Swift / AVFoundation / Vision)',
    category: 'Platform SDKs',
    sdkPlatform: 'ios',
    sdkVersion: '2.4.0',
    summary: 'Complete Swift SDK with AVFoundation, Vision VNDetectFaceLandmarksRequest, AVSpeechSynthesizer, and CoreLocation.',
    contentMarkdown:
      '## iOS Swift SDK\n\nDeclare `NSCameraUsageDescription` and `NSLocationWhenInUseUsageDescription` in `Info.plist`. Uses `AVCaptureDevice` front camera discovery, Vision 76-point landmarks, and `AVSpeechSynthesizer` bilingual voice guidance.',
    codeExample: `let sdk = IncorruptFaceAuthClient(config: FaceAuthConfig(apiBaseURL: url, apiKey: key, licenseKey: lic))\ntry await sdk.initialize()\nsdk.speak("Please look straight at the camera", language: "en")\nlet res = try await sdk.verify(externalUserId: "usr_8821", embedding: vec, liveness: liveness, gps: gps)`,
    sortOrder: 16,
  },
  {
    slug: 'flutter-integration',
    title: '17. Flutter Plugin Guide (Dart)',
    category: 'Platform SDKs',
    sdkPlatform: 'flutter',
    sdkVersion: '2.4.0',
    summary: 'Typed Flutter MethodChannel & EventChannel plugin bridging native Android and iOS SDKs.',
    contentMarkdown:
      '## Flutter Integration\n\nSupports `initialize`, `startVoiceGuidedVerification`, `enroll`, `verify`, `deleteTemplate`, and real-time progress events.',
    codeExample: `final auth = IncorruptFaceAuth();\nawait auth.initialize(apiBaseUrl: host, apiKey: key, licenseKey: lic);\nfinal res = await auth.verify(externalUserId: 'usr_101', voiceLanguage: 'hinglish', includeGps: true);`,
    sortOrder: 17,
  },
  {
    slug: 'react-native-integration',
    title: '18. React Native Module Guide (TypeScript)',
    category: 'Platform SDKs',
    sdkPlatform: 'react-native',
    sdkVersion: '2.4.0',
    summary: 'React Native TypeScript bindings for native biometric capture, voice guidance, and GPS verification.',
    contentMarkdown:
      '## React Native Integration\n\nConnects React Native components to native Kotlin/Swift biometric pipelines with Promise-based APIs and standardized error codes.',
    codeExample: `import { IncorruptFaceAuth } from '@incorrupt/react-native-faceauth';\nawait IncorruptFaceAuth.initialize({ apiBaseUrl, apiKey, licenseKey });\nconst res = await IncorruptFaceAuth.verify({ externalUserId: 'usr_101', voiceLanguage: 'en', includeGps: true });`,
    sortOrder: 18,
  },
  {
    slug: 'web-production-deployment',
    title: '19. Web SDK & Production Deployment Checklist',
    category: 'Deployment',
    sdkPlatform: 'web',
    sdkVersion: '2.4.0',
    summary: 'HTTPS camera requirements, domain allowlisting, production key security, and key rotation.',
    contentMarkdown:
      '## Production Checklist\n\n1. Serve web clients over **HTTPS** (`getUserMedia` and `navigator.geolocation` require a secure origin).\n2. Restrict `allowedDomains` in Application settings to your exact production hostnames.\n3. Activate a Paid/Enterprise subscription and generate a `inc_live_...` Production API Key.\n4. Set strong `BIOMETRIC_MASTER_KEY` and `LICENSE_SIGNING_SECRET` environment variables on your backend.',
    codeExample: `const engine = new FaceAuthWebEngine();\nawait engine.loadModel();\n// Dispose camera tracks & speech synthesis cleanly on unmount:\nengine.dispose();`,
    sortOrder: 19,
  },
  {
    slug: 'single-app-binding-transfer',
    title: '20. Single Active Application Binding & Atomic SDK Transfer',
    category: 'Licensing',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Enforce 1 active bound application per account with multi-platform registrations and atomic license transfer.',
    contentMarkdown:
      '## Single-App License Policy\n\nEvery client account maintains **1 active subscription = 1 active license = 1 active API credential = 1 active bound application** at a time. Multiple platforms (`web`, `android`, `ios`, `flutter`, `react-native`) can be registered under that single active application.\n\nWhen migrating to another application, execute an atomic backend transfer via `POST /api/portal/applications/transfer`. The old application immediately loses authorization (`APPLICATION_ALREADY_BOUND` / `APPLICATION_NOT_AUTHORIZED`), offline tokens are invalidated, and monthly quota usage and license expiry carry over intact.',
    codeExample: `POST /api/portal/applications/transfer\n{\n  "newAppName": "Enterprise Mobile v2",\n  "newPlatform": "android",\n  "newIdentifier": "com.enterprise.mobilev2",\n  "reason": "Production package migration",\n  "confirmTransfer": true\n}`,
    sortOrder: 20,
  },
  {
    slug: 'duplicate-face-detection',
    title: '21. 1:N Duplicate Face Detection & Tenant Privacy',
    category: 'Biometrics',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Prevent duplicate biometric enrollments within a client workspace and detect cross-client conflicts securely.',
    contentMarkdown:
      '## Duplicate Prevention\n\nDuring `POST /api/v1/sdk/face/enroll` or standalone `POST /api/v1/sdk/face/duplicate-check`, the engine compares the probe embedding against existing encrypted templates:\n- **Same-Client Match**: Blocks enrollment (`DUPLICATE_FACE_DETECTED`), returns `existingExternalUserId`, and speaks localized voice warnings.\n- **Cross-Client Match**: Blocks enrollment (`DUPLICATE_FACE_DETECTED`) and logs the collision for INCORRUPT PRIVATE LIMITED Owner review without exposing the matched tenant identity to either client.',
    codeExample: `POST /api/v1/sdk/face/duplicate-check\nHeaders: X-API-Key, X-License-Key, X-SDK-Platform, X-App-Identifier\nBody: { "embedding": [...512 floats], "externalUserId": "emp_1099", "scope": "all" }`,
    sortOrder: 21,
  },
  {
    slug: 'deletion-request-compliance',
    title: '22. Verification Deletion Requests & Erasure Trail',
    category: 'Compliance',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'Submit structured verification and biometric erasure requests with Owner approval and immutable audit logs.',
    contentMarkdown:
      '## Deletion Workflow\n\nClients submit deletion requests from Verification History (`POST /api/portal/deletion-requests`) with a structured reason code and explicit confirmation. Once approved by INCORRUPT PRIVATE LIMITED (`POST /api/admin/deletion-requests/:id/review`), encrypted face templates are permanently erased and sensitive session telemetry is scrubbed while billing records and quota accounting remain intact.',
    codeExample: `POST /api/portal/deletion-requests\n{\n  "sessionId": 1042,\n  "reasonCode": "user_requested",\n  "explanation": "GDPR right-to-erasure submitted by user",\n  "confirmed": true\n}`,
    sortOrder: 22,
  },
  {
    slug: 'owner-governance-apis',
    title: '23. Owner Governance & Custom Quota Overrides',
    category: 'Administration',
    sdkPlatform: 'all',
    sdkVersion: '2.4.0',
    summary: 'INCORRUPT PRIVATE LIMITED single-owner administration endpoints for quotas, transfers, duplicates, and security.',
    contentMarkdown:
      '## Single-Owner Governance\n\nAll `/api/admin/*` endpoints strictly require `role === "super_admin"` (returning HTTP `403` and logging `UNAUTHORIZED_ADMIN_ACCESS` to `security_events` for any non-owner caller). Capabilities include custom client quota overrides, SDK transfer approval/rejection/export, duplicate threshold tuning, deletion request execution, and security event resolution.',
    codeExample: `PATCH /api/admin/companies/:id/quotas\n{ "apiLimitMonthly": 250000, "deviceLimit": 1500, "maxTransferCount": 10 }`,
    sortOrder: 23,
  },
];

async function runSeed(): Promise<void> {
  const existingPlans = await db.select({ c: count() }).from(plans);
  if (Number(existingPlans[0]?.c ?? 0) === 0) {
    await db
      .insert(roles)
      .values([
        { name: 'super_admin', description: 'Full platform, billing, licensing, and tenant oversight' },
        { name: 'company_owner', description: 'Organization administrator managing apps, keys, and billing' },
        { name: 'developer', description: 'Technical member managing SDK keys, logs, and app policies' },
      ])
      .onConflictDoNothing();

    await db
      .insert(permissions)
      .values([
        { code: 'admin:companies', description: 'Manage registered customer organizations' },
        { code: 'admin:payments', description: 'Verify, approve, or reject manual payment submissions' },
        { code: 'admin:plans', description: 'Create and edit subscription plans and limits' },
        { code: 'admin:licenses', description: 'Suspend, revoke, or renew SDK licenses' },
        { code: 'portal:apps', description: 'Create and configure tenant applications' },
        { code: 'portal:keys', description: 'Generate and rotate development/production API keys' },
        { code: 'portal:biometrics', description: 'Manage biometric retention and user deletion' },
      ])
      .onConflictDoNothing();

    await db
      .insert(plans)
      .values([
        {
          name: 'Developer Sandbox',
          slug: 'free-sandbox',
          description: 'For early-stage teams evaluating facial verification and liveness workflows.',
          billingCycle: 'free',
          priceCents: 0,
          currency: 'USD',
          apiLimitMonthly: 5000,
          authLimitMonthly: 1000,
          deviceLimit: 15,
          appLimit: 2,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'community',
          isActive: true,
        },
        {
          name: 'Starter Monthly',
          slug: 'starter-monthly',
          description: 'Production licensing for growing SaaS and fintech mobile applications.',
          billingCycle: 'monthly',
          priceCents: 9900,
          currency: 'USD',
          apiLimitMonthly: 50000,
          authLimitMonthly: 15000,
          deviceLimit: 500,
          appLimit: 5,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'priority-email',
          isActive: true,
        },
        {
          name: 'Growth Quarterly',
          slug: 'growth-quarterly',
          description: 'Quarterly production commitment with expanded device quotas and GPS geofencing.',
          billingCycle: 'quarterly',
          priceCents: 26900,
          currency: 'USD',
          apiLimitMonthly: 200000,
          authLimitMonthly: 60000,
          deviceLimit: 2500,
          appLimit: 12,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'priority-24h',
          isActive: true,
        },
        {
          name: 'Scale Half-Yearly',
          slug: 'scale-half-yearly',
          description: '6-month scaling license for multi-region workforce and banking apps.',
          billingCycle: 'half_yearly',
          priceCents: 49900,
          currency: 'USD',
          apiLimitMonthly: 500000,
          authLimitMonthly: 150000,
          deviceLimit: 10000,
          appLimit: 25,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'dedicated-slack',
          isActive: true,
        },
        {
          name: 'Business Yearly',
          slug: 'business-yearly',
          description: 'Annual enterprise licensing with maximum volume discounts and SLA.',
          billingCycle: 'yearly',
          priceCents: 89900,
          currency: 'USD',
          apiLimitMonthly: 1500000,
          authLimitMonthly: 500000,
          deviceLimit: 50000,
          appLimit: 50,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'sla-99.9',
          isActive: true,
        },
        {
          name: 'Lifetime Founder',
          slug: 'lifetime-founder',
          description: 'Perpetual commercial license for qualified launch partners.',
          billingCycle: 'lifetime',
          priceCents: 249900,
          currency: 'USD',
          apiLimitMonthly: 2000000,
          authLimitMonthly: 600000,
          deviceLimit: 100000,
          appLimit: 100,
          allowedPlatforms: ['web', 'android', 'ios', 'flutter', 'react-native'],
          gpsEnabled: true,
          livenessEnabled: true,
          supportLevel: 'dedicated-architect',
          isActive: true,
        },
      ])
      .onConflictDoNothing();
  }

  const existingMethods = await db.select({ c: count() }).from(paymentMethods);
  if (Number(existingMethods[0]?.c ?? 0) === 0) {
    await db.insert(paymentMethods).values([
      {
        type: 'upi',
        label: 'UPI Instant Transfer (INR / Global)',
        accountIdentifier: 'incorrupt.faceauth@okaxis',
        qrImageUrl: '',
        instructions:
          'Scan the configured UPI QR or send exact plan amount to the UPI ID. Enter the 12-digit UTR / UPI Reference ID and attach the payment confirmation screenshot.',
        currency: 'USD',
        minAmountCents: 100,
        enabled: true,
      },
      {
        type: 'binance_pay',
        label: 'Binance Pay (Zero-Fee Merchant ID)',
        accountIdentifier: '849201442',
        qrImageUrl: '',
        instructions:
          'Open Binance App -> Pay -> Send via Pay ID. Include your company slug in the payment note, then submit the Binance Order ID and receipt screenshot.',
        currency: 'USDT',
        minAmountCents: 100,
        enabled: true,
      },
      {
        type: 'usdt_trc20',
        label: 'USDT (TRC20 Tron Network)',
        accountIdentifier: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
        qrImageUrl: '',
        instructions:
          'Transfer exact USDT on the TRON (TRC20) network only. Paste the full TxID hash and upload your wallet confirmation screenshot for finance verification.',
        currency: 'USDT',
        minAmountCents: 100,
        enabled: true,
      },
    ]);
  }

  const existingSdks = await db.select({ c: count() }).from(sdkVersions);
  if (Number(existingSdks[0]?.c ?? 0) === 0) {
    const mkSum = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
    await db.insert(sdkVersions).values([
      {
        platform: 'web',
        version: '2.4.0',
        minCompatibleVersion: '2.0.0',
        changelog:
          '512-dim ResNet-34 neural + hybrid (geometry/Tan-Triggs HOG/LBP) embedding, Web Speech EN/HI/Hinglish voice guidance, randomized active liveness, and auto GPS capture.',
        checksumSha256: mkSum('incorrupt-faceauth-web-2.4.0'),
        isLatest: true,
      },
      {
        platform: 'android',
        version: '2.4.0',
        minCompatibleVersion: '2.1.0',
        changelog:
          'Kotlin CameraX ImageAnalysis pipeline, ML Kit landmarks, Android TextToSpeech (EN/HI/Hinglish), and FusedLocation mock check.',
        checksumSha256: mkSum('incorrupt-faceauth-android-2.4.0'),
        isLatest: true,
      },
      {
        platform: 'ios',
        version: '2.4.0',
        minCompatibleVersion: '2.1.0',
        changelog:
          'Swift AVFoundation capture session, Vision VNDetectFaceLandmarksRequest, AVSpeechSynthesizer, and CoreLocation geofence validation.',
        checksumSha256: mkSum('incorrupt-faceauth-ios-2.4.0'),
        isLatest: true,
      },
      {
        platform: 'flutter',
        version: '2.4.0',
        minCompatibleVersion: '2.0.0',
        changelog:
          'Dart MethodChannel & EventChannel plugin bridging native Android CameraX and iOS Vision modules with voice guidance.',
        checksumSha256: mkSum('incorrupt-faceauth-flutter-2.4.0'),
        isLatest: true,
      },
      {
        platform: 'react-native',
        version: '2.4.0',
        minCompatibleVersion: '2.0.0',
        changelog:
          'TypeScript TurboModule interface with native Kotlin & Swift biometric capture, TTS, and GPS verification.',
        checksumSha256: mkSum('incorrupt-faceauth-rn-2.4.0'),
        isLatest: true,
      },
    ]);
  }

  // Idempotently ensure all 19 documentation articles exist
  for (const doc of DOC_ARTICLES) {
    const existing = await db
      .select({ id: documentation.id })
      .from(documentation)
      .where(eq(documentation.slug, doc.slug))
      .limit(1);
    if (existing.length === 0) {
      await db
        .insert(documentation)
        .values({
          ...doc,
          published: true,
        })
        .onConflictDoNothing();
    }
  }

  // Ensure default platform testing_lab_config & owner organization metadata exist
  await db
    .insert(platformSettings)
    .values([
      {
        key: 'testing_lab_config',
        value: DEFAULT_TESTING_LAB_CONFIG,
        updatedByUid: 'system',
      },
      {
        key: 'owner_org',
        value: { name: OWNER_ORGANIZATION, singleOwnerModel: true },
        updatedByUid: 'system',
      },
    ])
    .onConflictDoNothing();

  // Ensure default Owner Company Profile exists (INCORRUPT PRIVATE LIMITED)
  const [{ value: profileCount }] = await db.select({ value: count() }).from(platformCompanyProfile);
  if (profileCount === 0) {
    const ownerEmail = process.env.SUPER_ADMIN_EMAIL?.trim() || 'incorruptprivatelimited@gmail.com';
    await db.insert(platformCompanyProfile).values({
      companyName: OWNER_ORGANIZATION,
      companyLogoUrl: '',
      gstNumber: '',
      cinNumber: '',
      registeredOfficeAddress: 'Bengaluru, Karnataka, India',
      businessContactNumber: '',
      whatsappNumber: '',
      defaultWhatsappMessage:
        'Hello INCORRUPT PRIVATE LIMITED, I visited your website and would like to know more about your FaceAuth SDK.',
      officialEmail: ownerEmail,
      supportEmail: ownerEmail,
      websiteUrl: '',
      businessHours: 'Mon – Sat · 09:30 AM – 06:30 PM IST',
      contactPersonName: 'INCORRUPT Enterprise Desk',
      companyDescription:
        'INCORRUPT PRIVATE LIMITED provides enterprise-grade 1:1 facial authentication, anti-spoofing liveness verification, and centralized multi-platform SDK licensing.',
      updatedByUid: 'system',
    });
  }

  // Backfill planCode for any existing plans missing one
  const allPlans = await db.select().from(plans);
  for (const p of allPlans) {
    if (!p.planCode) {
      const code = `PLN-${p.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 18)}`;
      await db
        .update(plans)
        .set({
          planCode: code,
          planCategory: p.billingCycle === 'free' ? 'sandbox' : p.billingCycle === 'enterprise' ? 'enterprise' : 'commercial',
          status: p.isActive ? 'active' : 'inactive',
        })
        .where(eq(plans.id, p.id));
    }
  }

  // Backfill clientCode / companyCode / clientName / contactEmail for existing companies
  const allCompanies = await db.select().from(companies);
  for (const c of allCompanies) {
    if (!c.clientCode || !c.companyCode || !c.contactEmail) {
      await db
        .update(companies)
        .set({
          clientCode: c.clientCode || `CLT-${String(1000 + c.id)}`,
          companyCode: c.companyCode || `CMP-${String(1000 + c.id)}`,
          clientName: c.clientName || c.name,
          registeredApplicationName: c.registeredApplicationName || `${c.name} FaceAuth App`,
          contactEmail: c.contactEmail || c.billingEmail,
        })
        .where(eq(companies.id, c.id));
    }
  }

  // Sanitize any legacy wildcard ['*'] entries in applications & application_platforms
  const allApps = await db.select().from(applications);
  for (const app of allApps) {
    const domains = Array.isArray(app.allowedDomains) ? app.allowedDomains : [];
    if (domains.some((d) => typeof d === 'string' && (d.includes('*') || d.includes('?')))) {
      const cleaned = domains.filter((d) => typeof d === 'string' && !d.includes('*') && !d.includes('?'));
      if (cleaned.length === 0 && app.primaryPlatform === 'web') {
        const candidate = (app.bundleId || '').trim().toLowerCase();
        if (candidate && /^[a-z0-9.-]+(:\d+)?$/.test(candidate) && candidate.includes('.')) {
          cleaned.push(candidate);
        } else {
          cleaned.push('localhost');
        }
      }
      await db.update(applications).set({ allowedDomains: cleaned }).where(eq(applications.id, app.id));
    }
  }

  const allPlats = await db.select().from(applicationPlatforms);
  for (const plat of allPlats) {
    const origins = Array.isArray(plat.allowedOrigins) ? plat.allowedOrigins : [];
    if (origins.some((d) => typeof d === 'string' && (d.includes('*') || d.includes('?')))) {
      const cleaned = origins.filter((d) => typeof d === 'string' && !d.includes('*') && !d.includes('?'));
      if (cleaned.length === 0 && plat.platform === 'web') {
        const candidate = (plat.appIdentifier || '').trim().toLowerCase();
        if (candidate && /^[a-z0-9.-]+(:\d+)?$/.test(candidate) && candidate.includes('.')) {
          cleaned.push(candidate);
        } else {
          cleaned.push('localhost');
        }
      }
      await db
        .update(applicationPlatforms)
        .set({ allowedOrigins: cleaned })
        .where(eq(applicationPlatforms.id, plat.id));
    }
  }
}
