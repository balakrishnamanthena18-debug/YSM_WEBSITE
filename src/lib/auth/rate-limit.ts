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

async function evaluateBuckets(
  prefix: 'pwreset' | 'otpverify' | 'contact',
  normalizedEmail: string,
  clientIp: string,
  maxEmail: number,
  maxIp: number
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
      console.error(
        '[RATE LIMIT] Distributed rate limiter unavailable; failing closed:',
        err instanceof Error ? err.message : 'Unknown error'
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
