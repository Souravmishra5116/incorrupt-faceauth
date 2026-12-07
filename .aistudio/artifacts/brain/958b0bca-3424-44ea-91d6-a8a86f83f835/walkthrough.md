# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Challenge & Replay Protection | `src/server/routes/demoVerification.ts` | 319 | `POST /api/demo-verification/verify` accepted standalone verification JSON payloads without a server-issued session challenge, expiration window, or single-use replay protection. | High | Fixed | Added `POST /api/demo-verification/challenge` issuing HMAC-signed tokens backed by single-use database nonces (`demo_challenge_sessions`), session ID binding, 180s expiry, 1200ms minimum completion check, and atomic DB consumption (`409 DEMO_CHALLENGE_REPLAYED`). |
| Client-Controlled Challenge Sequence & Loose Telemetry Validation | `src/server/routes/demoVerification.ts` | 258 | Clients could pass their own `requiredChallenges` array or out-of-range numeric quality/liveness metrics to bypass active challenge checks. | Medium | Fixed | Added strict finite range/type validators (`parseStrictQualityInput`, `parseStrictLivenessInput`, `parseStrictEmbedding512`) and enforced the server-stored randomized challenge sequence from `demo_challenge_sessions`. |
| Fallback Embedding Downgrade Risk | `src/server/services/faceEngine.ts` | 155 | A forged or fallback 512-dim vector with all zeros in `[0..127]` (ResNet-34 neural slot) could silently fall back to weaker 384-dim geometry/HOG/LBP comparison (`disallowNeuralFallback` was absent). | High | Fixed | Enforced mandatory non-zero `[0..127]` ResNet-34 descriptors in `POST /api/demo-verification/verify` (`422 NEURAL_DESCRIPTOR_REQUIRED`) and added `requireNeuralDescriptor` / `disallowNeuralFallback` guards to `evaluateBiometricMatch`, `findDuplicateFaceCandidates`, and `sdk.ts`. |
| Missing Payload Cap & Rate Limiting | `server.ts` | 34 | Demo verification endpoints shared the global 5 MB body limit and lacked per-IP request throttling, enabling 1:N decryption CPU/DB exhaustion. | Medium | Fixed | Mounted a strict `64kb` JSON parser on `/api/demo-verification` and `/api/v1/demo-verification` (returning structured `413 PAYLOAD_TOO_LARGE`) plus per-IP sliding-window rate limiters with `429` + `Retry-After`. |
| Cross-Visitor Reference Leakage | `src/server/routes/demoVerification.ts` | 790 | `409 ALREADY_VERIFIED_DEMO` responses previously included the previously matched visitor's `verificationRef`. | Low | Fixed | Removed `verificationRef` and similarity metrics from `409 ALREADY_VERIFIED_DEMO` responses while retaining internal audit linkage only in server tables. |
| Ephemeral Key Fallback in Production Encryption | `src/server/services/crypto.ts` | 62 | Missing or weak `BIOMETRIC_MASTER_KEY` / `LICENSE_SIGNING_SECRET` values silently fell back to an ephemeral in-memory random key even in production, permanently locking persisted templates across restarts. | High | Fixed | Rejected weak/placeholder secrets, enforced fail-closed startup checks in `server.ts` (`validateBiometricSecurityConfig()`), added zero-downtime key rotation via `BIOMETRIC_MASTER_KEY_PREVIOUS`, and documented custody/rotation in `docs/BIOMETRIC_KEY_MANAGEMENT.md`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Tenant & Isolation Boundary | `src/server/routes/demoVerification.ts` | Public live demo templates are stored strictly in `demo_verification_records`, isolated from production `face_templates` and Testing Lab workspaces. |
| Concurrency Race Prevention | `src/server/routes/demoVerification.ts` | Uses PostgreSQL transaction-scoped advisory locks (`pg_advisory_xact_lock`) around 1:N duplicate comparison and enrollment so simultaneous submissions cannot enroll the same face twice. |
| Admin Governance & RBAC | `src/server/routes/admin.ts` | Requires Firebase authentication plus `super_admin` / `admin` role verification, strips encrypted template columns (`encryptedEmbedding`, `iv`, `authTag`) from responses and exports, and erases biometric data upon confirmed deletion. |
| Database Access | `src/db/schema.ts` | All queries use Drizzle ORM parameterized bindings against PostgreSQL. |
| Dependency Audit | `package.json` | Checked with `bun audit --prod`: 0 vulnerabilities in app biometric/API dependencies; remaining advisories are transitive inside `firebase-admin`/`firebase` (`@grpc/grpc-js`) and dev-only build tooling (`esbuild` under `tsx`/`vite`/`drizzle-kit`). |

### Architectural Trust Boundary Limitation
- Because the Public Live Demo extracts 512-dimensional embeddings, quality metrics, and liveness telemetry inside the visitor's browser without uploading raw camera video frames (privacy-preserving zero-raw-image design), server-side checks (`challengeToken`, atomic nonce replay blocking, timing floor, schema checks, and `[0..127]` ResNet-34 presence) cannot independently verify raw video authenticity against an attacker crafting synthetic HTTP requests outside a genuine browser session. True cryptographic server-side proof of liveness would require server-side media frame/WebRTC inspection or hardware-backed app attestation.

---

## PoC Verification

### Unchallenged & Replayed Public Demo Verification Requests
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Challenge Nonce & Replay Protection |
| Impact | High |
| Affected File | `src/server/routes/demoVerification.ts:426-531` |
| Test Scenario | Direct `POST /api/demo-verification/verify` without a `challengeToken`, and re-submitting an already consumed `challengeToken` + `clientSessionId`. |

#### How It Was Fixed
Visitors must first call `POST /api/demo-verification/challenge` with explicit consent to obtain an HMAC-signed `challengeToken` paired with a database-stored `demo_challenge_sessions` row, randomized `requiredChallenges`, and `180s` TTL. `POST /verify` validates the signature, session binding, and minimum interaction window (`1200ms`), then atomically updates the row from `issued` to `consumed`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unchallenged `POST /verify` arrives at `demoVerification.ts:386` | Enters route handler |
| 2 | Reaches `rawToken`/`rawSessionId` check at `demoVerification.ts:430` | Rejected immediately (`403 DEMO_CHALLENGE_REQUIRED`) |
| 3 | Valid token submitted twice reaches atomic `db.update(demoChallengeSessions)` at `demoVerification.ts:495-510` | First request consumes row; second receives 0 rows and returns `409 DEMO_CHALLENGE_REPLAYED` |

#### Conclusion
**Fix Verified** - Replay submissions and unchallenged direct `POST /verify` calls are deterministically blocked before quality, liveness, or database enrollment runs.

---

### Non-Neural Fallback Embedding Downgrade Attempt
#### Summary
| Field | Value |
|---|---|
| Issue Type | Identity Subspace Downgrade Bypass |
| Impact | High |
| Affected File | `src/server/routes/demoVerification.ts:157-167` & `src/server/services/faceEngine.ts:155-185` |
| Test Scenario | Submitting a 512-dimensional vector where indices `[0..127]` (ResNet-34 neural descriptor slot) are zeroed out and only geometry/HOG/LBP features are populated. |

#### How It Was Fixed
`parseStrictEmbedding512` inspects indices `[0..127]` after normalization and rejects vectors lacking a non-zero ResNet-34 descriptor (`422 NEURAL_DESCRIPTOR_REQUIRED`). `evaluateBiometricMatch` also enforces `requireNeuralDescriptor` and `disallowNeuralFallback` so enrolled neural templates cannot be matched against non-neural vectors.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Zero-neural 512-dim vector enters `POST /verify` after valid challenge consumption | Reaches `parseStrictEmbedding512` at `demoVerification.ts:583` |
| 2 | `normalized.slice(0, 128).some((v) => Math.abs(v) > 1e-6)` evaluates false at `demoVerification.ts:159` | Returns `422 NEURAL_DESCRIPTOR_REQUIRED` |
| 3 | Direct calls to `evaluateBiometricMatch` with `disallowNeuralFallback: true` hit `faceEngine.ts:171` | Returns `{ verified: false }` |

#### Conclusion
**Fix Verified** - Attackers and failed browser model loads cannot fall back to weaker geometric/HOG descriptors in duplicate-protected demo verification or against enrolled neural templates.

---

### Ephemeral Biometric Key Fallback in Production
#### Summary
| Field | Value |
|---|---|
| Issue Type | Non-Persistent Encryption Key Configuration Risk |
| Impact | High |
| Affected File | `src/server/services/crypto.ts:56-121` & `server.ts:22` |
| Test Scenario | Starting `validateBiometricSecurityConfig()` under `NODE_ENV=production` with missing, placeholder, or short `BIOMETRIC_MASTER_KEY`, plus decrypting v1 templates after rotating to v2. |

#### How It Was Fixed
`validateAndDeriveKeyMaterial` rejects placeholder patterns, short strings (<32 chars), and low-entropy keys. `getBiometricMasterKey` and `getLicenseSigningSecret` throw a fatal startup error when `NODE_ENV=production` and persistent secrets are omitted, while `decryptSensitiveWithKeyStatus` checks `BIOMETRIC_MASTER_KEY_PREVIOUS` for seamless zero-downtime key rotation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Server startup invokes `validateBiometricSecurityConfig()` at `server.ts:22` | Checks `BIOMETRIC_MASTER_KEY` and `LICENSE_SIGNING_SECRET` |
| 2 | Under `NODE_ENV=production` with unset key, `getBiometricMasterKey` reaches `crypto.ts:62` | Throws `FATAL [Security]` and aborts startup before writing unrecoverable rows |
| 3 | During key rotation (`BIOMETRIC_MASTER_KEY_PREVIOUS` set), `decryptSensitiveWithKeyStatus` falls back at `crypto.ts:169-179` | Decrypts prior AES-256-GCM ciphertexts with `usedPreviousKey: true` |

#### Conclusion
**Fix Verified** - Production deployments fail closed instead of silently writing templates under an ephemeral process key, while explicit key rotation preserves access to existing encrypted records.
