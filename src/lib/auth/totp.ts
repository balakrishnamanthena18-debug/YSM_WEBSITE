import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

function resolveFallbackSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production';
  const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
  if (isProduction && !isBuildPhase) {
    if (!secret || secret.length < 32) {
      throw new Error(
        'SECURITY MISCONFIGURATION: MFA_ENCRYPTION_KEY or SESSION_SECRET (>= 32 chars) must be configured in production.'
      );
    }
    return secret;
  }
  return secret || 'LOCAL_DEV_ONLY_SESSION_SECRET_DO_NOT_USE_IN_PRODUCTION_32CHARS!';
}

/**
 * Derive a 32-byte AES-256-GCM encryption key for TOTP secrets at rest.
 * Uses MFA_ENCRYPTION_KEY if explicitly configured, or derives an isolated
 * subkey via HKDF-SHA256 from the validated SESSION_SECRET.
 */
function getMfaEncryptionKey(): Buffer {
  const explicitKey = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (explicitKey) {
    if (explicitKey.length >= 32) {
      return crypto.createHash('sha256').update(explicitKey, 'utf8').digest();
    }
    throw new Error('SECURITY MISCONFIGURATION: MFA_ENCRYPTION_KEY must be at least 32 characters.');
  }

  const masterSecret = resolveFallbackSessionSecret();
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(masterSecret, 'utf8'),
      Buffer.from('ysm-infotech-lms-mfa-salt', 'utf8'),
      Buffer.from('totp-secret-encryption-v1', 'utf8'),
      32
    )
  );
}

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generate a 160-bit cryptographically secure Base32 TOTP secret.
 */
export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function buildOtpAuthUri(params: {
  issuer?: string;
  accountName: string;
  secret: string;
}): string {
  const issuer = params.issuer || 'YSM Infotech LMS';
  const label = encodeURIComponent(`${issuer}:${params.accountName}`);
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function encryptTotpSecret(plainSecret: string): string {
  const key = getMfaEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(encryptedPayload: string): string {
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted TOTP payload format.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getMfaEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Compute RFC 6238 TOTP code for a specific 30-second time step.
 */
export function generateTotpAtStep(secret: string, step: number): string {
  const key = decodeBase32(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return otp.toString().padStart(TOTP_DIGITS, '0');
}

/**
 * Constant-time TOTP verification with replay protection.
 * Returns { valid: true, step } only when code matches within ±window steps
 * AND step > lastUsedStep.
 */
export function verifyTotpCode(
  secret: string,
  submittedCode: string,
  options?: {
    nowMs?: number;
    lastUsedStep?: number | null;
    window?: number;
  }
): { valid: boolean; step?: number; replayed?: boolean } {
  const normalized = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const window = options?.window ?? 1;
  const submittedBuf = Buffer.from(normalized, 'utf8');

  let matchedStep: number | null = null;
  for (let delta = -window; delta <= window; delta++) {
    const candidateStep = currentStep + delta;
    if (candidateStep < 0) continue;
    const expected = generateTotpAtStep(secret, candidateStep);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      submittedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(submittedBuf, expectedBuf)
    ) {
      matchedStep = candidateStep;
    }
  }

  if (matchedStep === null) {
    return { valid: false };
  }

  if (
    typeof options?.lastUsedStep === 'number' &&
    matchedStep <= options.lastUsedStep
  ) {
    return { valid: false, replayed: true };
  }

  return { valid: true, step: matchedStep };
}

/**
 * Generate N single-use recovery codes formatted as XXXX-XXXX.
 */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(userId: string, code: string): string {
  const normalized = normalizeRecoveryCode(code);
  return crypto.createHash('sha256').update(`${userId}:${normalized}`).digest('hex');
}
