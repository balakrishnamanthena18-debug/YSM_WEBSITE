import crypto from 'node:crypto';
import {
  consumeDistributedRateLimit,
  isPostgresConfigured,
  isStrictPostgresRuntime,
} from '@/lib/db';

/**
 * Distributed atomic rate limiter for password reset requests.
 * - Uses PostgreSQL (auth_rate_limits) whenever PostgreSQL is configured or in strict runtime.
 * - Fails closed in production/strict runtime if the shared rate limiter is unavailable
 *   (never silently falls back to process-local memory in production).
 * - Uses SHA-256 hashed identifiers so raw emails/IPs are not stored in rate-limit buckets.
 */

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_EMAIL_REQUESTS = 5;
const MAX_IP_REQUESTS = 10;

// Local dev-only in-memory store when PostgreSQL is not configured
const localEmailHits = new Map<string, number[]>();
const localIpHits = new Map<string, number[]>();

function hashBucketIdentifier(namespace: 'email' | 'ip', value: string): string {
  const digest = crypto.createHash('sha256').update(value).digest('hex');
  return `pwreset:${namespace}:${digest}`;
}

function pruneAndRecordLocal(
  store: Map<string, number[]>,
  key: string,
  limit: number,
  now: number
): boolean {
  const cutoff = now - WINDOW_MS;
  const recent = (store.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= limit) {
    store.set(key, recent);
    return false;
  }
  recent.push(now);
  store.set(key, recent);
  return true;
}

export async function checkLoginRateLimit(
  normalizedEmail: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('login', normalizedEmail, clientIp, 10, 25, true);
}

export async function checkRegistrationRateLimit(
  normalizedEmail: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('register', normalizedEmail, clientIp, 5, 10, true);
}

export async function checkPasswordResetRateLimit(
  normalizedEmail: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('pwreset', normalizedEmail, clientIp, MAX_EMAIL_REQUESTS, MAX_IP_REQUESTS);
}

export async function checkOtpVerifyRateLimit(
  normalizedEmail: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('otpverify', normalizedEmail, clientIp, 10, 20);
}

export async function checkContactEnquiryRateLimit(
  normalizedEmail: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('contact', normalizedEmail, clientIp, 5, 10);
}

export async function checkMfaVerifyRateLimit(
  userId: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('mfa_verify', userId, clientIp, 10, 25);
}

export async function checkMfaRecoveryRateLimit(
  userId: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('mfa_recovery', userId, clientIp, 5, 15);
}

export async function checkMfaEmailOtpSendRateLimit(
  userId: string,
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  return await evaluateBuckets('mfa_email_send', userId, clientIp, 5, 15);
}

export async function checkActivationRateLimit(
  clientIp: string
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  // IP-based throttling for student account activation attempts (10 per 15 min per IP)
  return await evaluateBuckets('activation', `ip:${clientIp || 'unknown'}`, clientIp, 10, 10);
}

async function evaluateBuckets(
  prefix:
    | 'login'
    | 'register'
    | 'pwreset'
    | 'otpverify'
    | 'contact'
    | 'mfa_verify'
    | 'mfa_recovery'
    | 'mfa_email_send'
    | 'activation',
  normalizedEmail: string,
  clientIp: string,
  maxEmail: number,
  maxIp: number,
  failOpenOnTransientDbError = false
): Promise<{ allowed: boolean; unavailable?: boolean }> {
  const emailBucket = hashBucketIdentifier('email', `${prefix}:${normalizedEmail}`);
  const ipBucket =
    clientIp && clientIp !== 'unknown'
      ? hashBucketIdentifier('ip', `${prefix}:${clientIp}`)
      : null;

  if (isStrictPostgresRuntime() || isPostgresConfigured()) {
    try {
      const emailRes = await consumeDistributedRateLimit(emailBucket, WINDOW_MS, maxEmail);
      const ipRes = ipBucket
        ? await consumeDistributedRateLimit(ipBucket, WINDOW_MS, maxIp)
        : { allowed: true };

      return { allowed: emailRes.allowed && ipRes.allowed };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message.slice(0, 200) : 'Unknown error';
      if (failOpenOnTransientDbError) {
        console.error(
          JSON.stringify({
            event: 'AUTH_RATE_LIMIT_FAIL_OPEN',
            severity: 'HIGH',
            prefix,
            emailBucket,
            ipBucketPresent: Boolean(ipBucket),
            error: errorMessage,
            timestamp: new Date().toISOString(),
          })
        );
        return { allowed: true, unavailable: true };
      }
      console.error(
        JSON.stringify({
          event: 'AUTH_RATE_LIMIT_FAIL_CLOSED',
          severity: 'MEDIUM',
          prefix,
          emailBucket,
          ipBucketPresent: Boolean(ipBucket),
          error: errorMessage,
          timestamp: new Date().toISOString(),
        })
      );
      return { allowed: false, unavailable: true };
    }
  }

  // Local dev without PostgreSQL only
  const now = Date.now();
  const emailOk = pruneAndRecordLocal(localEmailHits, emailBucket, maxEmail, now);
  const ipOk = ipBucket ? pruneAndRecordLocal(localIpHits, ipBucket, maxIp, now) : true;
  return { allowed: emailOk && ipOk };
}
