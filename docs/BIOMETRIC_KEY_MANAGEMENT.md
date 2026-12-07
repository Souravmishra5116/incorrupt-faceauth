# Biometric Key Management, Rotation & Recovery

INCORRUPT FaceAuth encrypts all persisted biometric embeddings (`face_templates`, `test_face_templates`, `demo_verification_records`) and TOTP 2FA secrets using **AES-256-GCM** with unique 12-byte random IVs and authentication tags (`src/server/services/crypto.ts`).

## 1. Production Secret Requirements
- `BIOMETRIC_MASTER_KEY` is **mandatory** when `NODE_ENV=production` (or when `REQUIRE_PERSISTENT_BIOMETRIC_KEY=true`).
- Minimum length is **32 characters** with high entropy (recommended: 64-character hex output from `openssl rand -hex 32`).
- Placeholder strings or short keys are rejected at startup via `validateBiometricSecurityConfig()` (`server.ts`). The server fails safely instead of generating an ephemeral key that would render persisted templates unreadable after a restart.
- `LICENSE_SIGNING_SECRET` is likewise mandatory in production to verify offline entitlement tokens and HMAC-signed public demo challenge sessions.

## 2. Backup & Custody Requirements
- Store `BIOMETRIC_MASTER_KEY` and `LICENSE_SIGNING_SECRET` inside a managed secret vault (Google Secret Manager, AWS Secrets Manager, or Cloud Run Secret Manager) with version history enabled and strict IAM separation from the Cloud SQL database.
- **Never store encryption keys inside the PostgreSQL database or source repository.** Database backups alone cannot decrypt templates without the corresponding vaulted master key version.
- Retain vaulted versions of any retired `BIOMETRIC_MASTER_KEY` until 100% of encrypted rows have been re-encrypted or explicitly deleted.

## 3. Zero-Downtime Key Rotation Procedure
1. Generate a new 256-bit key: `openssl rand -hex 32`.
2. Copy the current `BIOMETRIC_MASTER_KEY` value into `BIOMETRIC_MASTER_KEY_PREVIOUS` (comma-separated if rotating multiple steps).
3. Set `BIOMETRIC_MASTER_KEY` to the newly generated key and restart/roll out the server.
4. During this transition window:
   - All newly enrolled biometric templates and 2FA secrets are encrypted with the new `BIOMETRIC_MASTER_KEY`.
   - Existing encrypted records decrypt cleanly by falling back to `BIOMETRIC_MASTER_KEY_PREVIOUS` (`decryptSensitiveWithKeyStatus`).
5. Re-encrypt active rows in `face_templates`, `test_face_templates`, `demo_verification_records`, and `users.totpSecretEnc` using the active primary key, verify zero rows rely on fallback decryption, and then remove the retired key from `BIOMETRIC_MASTER_KEY_PREVIOUS`.
