import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';

let ephemeralBiometricKey: Buffer | null = null;
let ephemeralSigningKey: Buffer | null = null;
let warnedDevBiometricFallback = false;
let warnedDevSigningFallback = false;

const PLACEHOLDER_PATTERNS = /^(my_|replace_|changeme|example|placeholder|test_only|dummy|secret_here)/i;

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

function validateAndDeriveKeyMaterial(raw: string, varName: string, minLen: number): Buffer {
  const trimmed = raw.trim();
  if (!trimmed || PLACEHOLDER_PATTERNS.test(trimmed)) {
    throw new Error(
      `[Security] ${varName} contains a missing or placeholder value. Provide a cryptographically random secret (>= ${minLen} chars).`
    );
  }
  if (trimmed.length < minLen) {
    throw new Error(
      `[Security] ${varName} is too short (${trimmed.length} chars; minimum ${minLen} chars required).`
    );
  }
  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < 8) {
    throw new Error(
      `[Security] ${varName} has insufficient entropy (at least 8 distinct characters required).`
    );
  }
  return crypto.createHash('sha256').update(trimmed).digest();
}

function getPreviousBiometricKeyCandidates(): Buffer[] {
  const rawPrev = process.env.BIOMETRIC_MASTER_KEY_PREVIOUS;
  if (!rawPrev || !rawPrev.trim()) return [];
  const candidates: Buffer[] = [];
  for (const part of rawPrev.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      candidates.push(validateAndDeriveKeyMaterial(trimmed, 'BIOMETRIC_MASTER_KEY_PREVIOUS', 32));
    } catch {
      // Also support exact 64-hex raw AES-256 keys during manual rotation if provided
      if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        candidates.push(Buffer.from(trimmed, 'hex'));
      }
    }
  }
  return candidates;
}

function getBiometricMasterKey(): Buffer {
  const envKey = process.env.BIOMETRIC_MASTER_KEY;
  if (envKey !== undefined && envKey.trim().length > 0) {
    return validateAndDeriveKeyMaterial(envKey, 'BIOMETRIC_MASTER_KEY', 32);
  }

  if (isProductionRuntime() || process.env.REQUIRE_PERSISTENT_BIOMETRIC_KEY === 'true') {
    throw new Error(
      'FATAL [Security]: BIOMETRIC_MASTER_KEY is required in production. Refusing to silently generate an ephemeral AES-256 key that would permanently lock encrypted biometric templates across restarts.'
    );
  }

  if (!ephemeralBiometricKey) {
    ephemeralBiometricKey = crypto.randomBytes(32);
    if (!warnedDevBiometricFallback) {
      warnedDevBiometricFallback = true;
      console.warn(
        '[Security] Development mode: BIOMETRIC_MASTER_KEY not configured; using process-local ephemeral AES-256 key (not persisted across restarts).'
      );
    }
  }
  return ephemeralBiometricKey;
}

function getLicenseSigningSecret(): Buffer {
  const envSecret = process.env.LICENSE_SIGNING_SECRET;
  if (envSecret !== undefined && envSecret.trim().length > 0) {
    return validateAndDeriveKeyMaterial(envSecret, 'LICENSE_SIGNING_SECRET', 16);
  }

  if (isProductionRuntime() || process.env.REQUIRE_PERSISTENT_BIOMETRIC_KEY === 'true') {
    throw new Error(
      'FATAL [Security]: LICENSE_SIGNING_SECRET is required in production for offline entitlement and demo challenge HMAC verification.'
    );
  }

  if (!ephemeralSigningKey) {
    ephemeralSigningKey = crypto.randomBytes(32);
    if (!warnedDevSigningFallback) {
      warnedDevSigningFallback = true;
      console.warn(
        '[Security] Development mode: LICENSE_SIGNING_SECRET not configured; using process-local ephemeral HMAC signing key.'
      );
    }
  }
  return ephemeralSigningKey;
}

/**
 * Validates cryptographic configuration at server startup so misconfigured production
 * deployments fail closed instead of silently writing undecryptable biometric records.
 */
export function validateBiometricSecurityConfig(): {
  persistentBiometricKey: boolean;
  previousKeysConfigured: number;
  persistentSigningKey: boolean;
} {
  getBiometricMasterKey();
  getLicenseSigningSecret();
  const prev = getPreviousBiometricKeyCandidates();
  return {
    persistentBiometricKey: Boolean(process.env.BIOMETRIC_MASTER_KEY?.trim()),
    previousKeysConfigured: prev.length,
    persistentSigningKey: Boolean(process.env.LICENSE_SIGNING_SECRET?.trim()),
  };
}

export function encryptSensitive(plaintext: string): {
  ciphertext: string;
  iv: string;
  authTag: string;
} {
  const key = getBiometricMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

function decryptWithSpecificKey(
  key: Buffer,
  ciphertext: string,
  ivB64: string,
  authTagB64: string
): string {
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptSensitiveWithKeyStatus(
  ciphertext: string,
  ivB64: string,
  authTagB64: string
): { plaintext: string; usedPreviousKey: boolean } {
  const primaryKey = getBiometricMasterKey();
  try {
    return {
      plaintext: decryptWithSpecificKey(primaryKey, ciphertext, ivB64, authTagB64),
      usedPreviousKey: false,
    };
  } catch (primaryErr) {
    const previousKeys = getPreviousBiometricKeyCandidates();
    for (const prevKey of previousKeys) {
      try {
        return {
          plaintext: decryptWithSpecificKey(prevKey, ciphertext, ivB64, authTagB64),
          usedPreviousKey: true,
        };
      } catch {
        // Try next key in rotation ring
      }
    }
    throw primaryErr;
  }
}

export function decryptSensitive(ciphertext: string, ivB64: string, authTagB64: string): string {
  return decryptSensitiveWithKeyStatus(ciphertext, ivB64, authTagB64).plaintext;
}

export interface DemoChallengeTokenPayload {
  cid: string;
  sid: string;
  nonce: string;
  ch: string[];
  iat: number;
  exp: number;
}

export function signDemoChallengeToken(payload: DemoChallengeTokenPayload): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'INC-DEMO-CH' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${headerB64}.${bodyB64}`;
  const sig = crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyDemoChallengeToken(token: string): DemoChallengeTokenPayload | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;
  const data = `${headerB64}.${bodyB64}`;
  const expectedSig = crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(data)
    .digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as DemoChallengeTokenPayload;
    if (
      !parsed ||
      typeof parsed.cid !== 'string' ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      !Array.isArray(parsed.ch) ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function generateApiKey(environment: 'development' | 'production'): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const prefix = environment === 'production' ? 'inc_live_' : 'inc_dev_';
  const token = crypto.randomBytes(24).toString('hex');
  const rawKey = `${prefix}${token}`;
  return {
    rawKey,
    keyPrefix: `${prefix}${token.slice(0, 8)}...`,
    keyHash: hashApiKey(rawKey),
  };
}

export function generateLicenseKey(tier: string): string {
  const cleanTier = tier.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'STD';
  const seg1 = crypto.randomBytes(3).toString('hex').toUpperCase();
  const seg2 = crypto.randomBytes(3).toString('hex').toUpperCase();
  const seg3 = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `INC-${cleanTier}-${seg1}-${seg2}-${seg3}`;
}

export interface OfflineEntitlementPayload {
  lic: string;
  cid: number;
  aid: number;
  tier: string;
  platforms: string[];
  deviceLimit: number;
  entitlementHash?: string;
  iat: number;
  exp: number;
}

export function computeEntitlementFingerprint(params: {
  licenseKey: string;
  companyId: number;
  appId: number;
  tier: string;
  status: string;
  allowedPlatforms: string[];
  deviceLimit: number;
  apiLimitMonthly: number;
  authLimitMonthly: number;
  enrollmentLimitMonthly: number;
  appLimit: number;
  gpsAccess: boolean;
  livenessAccess: boolean;
  duplicateDetectionEnabled: boolean;
  voiceInstructionsEnabled: boolean;
  transferCount: number;
  maxTransferCount: number;
  expiresAt?: Date | string | null;
  lastTransferredAt?: Date | string | null;
  subscriptionId?: number | null;
  subscriptionPlanId?: number | null;
  subscriptionUpdatedAt?: Date | string | null;
}): string {
  const canonical = {
    licenseKey: params.licenseKey,
    companyId: params.companyId,
    appId: params.appId,
    tier: params.tier,
    status: params.status,
    allowedPlatforms: [...params.allowedPlatforms].map(String).sort(),
    deviceLimit: params.deviceLimit,
    apiLimitMonthly: params.apiLimitMonthly,
    authLimitMonthly: params.authLimitMonthly,
    enrollmentLimitMonthly: params.enrollmentLimitMonthly,
    appLimit: params.appLimit,
    gpsAccess: Boolean(params.gpsAccess),
    livenessAccess: Boolean(params.livenessAccess),
    duplicateDetectionEnabled: Boolean(params.duplicateDetectionEnabled),
    voiceInstructionsEnabled: Boolean(params.voiceInstructionsEnabled),
    transferCount: params.transferCount,
    maxTransferCount: params.maxTransferCount,
    expiresAt: params.expiresAt ? new Date(params.expiresAt).toISOString() : null,
    lastTransferredAt: params.lastTransferredAt ? new Date(params.lastTransferredAt).toISOString() : null,
    subscriptionId: params.subscriptionId ?? null,
    subscriptionPlanId: params.subscriptionPlanId ?? null,
    subscriptionUpdatedAt: params.subscriptionUpdatedAt
      ? new Date(params.subscriptionUpdatedAt).toISOString()
      : null,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
}

export function signOfflineEntitlement(payload: OfflineEntitlementPayload): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'INC-ENT' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${headerB64}.${bodyB64}`;
  const sig = crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyOfflineEntitlement(token: string): OfflineEntitlementPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;
  const data = `${headerB64}.${bodyB64}`;
  const expectedSig = crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(data)
    .digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as OfflineEntitlementPayload;
    if (!parsed.exp || Date.now() / 1000 > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function createTotpSetup(email: string): Promise<{
  secretBase32: string;
  otpauthUrl: string;
  qrDataUrl: string;
}> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'INCORRUPT FaceAuth',
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  const otpauthUrl = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });
  return {
    secretBase32: secret.base32,
    otpauthUrl,
    qrDataUrl,
  };
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  const sanitized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(sanitized)) return false;
  const totp = new OTPAuth.TOTP({
    issuer: 'INCORRUPT FaceAuth',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  const delta = totp.validate({ token: sanitized, window: 1 });
  return delta !== null;
}
