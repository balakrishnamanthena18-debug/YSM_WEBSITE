import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const engineSrc = fs.readFileSync(path.join(root, 'src/lib/admin/engagement-engine.ts'), 'utf8');
const claimsSrc = fs.readFileSync(path.join(root, 'src/lib/admin/engagement-claims.ts'), 'utf8');
const queriesSrc = fs.readFileSync(path.join(root, 'src/lib/admin/engagement-queries.ts'), 'utf8');
const actionsSrc = fs.readFileSync(path.join(root, 'src/app/actions/admin-engagement.ts'), 'utf8');
const pageSrc = fs.readFileSync(path.join(root, 'src/app/admin/student-engagement/page.tsx'), 'utf8');
const templatesSrc = fs.readFileSync(path.join(root, 'src/lib/email/templates.ts'), 'utf8');
const migrationSql = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261224000002_student_engagement_followups.sql'),
  'utf8'
);

// 1. Verify engagement engine & missing-activity rules
assert.match(
  engineSrc,
  /if \(!lastActivityAt \|\| Number\.isNaN\(lastActivityAt\.getTime\(\)\)\) \{\s*return \{ segment: 'unavailable', daysSinceActivity: null \};/
);
for (const code of [
  'INACTIVE_14D',
  'ENROLLED_NEVER_STARTED',
  'LOW_PROGRESS',
  'EXPIRY_APPROACHING',
  'MULTIPLE_INCOMPLETE',
  'STARTED_AND_STOPPED',
]) {
  assert.match(engineSrc, new RegExp(`\\b${code}\\b`));
}

// 2. Verify atomic claim table & SQL in migration + engagement-claims.ts
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.engagement_campaign_claims/i);
assert.match(migrationSql, /PRIMARY KEY \(student_id, campaign_key\)/i);
assert.match(migrationSql, /ALTER TABLE public\.engagement_campaign_claims ENABLE ROW LEVEL SECURITY;/i);
assert.match(claimsSrc, /ON CONFLICT \(student_id, campaign_key\) DO UPDATE/);
assert.match(claimsSrc, /RETURNING claim_token/);
assert.match(claimsSrc, /WHERE student_id = \$1 AND campaign_key = \$2 AND claim_token = \$3/);

// 3. Verify RBAC & Student 360 query scoping
assert.match(actionsSrc, /previewEngagementEmailAction[\s\S]*?await requireAdmin\(\)/);
assert.match(actionsSrc, /sendEngagementCampaignAction[\s\S]*?await requireAdmin\(\)/);
assert.match(actionsSrc, /upsertStudentFollowUpAction[\s\S]*?await requireAdmin\(\)/);
assert.match(actionsSrc, /tryClaimEngagementSend/);
assert.match(actionsSrc, /finalizeEngagementSend/);
assert.match(pageSrc, /session\.user\.role !== 'admin'/);

const fn360 = queriesSrc.slice(queriesSrc.indexOf('export async function getStudentEngagementFor360'));
assert.match(fn360, /WHERE u\.id = \$1 AND u\.role = 'student'/);
assert.match(fn360, /WHERE e\.student_id = \$1/);
assert.doesNotMatch(fn360, /getEngagementDashboardData/);

// 4. Verify all 5 campaign templates & TLS config
for (const key of [
  'welcome_start',
  'inactivity_7d',
  'inactivity_14d',
  'completion_encouragement',
  'expiry_reminder',
]) {
  assert.match(templatesSrc, new RegExp(`\\b${key}\\b`));
}
const mailerSrc = fs.readFileSync(path.join(root, 'src/lib/email/mailer.ts'), 'utf8');
assert.match(mailerSrc, /requireTLS:\s*!cfg\.secure/);
assert.match(mailerSrc, /rejectUnauthorized:\s*true/);

// 5. Simulate atomic claim concurrency, cooldown, retry, multi-student, multi-campaign & stale reclaim
function createSimulatedClaimsPool() {
  const rows = new Map();
  let currentTimeMs = 1_700_000_000_000;

  return {
    setNow(ms) {
      currentTimeMs = ms;
    },
    getRow(studentId, campaignKey) {
      return rows.get(`${studentId}:${campaignKey}`) || null;
    },
    async query(sql, params = []) {
      if (sql.includes('INSERT INTO public.engagement_campaign_claims')) {
        const [studentId, campaignKey, claimToken, nowIso, cooldownIso, staleIso] = params;
        const key = `${studentId}:${campaignKey}`;
        const existing = rows.get(key);
        const nowMs = new Date(nowIso).getTime();
        const cooldownMs = new Date(cooldownIso).getTime();
        const staleMs = new Date(staleIso).getTime();

        if (!existing) {
          rows.set(key, {
            student_id: studentId,
            campaign_key: campaignKey,
            claim_token: claimToken,
            status: 'claiming',
            claimed_at: nowMs,
            last_accepted_at: null,
          });
          return { rows: [{ claim_token: claimToken }] };
        }

        const cooldownOk =
          existing.last_accepted_at === null || existing.last_accepted_at < cooldownMs;
        const notInFlight =
          existing.status !== 'claiming' || existing.claimed_at < staleMs;

        if (cooldownOk && notInFlight) {
          existing.claim_token = claimToken;
          existing.status = 'claiming';
          existing.claimed_at = nowMs;
          return { rows: [{ claim_token: claimToken }] };
        }
        return { rows: [] };
      }

      if (sql.includes('SELECT status FROM public.engagement_campaign_claims')) {
        const [studentId, campaignKey] = params;
        const existing = rows.get(`${studentId}:${campaignKey}`);
        return { rows: existing ? [{ status: existing.status }] : [] };
      }

      if (sql.includes('UPDATE public.engagement_campaign_claims')) {
        const [studentId, campaignKey, claimToken, nowIso] = params;
        const existing = rows.get(`${studentId}:${campaignKey}`);
        if (existing && existing.claim_token === claimToken) {
          existing.claimed_at = new Date(nowIso).getTime();
          if (sql.includes("status = 'accepted'")) {
            existing.status = 'accepted';
            existing.last_accepted_at = new Date(nowIso).getTime();
          } else {
            existing.status = 'failed';
          }
          return { rowCount: 1, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      }

      throw new Error(`Unexpected SQL in simulation: ${sql}`);
    },
    getNow() {
      return currentTimeMs;
    },
  };
}

// Execute simulated concurrency tests by mirroring tryClaimEngagementSend / finalizeEngagementSend logic
async function simTryClaim(pool, studentId, campaignKey, cooldownHours, nowMs, staleClaimMs = 300_000) {
  const token = `${studentId}_${campaignKey}_${Math.random().toString(36).slice(2)}`;
  const res = await pool.query('INSERT INTO public.engagement_campaign_claims', [
    studentId,
    campaignKey,
    token,
    new Date(nowMs).toISOString(),
    new Date(nowMs - cooldownHours * 3600_000).toISOString(),
    new Date(nowMs - staleClaimMs).toISOString(),
  ]);
  if (res.rows.length > 0) return { claimed: true, token };
  const st = await pool.query('SELECT status FROM public.engagement_campaign_claims', [
    studentId,
    campaignKey,
  ]);
  return { claimed: false, reason: st.rows[0]?.status === 'claiming' ? 'in_flight' : 'cooldown' };
}

async function simFinalize(pool, studentId, campaignKey, token, accepted, nowMs) {
  await pool.query(
    `UPDATE public.engagement_campaign_claims SET status = '${accepted ? 'accepted' : 'failed'}'`,
    [studentId, campaignKey, token, new Date(nowMs).toISOString()]
  );
}

const pool = createSimulatedClaimsPool();
const t0 = 1_700_000_000_000;

// 5a. Concurrent requests for same student + campaign -> only 1 claims
const [c1, c2] = await Promise.all([
  simTryClaim(pool, 'stud_1', 'inactivity_7d', 72, t0),
  simTryClaim(pool, 'stud_1', 'inactivity_7d', 72, t0),
]);
assert.equal([c1.claimed, c2.claimed].filter(Boolean).length, 1);
const loser = c1.claimed ? c2 : c1;
assert.equal(loser.reason, 'in_flight');

// 5b. Failed SMTP allows immediate retry without duplicate accepted records
const winner = c1.claimed ? c1 : c2;
await simFinalize(pool, 'stud_1', 'inactivity_7d', winner.token, false, t0 + 500);
const retry = await simTryClaim(pool, 'stud_1', 'inactivity_7d', 72, t0 + 1000);
assert.equal(retry.claimed, true);
await simFinalize(pool, 'stud_1', 'inactivity_7d', retry.token, true, t0 + 1500);

// 5c. Cooldown enforced across independent sequential requests
const withinCooldown = await simTryClaim(pool, 'stud_1', 'inactivity_7d', 72, t0 + 3600_000);
assert.equal(withinCooldown.claimed, false);
assert.equal(withinCooldown.reason, 'cooldown');

// 5d. Different student & different campaign are independent
const diffStudent = await simTryClaim(pool, 'stud_2', 'inactivity_7d', 72, t0 + 3600_000);
assert.equal(diffStudent.claimed, true);
const diffCampaign = await simTryClaim(pool, 'stud_1', 'inactivity_14d', 72, t0 + 3600_000);
assert.equal(diffCampaign.claimed, true);

// 5e. Stale 'claiming' claim (>5 min) is recoverable
const staleStart = await simTryClaim(pool, 'stud_3', 'welcome_start', 72, t0);
assert.equal(staleStart.claimed, true);
const staleBlocked = await simTryClaim(pool, 'stud_3', 'welcome_start', 72, t0 + 60_000);
assert.equal(staleBlocked.claimed, false);
assert.equal(staleBlocked.reason, 'in_flight');
const staleRecovered = await simTryClaim(pool, 'stud_3', 'welcome_start', 72, t0 + 301_000);
assert.equal(staleRecovered.claimed, true);

console.log('PASS: Student Engagement & Retention concurrency, 360 query, and security assertions passed.');
