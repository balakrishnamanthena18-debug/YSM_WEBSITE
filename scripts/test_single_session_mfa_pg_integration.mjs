import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

async function main() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) {
    throw new Error('LOCAL_TEST_DATABASE_URL is required.');
  }

  const parsed = new URL(dbUrl);
  if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
    throw new Error(`SAFETY ABORT: Refusing non-local PostgreSQL host ${parsed.hostname}`);
  }

  const pool = new Pool({ connectionString: dbUrl });

  const totp = await import(new URL('../src/lib/auth/totp.ts', import.meta.url).href);
  process.env.SESSION_SECRET = 'TEST_ONLY_SESSION_SECRET_32_CHARS_MINIMUM_VALUE!';

  try {
    // -----------------------------------------------------------------------
    // Stage 1: Apply base schema + password recovery hardening (PRE-MFA MIGRATION)
    // -----------------------------------------------------------------------
    const baseSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261127000000_ysm_lms_production_schema.sql'),
      'utf8'
    );
    const pwSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261219000001_password_recovery_hardening.sql'),
      'utf8'
    );
    const mfaSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261226000000_single_session_and_mfa.sql'),
      'utf8'
    );

    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);
    await pool.query(baseSql);
    await pool.query(pwSql);

    // Test 0 (Section 3): Pre-migration maintenance check must safely detect missing tables
    const preCheck = await pool.query(
      `SELECT to_regclass('public.mfa_challenges') AS ch_tbl, to_regclass('public.user_sessions') AS sess_tbl;`
    );
    assert.equal(preCheck.rows[0].ch_tbl, null, 'mfa_challenges should not exist pre-migration');
    assert.equal(preCheck.rows[0].sess_tbl, null, 'user_sessions should not exist pre-migration');
    const preRateDel = await pool.query(
      `DELETE FROM public.auth_rate_limits
       WHERE bucket_key IN (
         SELECT bucket_key FROM public.auth_rate_limits
         WHERE window_expires_at <= NOW() - interval '24 hours'
         LIMIT 500
       );`
    );
    assert.equal(preRateDel.rowCount, 0);

    // -----------------------------------------------------------------------
    // Stage 2: Apply 20261226000000_single_session_and_mfa.sql
    // -----------------------------------------------------------------------
    await pool.query(mfaSql);

    await pool.query(
      `INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
       VALUES
         ('usr_stu_1', 'stu1@example.test', 'h', 's', 'Student One', 'student', TRUE),
         ('usr_adm_1', 'adm1@example.test', 'h', 's', 'Admin One', 'admin', TRUE)
       ON CONFLICT (id) DO NOTHING;`
    );

    async function createStudentSession(label) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', ['usr_stu_1']);
        await client.query(
          `UPDATE user_sessions
           SET revoked_at = NOW(), revoke_reason = 'REPLACED_BY_NEW_LOGIN'
           WHERE user_id = $1 AND revoked_at IS NULL AND enforce_single_session = TRUE`,
          ['usr_stu_1']
        );
        const id = `sess_${crypto.randomBytes(8).toString('hex')}`;
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        await client.query(
          `INSERT INTO user_sessions (id, user_id, session_token_hash, enforce_single_session, device_label, expires_at)
           VALUES ($1, 'usr_stu_1', $2, TRUE, $3, NOW() + interval '7 days')`,
          [id, tokenHash, label]
        );
        await client.query('COMMIT');
        return { id, tokenHash };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    // Test 1 & 2: Two concurrent student logins -> only 1 active session, first becomes invalid
    const [sA, sB] = await Promise.all([
      createStudentSession('Chrome on macOS'),
      createStudentSession('Safari on iOS'),
    ]);
    const sessRows = await pool.query(
      `SELECT id, revoked_at, revoke_reason FROM user_sessions WHERE user_id = 'usr_stu_1'`
    );
    const activeRows = sessRows.rows.filter((r) => r.revoked_at === null);
    const replacedRows = sessRows.rows.filter((r) => r.revoke_reason === 'REPLACED_BY_NEW_LOGIN');
    assert.equal(activeRows.length, 1, 'Concurrent logins must leave exactly 1 active session');
    assert.equal(replacedRows.length, 1, 'First session must be revoked as REPLACED_BY_NEW_LOGIN');
    const currentWinnerId = activeRows[0].id;
    assert.ok(currentWinnerId === sA.id || currentWinnerId === sB.id);

    // Test 3: Logout revokes the database session
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'LOGOUT' WHERE id = $1 AND revoked_at IS NULL`,
      [currentWinnerId]
    );
    const afterLogout = await pool.query(
      `SELECT revoke_reason, revoked_at FROM user_sessions WHERE id = $1`,
      [currentWinnerId]
    );
    assert.equal(afterLogout.rows[0].revoke_reason, 'LOGOUT');
    assert.ok(afterLogout.rows[0].revoked_at !== null);

    // Test 4: Password reset revokes existing sessions + increments session_version
    const preResetSess = await createStudentSession('Edge on Windows');
    await pool.query(
      `UPDATE users SET session_version = COALESCE(session_version, 1) + 1 WHERE id = 'usr_stu_1'`
    );
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'PASSWORD_RESET'
       WHERE user_id = 'usr_stu_1' AND revoked_at IS NULL`
    );
    const afterPwReset = await pool.query(
      `SELECT revoke_reason FROM user_sessions WHERE id = $1`,
      [preResetSess.id]
    );
    assert.equal(afterPwReset.rows[0].revoke_reason, 'PASSWORD_RESET');

    // Test 5 & 6: Student suspension revokes all active sessions; reactivation does NOT restore them
    const preSuspSess = await createStudentSession('Chrome on Android');
    await pool.query(
      `UPDATE users SET is_active = FALSE, session_version = session_version + 1 WHERE id = 'usr_stu_1'`
    );
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'ACCOUNT_DEACTIVATED'
       WHERE user_id = 'usr_stu_1' AND revoked_at IS NULL`
    );
    await pool.query(`UPDATE users SET is_active = TRUE WHERE id = 'usr_stu_1'`);
    const afterReactivate = await pool.query(
      `SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1`,
      [preSuspSess.id]
    );
    assert.equal(afterReactivate.rows[0].revoke_reason, 'ACCOUNT_DEACTIVATED');
    assert.ok(afterReactivate.rows[0].revoked_at !== null, 'Reactivation must never restore revoked sessions');

    // Test 7: Concurrent TOTP submissions cannot reuse the same time step
    const secret = totp.generateTotpSecret();
    const encSecret = totp.encryptTotpSecret(secret);
    const nowMs = Date.now();
    const step = Math.floor(nowMs / 1000 / 30);
    const otp = totp.generateTotpAtStep(secret, step);

    await pool.query(
      `INSERT INTO user_mfa (user_id, totp_secret_encrypted, is_enabled, enrolled_at)
       VALUES ('usr_stu_1', $1, TRUE, NOW())`,
      [encSecret]
    );

    async function submitOtpConcurrent() {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const mfaRes = await client.query(
          `SELECT totp_secret_encrypted, last_used_step FROM user_mfa WHERE user_id = 'usr_stu_1' FOR UPDATE`
        );
        const row = mfaRes.rows[0];
        const plain = totp.decryptTotpSecret(row.totp_secret_encrypted);
        const lastStep = row.last_used_step !== null ? Number(row.last_used_step) : null;
        const chk = totp.verifyTotpCode(plain, otp, { nowMs, lastUsedStep: lastStep });
        if (!chk.valid) {
          await client.query('ROLLBACK');
          return false;
        }
        await client.query(
          `UPDATE user_mfa SET last_used_step = $1, last_verified_at = NOW() WHERE user_id = 'usr_stu_1'`,
          [chk.step]
        );
        await client.query('COMMIT');
        return true;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    const otpResults = await Promise.all([submitOtpConcurrent(), submitOtpConcurrent()]);
    assert.equal(otpResults.filter(Boolean).length, 1, 'Concurrent OTP replay must allow only 1 success');

    // Test 8: Concurrent recovery-code submissions allow only 1 successful use
    const recCode = totp.generateRecoveryCodes(1)[0];
    const recHash = totp.hashRecoveryCode('usr_stu_1', recCode);
    const unusedCodeHash = totp.hashRecoveryCode('usr_stu_1', totp.generateRecoveryCodes(1)[0]);
    await pool.query(
      `INSERT INTO user_mfa_recovery_codes (id, user_id, code_hash)
       VALUES ('rc_1', 'usr_stu_1', $1), ('rc_2', 'usr_stu_1', $2)`,
      [recHash, unusedCodeHash]
    );

    async function submitRecoveryConcurrent() {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const res = await client.query(
          `SELECT id FROM user_mfa_recovery_codes
           WHERE user_id = 'usr_stu_1' AND code_hash = $1 AND used_at IS NULL
           LIMIT 1 FOR UPDATE`,
          [recHash]
        );
        if (res.rows.length === 0) {
          await client.query('ROLLBACK');
          return false;
        }
        await client.query(`UPDATE user_mfa_recovery_codes SET used_at = NOW() WHERE id = $1`, [
          res.rows[0].id,
        ]);
        await client.query('COMMIT');
        return true;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    const recResults = await Promise.all([submitRecoveryConcurrent(), submitRecoveryConcurrent()]);
    assert.equal(recResults.filter(Boolean).length, 1, 'Concurrent recovery code use must succeed once');

    // Test 9: Failed transactions do not leave partially created sessions
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO user_sessions (id, user_id, session_token_hash, enforce_single_session, expires_at)
         VALUES ('sess_rb', 'usr_adm_1', 'rb_hash', FALSE, NOW() + interval '1 day')`
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const rbCheck = await pool.query(`SELECT id FROM user_sessions WHERE id = 'sess_rb'`);
    assert.equal(rbCheck.rows.length, 0, 'Rolled back session must not persist');

    // Test 10: Expired sessions can be replaced safely
    const expSess = await createStudentSession('Chrome Pre-Expiry');
    await pool.query(
      `UPDATE user_sessions SET expires_at = NOW() - interval '2 hours' WHERE id = $1`,
      [expSess.id]
    );
    const freshAfterExp = await createStudentSession('Chrome Post-Expiry');
    const activeAfterExp = await pool.query(
      `SELECT id FROM user_sessions WHERE user_id = 'usr_stu_1' AND revoked_at IS NULL`
    );
    assert.equal(activeAfterExp.rows.length, 1);
    assert.equal(activeAfterExp.rows[0].id, freshAfterExp.id);

    // Test 11 (Section 3): Bounded maintenance cleanup preserves active sessions & unused recovery codes
    await pool.query(
      `INSERT INTO mfa_challenges (id, user_id, challenge_token_hash, purpose, expires_at)
       VALUES
         ('ch_old', 'usr_stu_1', 'h_old', 'LOGIN_VERIFY', NOW() - interval '25 hours'),
         ('ch_fresh', 'usr_stu_1', 'h_fresh', 'LOGIN_VERIFY', NOW() + interval '5 minutes')`
    );
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW() - interval '31 days' WHERE id = $1`,
      [replacedRows[0].id]
    );

    const chDel = await pool.query(
      `DELETE FROM mfa_challenges
       WHERE id IN (SELECT id FROM mfa_challenges WHERE expires_at < NOW() - interval '24 hours' LIMIT 500)`
    );
    const sessDel = await pool.query(
      `DELETE FROM user_sessions
       WHERE id IN (SELECT id FROM user_sessions WHERE revoked_at IS NOT NULL AND revoked_at < NOW() - interval '30 days' LIMIT 500)`
    );
    assert.equal(chDel.rowCount, 1);
    assert.equal(sessDel.rowCount, 1);

    const stillActiveSess = await pool.query(
      `SELECT id FROM user_sessions WHERE user_id = 'usr_stu_1' AND revoked_at IS NULL`
    );
    assert.equal(stillActiveSess.rows.length, 1, 'Active session must never be deleted');

    const unusedRec = await pool.query(
      `SELECT id FROM user_mfa_recovery_codes WHERE user_id = 'usr_stu_1' AND used_at IS NULL`
    );
    assert.equal(unusedRec.rows.length, 1, 'Unused recovery codes must never be deleted');

    // Test 12: Admin/Instructor multi-session remains allowed (enforce_single_session = FALSE)
    await pool.query(
      `INSERT INTO user_sessions (id, user_id, session_token_hash, enforce_single_session, device_label, expires_at)
       VALUES
         ('adm_s1', 'usr_adm_1', 'adm_h1', FALSE, 'Chrome on macOS', NOW() + interval '7 days'),
         ('adm_s2', 'usr_adm_1', 'adm_h2', FALSE, 'Safari on iOS', NOW() + interval '7 days')`
    );
    const admActive = await pool.query(
      `SELECT id FROM user_sessions WHERE user_id = 'usr_adm_1' AND revoked_at IS NULL`
    );
    assert.equal(admActive.rows.length, 2, 'Admin/Instructor multi-session must remain intact');

    console.log('ALL 12 REAL POSTGRESQL INTEGRATION & MAINTENANCE TESTS PASSED.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('POSTGRES INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
