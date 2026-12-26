'use server';

import crypto from 'node:crypto';
import { headers } from 'next/headers';
import { consumeDistributedRateLimit, isPostgresConfigured, isStrictPostgresRuntime } from '@/lib/db';
import {
  verifyPublicCertificate,
  type PublicCertificateVerificationResult,
} from '@/lib/certificates/service';

const VERIFY_WINDOW_MS = 15 * 60 * 1000;
const MAX_VERIFY_PER_IP = 30;
const localVerifyHits = new Map<string, number[]>();

async function checkVerifyRateLimit(clientIp: string): Promise<boolean> {
  const key = `certverify:ip:${crypto.createHash('sha256').update(clientIp).digest('hex')}`;
  if (isStrictPostgresRuntime() || isPostgresConfigured()) {
    try {
      const res = await consumeDistributedRateLimit(key, VERIFY_WINDOW_MS, MAX_VERIFY_PER_IP);
      return res.allowed;
    } catch {
      return !isStrictPostgresRuntime();
    }
  }
  const now = Date.now();
  const recent = (localVerifyHits.get(key) || []).filter((ts) => ts > now - VERIFY_WINDOW_MS);
  if (recent.length >= MAX_VERIFY_PER_IP) return false;
  recent.push(now);
  localVerifyHits.set(key, recent);
  return true;
}

export async function verifyCertificatePublicAction(query: string): Promise<{
  success: boolean;
  rateLimited?: boolean;
  result?: PublicCertificateVerificationResult;
  error?: string;
}> {
  const clean = query.trim();
  if (!clean || clean.length < 4 || clean.length > 64) {
    return {
      success: false,
      error: 'Enter a valid certificate number or verification code.',
    };
  }

  const hdrs = await headers();
  const ip =
    hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    hdrs.get('x-real-ip') ||
    'unknown';

  const allowed = await checkVerifyRateLimit(ip);
  if (!allowed) {
    return {
      success: false,
      rateLimited: true,
      error: 'Too many verification requests. Please try again in a few minutes.',
    };
  }

  const result = await verifyPublicCertificate(clean);
  return { success: true, result };
}
