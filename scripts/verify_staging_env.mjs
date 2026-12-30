/**
 * Read-only Staging Environment Safety Checker.
 * Validates a staging env file WITHOUT printing any secret values.
 * Blocks accidental production Supabase refs or Razorpay LIVE credentials.
 *
 * Usage: node scripts/verify_staging_env.mjs [path-to-env-file]
 */
import fs from 'node:fs';
import path from 'node:path';

const PROD_SUPABASE_REF = 'zktbvxkgupuqgunryvqg';
const targetFile = process.argv[2] || '.env.staging';
const fullPath = path.resolve(process.cwd(), targetFile);

if (!fs.existsSync(fullPath)) {
  console.error(`FAIL: File not found: ${targetFile}`);
  process.exit(1);
}

const env = {};
for (const line of fs.readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx === -1) continue;
  const key = trimmed.slice(0, idx).trim();
  const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
  env[key] = val;
}

const errors = [];
const checks = [];

// 1. Block production Supabase project reference anywhere
for (const k of ['DATABASE_URL', 'DIRECT_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL']) {
  const v = env[k] || '';
  if (!v || v.includes('<')) {
    errors.push(`${k}: missing or still contains <PLACEHOLDER>.`);
  } else if (v.includes(PROD_SUPABASE_REF)) {
    errors.push(`CRITICAL: ${k} references PRODUCTION project (${PROD_SUPABASE_REF})!`);
  } else {
    checks.push(`${k}: isolated from production ref.`);
  }
}

// 2. Razorpay TEST-only guard
if ((env.RAZORPAY_MODE || '').toLowerCase() !== 'test') {
  errors.push('RAZORPAY_MODE must be "test" for staging.');
}
if ((env.ALLOW_LIVE_PAYMENTS || '').toLowerCase() !== 'false') {
  errors.push('ALLOW_LIVE_PAYMENTS must be "false" for staging.');
}
for (const k of ['RAZORPAY_KEY_ID', 'NEXT_PUBLIC_RAZORPAY_KEY_ID']) {
  const v = env[k] || '';
  if (v.startsWith('rzp_live_')) {
    errors.push(`CRITICAL: ${k} uses a LIVE Razorpay key!`);
  } else if (!v.startsWith('rzp_test_') || v.includes('<')) {
    errors.push(`${k}: must be a valid rzp_test_* key.`);
  }
}
if (env.RAZORPAY_KEY_ID && env.NEXT_PUBLIC_RAZORPAY_KEY_ID && env.RAZORPAY_KEY_ID !== env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
  errors.push('RAZORPAY_KEY_ID and NEXT_PUBLIC_RAZORPAY_KEY_ID do not match.');
}

// 3. Required secrets length check (never prints values)
for (const k of ['SESSION_SECRET', 'MFA_ENCRYPTION_KEY', 'CRON_SECRET']) {
  const v = env[k] || '';
  if (!v || v.includes('<') || v.length < 32) {
    errors.push(`${k}: must be configured with at least 32 characters.`);
  } else {
    checks.push(`${k}: present (length >= 32).`);
  }
}

// 4. App URL HTTPS check
for (const k of ['APP_URL', 'NEXT_PUBLIC_APP_URL']) {
  const v = env[k] || '';
  if (!v.startsWith('https://') || v.includes('<') || v.includes('localhost')) {
    errors.push(`${k}: must be a valid staging HTTPS URL (non-localhost).`);
  }
}

if (errors.length > 0) {
  console.error('STAGING ENV CHECK FAILED:');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log('STAGING ENV CHECK PASSED:');
for (const c of checks) console.log('  - ' + c);
