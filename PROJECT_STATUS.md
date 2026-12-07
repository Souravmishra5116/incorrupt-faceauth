# INCORRUPT FaceAuth SDK — Project Status & Production Guide

## Completed Features
- **PostgreSQL & Drizzle ORM Schema (23 Tables)**: Users, roles, permissions, role_permissions, companies, company_members, plans, subscriptions, payment_methods, payments, applications, licenses, api_keys, devices, face_templates, auth_sessions, usage_records, sdk_versions, documentation, support_tickets, ticket_messages, notifications, audit_logs.
- **Authentication, RBAC & 2FA**: Firebase Auth Bearer token verification (`firebase-admin`), one-time atomic Super Admin claim (`POST /api/auth/claim-super-admin`), tenant-isolated `company_members` workspace guard, and real RFC 6238 TOTP Two-Factor Authentication QR enrollment & verification.
- **Face Authentication & Layered Anti-Spoofing Engine**:
  - Client Web SDK (`src/sdk/web/faceAuthWeb.ts`) powered by MediaPipe `FaceLandmarker` (478 3D landmarks + 52 facial blendshapes) extracting pose-normalized 128-dim L2 unit embeddings and pixel-level luminance/sharpness/moire telemetry.
  - Server verification engine (`src/server/services/faceEngine.ts`) computing real cosine similarity, face quality/occlusion/multi-face checks, and layered anti-spoofing (temporal micro-motion + passive texture/moire + active challenges) with AES-256-GCM encrypted biometric storage.
- **GPS Verification Engine**: Haversine geofencing, accuracy/staleness validation, and OS mock-location risk detection (`src/server/services/gpsEngine.ts`).
- **Licensing, API Keys & Manual Payments**: SHA-256 hashed keys, entitlement-gated production keys, 24h HMAC-SHA256 signed offline entitlement tokens, unique `transaction_ref` enforcement, and Super Admin atomic payment approval/rejection.
- **5-Platform SDK Downloads**: Real `.zip` archive builder (`src/server/services/sdkPackager.ts`) for Web (TS/MediaPipe), Android (Kotlin/CameraX/ML Kit), iOS (Swift/AVFoundation/Vision), Flutter (Dart plugin), and React Native (TS + native modules).
- **Super Admin Console & Client Portal**: Full light/dark dual-theme React + Tailwind dashboards, live Web FaceAuth Tester, biometric retention & deletion controls, documentation manager, and support ticketing.

## Known Security & Physical Limitations
- Basic RGB cameras cannot match dedicated IR/ToF hardware against high-precision 3D silicone masks or OS-level virtual camera injection; layered active + passive checks mitigate held photos and screen replays.
- Device GPS coordinates can be spoofed on rooted/jailbroken devices or mock-location providers; GPS is enforced solely as an optional contextual geofence condition, never standalone proof of identity.
- Set `BIOMETRIC_MASTER_KEY` and `LICENSE_SIGNING_SECRET` in production environment variables so encrypted templates and offline tokens persist across server restarts.

## Production Deployment Steps
1. Configure `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, `BIOMETRIC_MASTER_KEY`, `LICENSE_SIGNING_SECRET`, and `SUPER_ADMIN_EMAIL`.
2. Apply Drizzle PostgreSQL migrations (`drizzle-kit push`).
3. Build frontend assets: `npm run build`.
4. Start production Node.js server: `npm run start` (`node server.ts` on Node v22+).
