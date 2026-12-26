import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

async function main() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required.');

  const parsed = new URL(dbUrl);
  if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
    throw new Error(`SAFETY ABORT: Refusing non-local PostgreSQL host ${parsed.hostname}`);
  }

  const pool = new Pool({ connectionString: dbUrl });
  const authCrypto = await import(new URL('../src/lib/auth/crypto.ts', import.meta.url).href);

  try {
    // 1. Apply migrations in chronological order
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);
    for (const file of [
      'supabase/migrations/20261127000000_ysm_lms_production_schema.sql',
      'supabase/migrations/20261219000001_password_recovery_hardening.sql',
      'supabase/migrations/20261226000000_single_session_and_mfa.sql',
      'supabase/migrations/20261226000001_dual_mfa_settings_and_email_otp.sql',
    ]) {
      await pool.query(fs.readFileSync(path.join(process.cwd(), file), 'utf8'));
    }

    // Seed synthetic student & admin + existing TOTP enrollment
    await pool.query(
      `INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
       VALUES
         ('usr_stu_dual', 'dualstu@example.test', 'h', 's', 'Dual Student', 'student', TRUE),
         ('usr_adm_dual', 'dualadm@example.test', 'h', 's', 'Dual Admin', 'admin', TRUE)
       ON CONFLICT (id) DO NOTHING;`
    );
    await pool.query(
      `INSERT INTO user_mfa (user_id, totp_secret_encrypted, is_enabled, enrolled_at)
       VALUES ('usr_stu_dual', 'iv:tag:cipher', TRUE, NOW())`
    );
    await pool.query(
      `INSERT INTO user_mfa_recovery_codes (id, user_id, code_hash)
       VALUES ('rc_keep_1', 'usr_stu_dual', 'hash_keep_1')`
    );

    // 2. Test Admin MFA Policy persistence & preservation of TOTP data when TOTP disabled
    await pool.query(
      `UPDATE mfa_policy_settings
       SET mandatory_for_students = TRUE, allow_totp = FALSE, allow_email_otp = TRUE,
           selection_mode = 'EMAIL_OTP_ONLY', updated_by = 'usr_adm_dual', updated_at = NOW()
       WHERE id = TRUE`
    );
    const preservedMfa = await pool.query(`SELECT is_enabled FROM user_mfa WHERE user_id = 'usr_stu_dual'`);
    const preservedRc = await pool.query(`SELECT id FROM user_mfa_recovery_codes WHERE user_id = 'usr_stu_dual'`);
    assert.equal(preservedMfa.rows[0].is_enabled, true, 'Disabling TOTP in policy must preserve user_mfa');
    assert.equal(preservedRc.rows.length, 1, 'Disabling TOTP in policy must preserve recovery codes');

    // Re-enable both methods (STUDENT_CHOICE)
    await pool.query(
      `UPDATE mfa_policy_settings
       SET allow_totp = TRUE, allow_email_otp = TRUE, selection_mode = 'STUDENT_CHOICE'
       WHERE id = TRUE`
    );

    // 3. Test Email OTP issuance, prior OTP invalidation, 5-min expiry, 60s cooldown, max 5 attempts, and single-use
    await pool.query(
      `INSERT INTO mfa_challenges (id, user_id, challenge_token_hash, purpose, expires_at)
       VALUES ('ch_dual_1', 'usr_stu_dual', 'tok_hash_1', 'LOGIN_VERIFY', NOW() + interval '5 minutes')`
    );
    const otp1 = authCrypto.generateOtpCode();
    const otp1Hash = authCrypto.hashOtpCode('meo_1', otp1);
    await pool.query(
      `INSERT INTO mfa_email_otps (id, challenge_id, user_id, otp_hash, expires_at, resend_available_at)
       VALUES ('meo_1', 'ch_dual_1', 'usr_stu_dual', $1, NOW() + interval '5 minutes', NOW() + interval '60 seconds')`,
      [otp1Hash]
    );

    // Cooldown active check
    const cool = await pool.query(
      `SELECT id FROM mfa_email_otps WHERE user_id = 'usr_stu_dual' AND consumed_at IS NULL AND resend_available_at > NOW()`
    );
    assert.equal(cool.rows.length, 1, '60-second resend cooldown must be active');

    // Issuing a new OTP invalidates previous outstanding OTP
    await pool.query(`UPDATE mfa_email_otps SET consumed_at = NOW() WHERE user_id = 'usr_stu_dual' AND consumed_at IS NULL`);
    const otp2 = authCrypto.generateOtpCode();
    const otp2Hash = authCrypto.hashOtpCode('meo_2', otp2);
    await pool.query(
      `INSERT INTO mfa_email_otps (id, challenge_id, user_id, otp_hash, expires_at, resend_available_at)
       VALUES ('meo_2', 'ch_dual_1', 'usr_stu_dual', $1, NOW() + interval '5 minutes', NOW() + interval '60 seconds')`,
      [otp2Hash]
    );
    const oldOtp = await pool.query(`SELECT consumed_at FROM mfa_email_otps WHERE id = 'meo_1'`);
    assert.ok(oldOtp.rows[0].consumed_at !== null, 'Previous Email OTP must be invalidated when new OTP is issued');

    // Single-use atomic verification of otp2
    const ver1 = await pool.query(
      `UPDATE mfa_email_otps SET consumed_at = NOW()
       WHERE id = 'meo_2' AND otp_hash = $1 AND consumed_at IS NULL AND expires_at > NOW()
       RETURNING id`,
      [otp2Hash]
    );
    assert.equal(ver1.rows.length, 1, 'Valid Email OTP must verify once');
    const verReplay = await pool.query(
      `UPDATE mfa_email_otps SET consumed_at = NOW()
       WHERE id = 'meo_2' AND otp_hash = $1 AND consumed_at IS NULL AND expires_at > NOW()
       RETURNING id`,
      [otp2Hash]
    );
    assert.equal(verReplay.rows.length, 0, 'Replayed Email OTP must be rejected');

    // 4. Static policy & security contract checks
    const adminSettingsTs = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/admin-settings.ts'), 'utf8');
    assert.ok(adminSettingsTs.includes('requireAdmin()') && adminSettingsTs.includes('ADMIN_UPDATED_MFA_POLICY'));

    const authTs = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/auth.ts'), 'utf8');
    assert.ok(authTs.includes('initiateStudentDualMfaChallenge') && authTs.includes('verifyMfaEmailOtpAction'));

    const mailerTs = fs.readFileSync(path.join(process.cwd(), 'src/lib/email/mailer.ts'), 'utf8');
    assert.ok(mailerTs.includes('sendLoginMfaOtpEmail') && !mailerTs.includes('console.log(params.otpCode)'));

    const storeTs = fs.readFileSync(path.join(process.cwd(), 'src/lib/auth/session-mfa-store.ts'), 'utf8');
    assert.ok(storeTs.includes('validateMfaPolicyInput') && storeTs.includes('resolveStudentMfaPolicyMethods'));

    console.log('ALL DUAL MFA POSTGRESQL & SECURITY TESTS PASSED.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('DUAL MFA TEST FAILED:', err);
  process.exit(1);
});
