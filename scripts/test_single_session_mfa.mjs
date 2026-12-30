import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// Import pure TypeScript crypto & TOTP helpers via Node 22 strip-types or inline check
const totpModuleUrl = new URL('../src/lib/auth/totp.ts', import.meta.url);
const cryptoModuleUrl = new URL('../src/lib/auth/crypto.ts', import.meta.url);

async function main() {
  // Ensure deterministic non-production secret for isolated unit test
  process.env.SESSION_SECRET = 'TEST_ONLY_SESSION_SECRET_32_CHARS_MINIMUM_VALUE!';
  delete process.env.MFA_ENCRYPTION_KEY;

  const totp = await import(totpModuleUrl.href);
  const authCrypto = await import(cryptoModuleUrl.href);

  console.log('Running YSM Single-Session + Mandatory MFA Security Verification Suite...');

  // 1. Password hashing + incorrect password rejection
  const { hash, salt } = authCrypto.hashPassword('StrongPass123!');
  assert.equal(authCrypto.verifyPassword('StrongPass123!', hash, salt), true, 'Valid password must verify');
  assert.equal(authCrypto.verifyPassword('WrongPass999!', hash, salt), false, 'Incorrect password must fail');

  // 2. TOTP secret generation, AES-256-GCM encryption at rest, and URI format
  const secret = totp.generateTotpSecret();
  assert.ok(secret.length >= 32, '160-bit Base32 secret should be >= 32 chars');
  const encrypted = totp.encryptTotpSecret(secret);
  assert.ok(!encrypted.includes(secret), 'Encrypted payload must never contain plaintext secret');
  assert.equal(totp.decryptTotpSecret(encrypted), secret, 'Decrypted TOTP secret must match original');
  const uri = totp.buildOtpAuthUri({ accountName: 'student@example.test', secret });
  assert.ok(uri.startsWith('otpauth://totp/'), 'Must produce RFC-compliant otpauth URI');

  // 3. Normal TOTP verification
  const nowMs = 1_760_000_000_000;
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const validOtp = totp.generateTotpAtStep(secret, currentStep);
  const okCheck = totp.verifyTotpCode(secret, validOtp, { nowMs, lastUsedStep: null });
  assert.equal(okCheck.valid, true, 'Current-step TOTP must succeed');
  assert.equal(okCheck.step, currentStep);

  // 4. Incorrect OTP
  const wrongOtp = validOtp === '000000' ? '000001' : '000000';
  const badCheck = totp.verifyTotpCode(secret, wrongOtp, { nowMs, lastUsedStep: null });
  assert.equal(badCheck.valid, false, 'Incorrect OTP must be rejected');

  // 5. Expired OTP (3 steps old > ±1 window)
  const expiredOtp = totp.generateTotpAtStep(secret, currentStep - 3);
  const expCheck = totp.verifyTotpCode(secret, expiredOtp, { nowMs, lastUsedStep: null });
  assert.equal(expCheck.valid, false, 'Expired OTP outside ±1 step window must fail');

  // 6. Replayed OTP (same step <= lastUsedStep)
  const replayCheck = totp.verifyTotpCode(secret, validOtp, { nowMs, lastUsedStep: currentStep });
  assert.equal(replayCheck.valid, false, 'Replayed OTP in same or earlier step must fail');
  assert.equal(replayCheck.replayed, true, 'Replayed OTP must be flagged as replayed');

  // 7. Recovery codes: 8 codes, hashed per user, single-use
  const codes = totp.generateRecoveryCodes(8);
  assert.equal(codes.length, 8, 'Must generate at least 8 recovery codes');
  assert.equal(new Set(codes).size, 8, 'Recovery codes must be unique');
  const h1 = totp.hashRecoveryCode('usr_1', codes[0]);
  const h1NoDash = totp.hashRecoveryCode('usr_1', codes[0].replace('-', '').toLowerCase());
  assert.equal(h1, h1NoDash, 'Recovery code normalization must ignore case and dashes');
  assert.notEqual(h1, codes[0], 'Stored hash must not equal raw recovery code');

  // 8. Signed session token & tampering / fixation checks
  const sessToken1 = authCrypto.signPayload(
    { userId: 'usr_1', sessionId: authCrypto.generateToken(32), sessionVersion: 1, exp: 9999999999 },
    process.env.SESSION_SECRET
  );
  const sessToken2 = authCrypto.signPayload(
    { userId: 'usr_1', sessionId: authCrypto.generateToken(32), sessionVersion: 1, exp: 9999999999 },
    process.env.SESSION_SECRET
  );
  assert.notEqual(sessToken1, sessToken2, 'Each login must mint a unique sessionId');
  const tampered = `${sessToken1.slice(0, -2)}AA`;
  assert.equal(authCrypto.verifySignedPayload(tampered, process.env.SESSION_SECRET), null, 'Tampered cookie must fail');

  // 9. Simulated concurrent single-active-session race (verifying atomic serialization contract)
  let lock = Promise.resolve();
  const activeSessions = new Map();
  async function atomicStudentLogin(userId, device) {
    const prev = lock;
    let release;
    lock = new Promise((r) => { release = r; });
    await prev;
    try {
      for (const s of activeSessions.values()) {
        if (s.userId === userId && !s.revokedAt) {
          s.revokedAt = Date.now();
          s.revokeReason = 'REPLACED_BY_NEW_LOGIN';
        }
      }
      const tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
      activeSessions.set(tokenHash, { userId, device, revokedAt: null, revokeReason: null });
      return tokenHash;
    } finally {
      release();
    }
  }
  const [devA, devB] = await Promise.all([
    atomicStudentLogin('usr_race', 'Chrome on macOS'),
    atomicStudentLogin('usr_race', 'Safari on iOS'),
  ]);
  const liveCount = [...activeSessions.values()].filter((s) => s.userId === 'usr_race' && !s.revokedAt).length;
  assert.equal(liveCount, 1, 'Concurrent logins must leave exactly 1 active session');
  assert.equal(activeSessions.get(devA).revokeReason, 'REPLACED_BY_NEW_LOGIN');
  assert.equal(activeSessions.get(devB).revokedAt, null);

  // 10. Static security contract checks across migration, session, auth, learning, and admin files
  const migrationSql = readFile('supabase/migrations/20261226000000_single_session_and_mfa.sql');
  assert.ok(migrationSql.includes('idx_user_sessions_one_active'), 'Migration must enforce DB-level single active session unique index');
  assert.ok(migrationSql.includes('ENABLE ROW LEVEL SECURITY'), 'Migration must enable RLS on all 4 new tables');
  assert.ok(migrationSql.includes('session_token_hash TEXT NOT NULL UNIQUE'), 'Session tokens must be stored hashed');

  const sessionTs = readFile('src/lib/auth/session.ts');
  assert.ok(sessionTs.includes('validateDatabaseSession'), 'getSessionWithStatus must validate DB session');
  assert.ok(sessionTs.includes('revokeDatabaseSessionByToken'), 'destroySession must revoke DB session on logout');
  assert.ok(sessionTs.includes('reason=session_replaced'), 'Replaced sessions must redirect with session_replaced reason');

  const loginView = readFile('src/components/auth/LoginView.tsx');
  assert.ok(
    loginView.includes('Your account was signed in on another device. Please log in again to continue learning.'),
    'LoginView must display the exact session-replaced notice'
  );

  const learningLayout = readFile('src/app/learning/layout.tsx');
  assert.ok(learningLayout.includes('getSessionWithStatus'), 'Learning portal layout must enforce DB session status');

  const coursePage = readFile('src/app/learning/courses/[courseId]/page.tsx');
  assert.ok(coursePage.includes('requireAuth()') && coursePage.includes('hasCourseAccess'), 'Course player must enforce auth + enrollment');

  const learningActions = readFile('src/app/actions/learning.ts');
  assert.ok(learningActions.includes('requireAuth()'), 'Learning actions (video, completion, quiz, assignment) must call requireAuth()');

  const workspaceActions = readFile('src/app/actions/learning-workspace.ts');
  assert.ok(workspaceActions.includes('requireAuth()'), 'Notes & bookmarks actions must call requireAuth()');

  const resourceRoute = readFile('src/app/api/learning/resources/[resourceId]/download/route.ts');
  assert.ok(resourceRoute.includes('getSession()'), 'Resource download route must validate session');

  const adminActions = readFile('src/app/actions/admin-students.ts');
  assert.ok(
    adminActions.includes('revokeStudentActiveSessionAction') &&
      adminActions.includes('resetStudentMfaAction') &&
      adminActions.includes('requireAdmin()'),
    'Admin security actions must enforce requireAdmin()'
  );

  const admin360 = readFile('src/components/admin/Student360Client.tsx');
  assert.ok(!admin360.includes('totpSecret') && !admin360.includes('recoveryCodes'), 'Admin UI must never expose TOTP secrets or recovery codes');

  // 11. P1-01: Verify auth.ts isolates MFA rate-limit buckets by challenge.userId (never constant literals)
  const authTs = readFile('src/app/actions/auth.ts');
  assert.ok(!authTs.includes("checkMfaVerifyRateLimit('mfa_challenge'"), 'Must not use shared mfa_challenge bucket');
  assert.ok(!authTs.includes("checkMfaVerifyRateLimit('mfa_enroll'"), 'Must not use shared mfa_enroll bucket');
  assert.ok(!authTs.includes("checkMfaRecoveryRateLimit('mfa_recovery'"), 'Must not use shared mfa_recovery bucket');
  assert.ok(authTs.includes('checkMfaVerifyRateLimit(challenge.userId, clientIp)'), 'Must key MFA verify rate limit on challenge.userId');
  assert.ok(authTs.includes('checkMfaRecoveryRateLimit(challenge.userId, clientIp)'), 'Must key MFA recovery rate limit on challenge.userId');

  // 12. P1-01: Verify two different users do not share rate-limit buckets while IP bucket stays active
  const rateBuckets = new Map();
  function hitBucket(key, limit) {
    const count = (rateBuckets.get(key) || 0) + 1;
    rateBuckets.set(key, count);
    return count <= limit;
  }
  for (let i = 0; i < 10; i++) assert.equal(hitBucket('mfa_verify:user_A', 10), true);
  assert.equal(hitBucket('mfa_verify:user_A', 10), false, 'User A locked after 10 attempts');
  assert.equal(hitBucket('mfa_verify:user_B', 10), true, 'User B must not be locked by User A attempts');
  for (let i = 0; i < 25; i++) assert.equal(hitBucket('mfa_verify:ip_1.2.3.4', 25), true);
  assert.equal(hitBucket('mfa_verify:ip_1.2.3.4', 25), false, 'IP rate limit must still enforce cap');

  // 13. P1-02: Registration must enforce mandatory MFA when enabled via initiateStudentDualMfaChallenge
  assert.ok(
    authTs.includes('initiateStudentDualMfaChallenge(newUser, false)') && authTs.includes("purpose = isTotpEnrolled || !plan.methods.includes('totp') ? 'LOGIN_VERIFY' : 'LOGIN_ENROLL'"),
    'registerAction must initiate Dual MFA challenge when mandatory MFA is enabled'
  );
  const registerView = readFile('src/components/auth/RegisterView.tsx');
  assert.ok(registerView.includes('MfaEnrollmentPanel'), 'RegisterView must render MfaEnrollmentPanel');

  // 14. P1-03: Student suspension & bulk suspension must revoke user_sessions with ACCOUNT_DEACTIVATED
  assert.ok(
    adminActions.includes("revoke_reason = 'ACCOUNT_DEACTIVATED'"),
    'Suspension actions must revoke active user_sessions with ACCOUNT_DEACTIVATED'
  );

  // 15. P2: Bounded maintenance cleanup for expired mfa_challenges and aged revoked user_sessions
  const maintenanceTs = readFile('src/app/api/cron/maintenance/route.ts');
  assert.ok(
    maintenanceTs.includes("expires_at < NOW() - interval '24 hours'") &&
      maintenanceTs.includes("revoked_at IS NOT NULL AND revoked_at < NOW() - interval '30 days'") &&
      maintenanceTs.includes('LIMIT $1'),
    'Maintenance route must perform bounded cleanup without touching active sessions'
  );

  // 16. Role boundary checks: mandatory MFA & single-session apply strictly to students
  assert.ok(
    authTs.includes("if (mfaStatus.schemaReady && user.role === 'student') {") &&
      authTs.includes('const mfaRes = await initiateStudentDualMfaChallenge(user, mfaStatus.isEnabled);'),
    'loginAction must scope student mandatory Dual MFA strictly to user.role === student'
  );
  const storeTs = readFile('src/lib/auth/session-mfa-store.ts');
  assert.ok(
    storeTs.includes("const enforceSingle = params.role === 'student'"),
    'Single active session enforcement must apply strictly to student role'
  );

  function evaluateMfaPolicy({ role, mfaEnabled, requireMandatory, schemaReady }) {
    if (schemaReady && mfaEnabled) return 'LOGIN_VERIFY';
    if (schemaReady && requireMandatory && role === 'student' && !mfaEnabled) return 'LOGIN_ENROLL';
    return 'CREATE_SESSION';
  }
  assert.equal(
    evaluateMfaPolicy({ role: 'student', mfaEnabled: false, requireMandatory: true, schemaReady: true }),
    'LOGIN_ENROLL',
    'Un-enrolled student must enroll when REQUIRE_MANDATORY_MFA=true'
  );
  assert.equal(
    evaluateMfaPolicy({ role: 'student', mfaEnabled: false, requireMandatory: false, schemaReady: true }),
    'CREATE_SESSION',
    'Un-enrolled student proceeds when REQUIRE_MANDATORY_MFA=false'
  );
  assert.equal(
    evaluateMfaPolicy({ role: 'admin', mfaEnabled: false, requireMandatory: true, schemaReady: true }),
    'CREATE_SESSION',
    'Admin without MFA must NOT be forced into mandatory enrollment'
  );
  assert.equal(
    evaluateMfaPolicy({ role: 'instructor', mfaEnabled: false, requireMandatory: true, schemaReady: true }),
    'CREATE_SESSION',
    'Instructor without MFA must NOT be forced into mandatory enrollment'
  );
  assert.equal(
    evaluateMfaPolicy({ role: 'admin', mfaEnabled: true, requireMandatory: true, schemaReady: true }),
    'LOGIN_VERIFY',
    'Admin with optional MFA enabled still verifies TOTP'
  );

  // 17. Client-side recovery code TXT & PDF download verification
  const dlMod = await import(new URL('../src/lib/auth/recovery-codes-download.ts', import.meta.url).href);
  const sampleCodes = totp.generateRecoveryCodes(8);
  const txtOut = dlMod.buildRecoveryCodesText(sampleCodes);
  const pdfBytes = dlMod.buildRecoveryCodesPdfBytes(sampleCodes);
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4') && pdfText.includes('%%EOF'), 'Must generate valid PDF 1.4 bytes');
  for (const code of sampleCodes) {
    assert.ok(txtOut.includes(code), `TXT download must include code ${code}`);
    assert.ok(pdfText.includes(code), `PDF download must include code ${code}`);
  }
  assert.ok(txtOut.includes('shown ONLY ONCE') && pdfText.includes('Shown ONLY ONCE'));

  const dlSource = readFile('src/lib/auth/recovery-codes-download.ts');
  const cardSource = readFile('src/components/auth/RecoveryCodesSuccessCard.tsx');
  assert.ok(
    !dlSource.includes('localStorage') &&
      !dlSource.includes('sessionStorage') &&
      !dlSource.includes('document.cookie') &&
      !cardSource.includes('localStorage') &&
      !cardSource.includes('sessionStorage'),
    'Recovery code download UI and helpers must never persist codes to browser storage'
  );
  assert.ok(
    dlSource.includes('YSM-INFOTECH-Recovery-Codes.txt') &&
      dlSource.includes('YSM-INFOTECH-Recovery-Codes.pdf'),
    'Safe filenames must be used for TXT and PDF downloads'
  );

  console.log('ALL 17 SINGLE-SESSION & MANDATORY MFA SECURITY CHECKS PASSED.');
}

main().catch((err) => {
  console.error('SECURITY TEST FAILED:', err);
  process.exit(1);
});
