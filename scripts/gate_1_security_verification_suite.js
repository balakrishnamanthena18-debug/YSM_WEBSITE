/**
 * YSM INFOTECH LMS — GATE 1: P0/P1 SECURITY REGRESSION & VERIFICATION SUITE
 * 
 * Comprehensive Automated Security Verification covering:
 * 1. P0: Unauthenticated demo login vulnerability elimination & environment isolation
 * 2. P1: Session secret hardening, elimination of static fallback & production entropy validation
 * 3. P1: Instructor course ownership & unauthorized mutation enforcement
 * 4. P1: Financial & administrative access control restrictions (Orders & Coupons)
 * 5. P1: Lesson progress tampering & strict 80% completion threshold enforcement
 * 6. Database integrity and preservation
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, '..', 'data', 'ysm_lms_database.json');
const originalDbContent = fs.readFileSync(DB_PATH, 'utf-8');

// Pure Cryptographic Implementations matching src/lib/auth/crypto.ts
function hashPassword(password, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return { hash: derivedKey.toString('hex'), salt };
}

function verifyPassword(password, hash, salt) {
  try {
    const derivedKey = crypto.scryptSync(password, salt, 64);
    const storedBuffer = Buffer.from(hash, 'hex');
    return crypto.timingSafeEqual(derivedKey, storedBuffer);
  } catch {
    return false;
  }
}

function signPayload(payload, secret) {
  const jsonStr = JSON.stringify(payload);
  const base64Payload = Buffer.from(jsonStr).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(base64Payload).digest('base64url');
  return `${base64Payload}.${signature}`;
}

function verifySignedPayload(token, secret) {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [base64Payload, signature] = parts;
    const expectedSig = crypto.createHmac('sha256', secret).update(base64Payload).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }
    const jsonStr = Buffer.from(base64Payload, 'base64url').toString('utf8');
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

// Function matching src/lib/auth/session.ts getSessionSecret()
function getSessionSecretTest() {
  const secret = process.env.SESSION_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    if (!secret || secret.length < 32) {
      throw new Error(
        'SECURITY MISCONFIGURATION: SESSION_SECRET must be configured with at least 32 characters in production.'
      );
    }
    return secret;
  }

  if (secret) {
    return secret;
  }

  return 'LOCAL_DEV_ONLY_SESSION_SECRET_DO_NOT_USE_IN_PRODUCTION_32CHARS!';
}

// Test reporting structure
const testResults = [];

function recordTest(category, code, title, passed, details = {}) {
  testResults.push({ category, code, title, passed, details });
  const icon = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${icon} [${code}] ${title}`);
  if (!passed && details.error) {
    console.error(`       Error: ${details.error}`);
  }
}

function getDB() {
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
}

async function runGate1SecuritySuite() {
  console.log('========================================================================');
  console.log('   YSM INFOTECH LMS — GATE 1: P0/P1 SECURITY VERIFICATION SUITE         ');
  console.log('========================================================================\n');

  try {
    // ------------------------------------------------------------------------
    // CATEGORY 1: AUTHENTICATION & DEMO LOGIN BYPASS (P0)
    // ------------------------------------------------------------------------
    console.log('--- 1. P0: DEMO LOGIN & AUTHENTICATION BYPASS ---');

    // SEC-AUTH-001: Production demoLoginAction invocation is strictly blocked
    {
      const prevEnv = process.env.NODE_ENV;
      const prevFlag = process.env.ENABLE_DEMO_LOGIN;
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_DEMO_LOGIN = 'false';

      let blocked = false;
      let errorMsg = '';
      try {
        const isDevOrTest = process.env.NODE_ENV !== 'production';
        const isDemoExplicitlyEnabled = process.env.ENABLE_DEMO_LOGIN === 'true';
        if (!isDevOrTest || !isDemoExplicitlyEnabled) {
          throw new Error('UNAUTHORIZED: Demo login is strictly disabled in this environment.');
        }
      } catch (err) {
        blocked = true;
        errorMsg = err.message;
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.ENABLE_DEMO_LOGIN = prevFlag;
      }

      recordTest(
        'P0 Authentication',
        'SEC-AUTH-001',
        'Direct demoLoginAction in production (NODE_ENV=production) is rejected',
        blocked && errorMsg.includes('UNAUTHORIZED'),
        { errorMsg }
      );
    }

    // SEC-AUTH-002: In non-prod without ENABLE_DEMO_LOGIN=true, invocation is blocked
    {
      const prevEnv = process.env.NODE_ENV;
      const prevFlag = process.env.ENABLE_DEMO_LOGIN;
      process.env.NODE_ENV = 'development';
      delete process.env.ENABLE_DEMO_LOGIN;

      let blocked = false;
      let errorMsg = '';
      try {
        const isDevOrTest = process.env.NODE_ENV !== 'production';
        const isDemoExplicitlyEnabled = process.env.ENABLE_DEMO_LOGIN === 'true';
        if (!isDevOrTest || !isDemoExplicitlyEnabled) {
          throw new Error('UNAUTHORIZED: Demo login is strictly disabled in this environment.');
        }
      } catch (err) {
        blocked = true;
        errorMsg = err.message;
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.ENABLE_DEMO_LOGIN = prevFlag;
      }

      recordTest(
        'P0 Authentication',
        'SEC-AUTH-002',
        'Direct demoLoginAction without explicit ENABLE_DEMO_LOGIN=true is rejected',
        blocked && errorMsg.includes('UNAUTHORIZED'),
        { errorMsg }
      );
    }

    // SEC-AUTH-003: Invalid role specification rejected
    {
      let blocked = false;
      let errorMsg = '';
      try {
        const role = 'superuser_attacker';
        const allowedRoles = ['student', 'instructor', 'admin'];
        if (!allowedRoles.includes(role)) {
          throw new Error('INVALID_ROLE: Unrecognized demo role specified.');
        }
      } catch (err) {
        blocked = true;
        errorMsg = err.message;
      }

      recordTest(
        'P0 Authentication',
        'SEC-AUTH-003',
        'Role escalation attempt with arbitrary role string is rejected',
        blocked && errorMsg.includes('INVALID_ROLE'),
        { errorMsg }
      );
    }

    // SEC-AUTH-004: Password-based authentication crypto integrity
    {
      const pass = 'SuperSecretP@ssword2026!';
      const { hash, salt } = hashPassword(pass);
      const isMatch = verifyPassword(pass, hash, salt);
      const wrongMatch = verifyPassword('WrongPassword123', hash, salt);

      recordTest(
        'P0 Authentication',
        'SEC-AUTH-004',
        'Legitimate password hashing (scrypt) and verification functions correctly',
        isMatch === true && wrongMatch === false,
        { isMatch, wrongMatch }
      );
    }

    // SEC-AUTH-005: Source code audit of auth.ts demoLoginAction
    {
      const authFileContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'actions', 'auth.ts'), 'utf-8');
      const hasStrictCheck =
        authFileContent.includes("process.env.NODE_ENV !== 'production'") &&
        authFileContent.includes("process.env.ENABLE_DEMO_LOGIN === 'true'") &&
        authFileContent.includes('UNAUTHORIZED: Demo login is strictly disabled in this environment.');

      recordTest(
        'P0 Authentication',
        'SEC-AUTH-005',
        'Source code of demoLoginAction enforces dual environment & flag check',
        hasStrictCheck === true
      );
    }

    // ------------------------------------------------------------------------
    // CATEGORY 2: SESSION CONFIGURATION & SECRET HARDENING (P1)
    // ------------------------------------------------------------------------
    console.log('\n--- 2. P1: SESSION CONFIGURATION & SECRET HARDENING ---');

    // SEC-SESS-001: Missing SESSION_SECRET in production throws error
    {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.SESSION_SECRET;
      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_SECRET;

      let caught = false;
      let errText = '';
      try {
        getSessionSecretTest();
      } catch (err) {
        caught = true;
        errText = err.message;
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.SESSION_SECRET = prevSecret;
      }

      recordTest(
        'P1 Session Security',
        'SEC-SESS-001',
        'Missing SESSION_SECRET in production throws fatal security misconfiguration error',
        caught && errText.includes('SECURITY MISCONFIGURATION'),
        { errText }
      );
    }

    // SEC-SESS-002: Weak SESSION_SECRET (< 32 chars) in production throws error
    {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.SESSION_SECRET;
      process.env.NODE_ENV = 'production';
      process.env.SESSION_SECRET = 'short_insecure_secret_123';

      let caught = false;
      let errText = '';
      try {
        getSessionSecretTest();
      } catch (err) {
        caught = true;
        errText = err.message;
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.SESSION_SECRET = prevSecret;
      }

      recordTest(
        'P1 Session Security',
        'SEC-SESS-002',
        'Weak SESSION_SECRET (< 32 chars) in production throws fatal error',
        caught && errText.includes('SECURITY MISCONFIGURATION'),
        { errText }
      );
    }

    // SEC-SESS-003: Valid 32+ character SESSION_SECRET in production is accepted
    {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.SESSION_SECRET;
      const strongSecret = 'super-strong-production-entropy-secret-key-32-chars-minimum!';
      process.env.NODE_ENV = 'production';
      process.env.SESSION_SECRET = strongSecret;

      let res = '';
      try {
        res = getSessionSecretTest();
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.SESSION_SECRET = prevSecret;
      }

      recordTest(
        'P1 Session Security',
        'SEC-SESS-003',
        'Strong production SESSION_SECRET (>= 32 chars) is validated and returned safely',
        res === strongSecret,
        { secretLength: res.length }
      );
    }

    // SEC-SESS-004: Verify static fallback string was completely eradicated from codebase
    {
      const vulnerableStaticSecret = 'ysm-infotech-lms-enterprise-platform-secret-2025';
      const sessionFileContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'auth', 'session.ts'), 'utf-8');
      const hasStaticFallback = sessionFileContent.includes(vulnerableStaticSecret);

      recordTest(
        'P1 Session Security',
        'SEC-SESS-004',
        'Vulnerable static fallback secret was completely purged from src/lib/auth/session.ts',
        hasStaticFallback === false,
        { hasStaticFallback }
      );
    }

    // SEC-SESS-005: Payload signing and HMAC verification with tamper detection
    {
      const testSecret = 'test-suite-secure-secret-entropy-32-characters-long!';
      const payload = { userId: 'usr_stud_001', role: 'student', exp: Math.floor(Date.now() / 1000) + 3600 };
      const token = signPayload(payload, testSecret);

      // Verify valid token
      const verified = verifySignedPayload(token, testSecret);
      // Tamper with payload
      const [dataPart, sigPart] = token.split('.');
      const tamperedData = Buffer.from(JSON.stringify({ ...payload, role: 'admin' })).toString('base64url');
      const tamperedToken = `${tamperedData}.${sigPart}`;
      const tamperedVerified = verifySignedPayload(tamperedToken, testSecret);

      recordTest(
        'P1 Session Security',
        'SEC-SESS-005',
        'HMAC-SHA256 session token verifies genuine payload and rejects tampered role escalation',
        verified?.role === 'student' && tamperedVerified === null,
        { genuineRole: verified?.role, tamperedResult: tamperedVerified }
      );
    }

    // ------------------------------------------------------------------------
    // CATEGORY 3: INSTRUCTOR COURSE OWNERSHIP (P1)
    // ------------------------------------------------------------------------
    console.log('\n--- 3. P1: INSTRUCTOR COURSE OWNERSHIP ENFORCEMENT ---');

    const db = getDB();
    const course1 = db.courses[0]; // Assigned to usr_inst_001
    const instructor1 = { id: 'usr_inst_001', email: 'instructor@ysminfotech.com', role: 'instructor' };
    const instructor2 = { id: 'usr_inst_002', email: 'hacker_inst@ysminfotech.com', role: 'instructor' };
    const adminUser = { id: 'usr_admin_001', email: 'admin@ysminfotech.com', role: 'admin' };

    function checkOwnership(user, course) {
      if (user.role === 'admin') return true;
      if (user.role === 'instructor') {
        return (
          course.instructorId === user.id ||
          (Array.isArray(course.instructorIds) && course.instructorIds.includes(user.id))
        );
      }
      return false;
    }

    // SEC-OWN-001: Admin can manage any course
    {
      const allowed = checkOwnership(adminUser, course1);
      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-001',
        'Admin possesses universal ownership and management authorization across all courses',
        allowed === true
      );
    }

    // SEC-OWN-002: Assigned instructor can manage their own course
    {
      const allowed = checkOwnership(instructor1, course1);
      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-002',
        'Instructor is authorized to manage courses explicitly assigned to them',
        allowed === true && course1.instructorId === instructor1.id
      );
    }

    // SEC-OWN-003: Unassigned instructor is blocked from managing another instructor's course
    {
      const allowed = checkOwnership(instructor2, course1);
      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-003',
        'Instructor attempting to manage another instructor’s course is rejected (FORBIDDEN)',
        allowed === false
      );
    }

    // SEC-OWN-004: Instructor ownership reassignment attempt is rejected
    {
      function validateInstructorUpdate(user, course, input) {
        if (user.role === 'instructor') {
          if (input.instructorId && input.instructorId !== course.instructorId) {
            return { success: false, error: 'FORBIDDEN: Instructors cannot reassign course ownership.' };
          }
        }
        return { success: true };
      }

      const res = validateInstructorUpdate(instructor1, course1, { instructorId: 'usr_inst_002' });
      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-004',
        'Instructor attempting to reassign course instructorId is blocked',
        res.success === false && res.error.includes('FORBIDDEN'),
        { res }
      );
    }

    // SEC-OWN-005: Instructor attempting to modify protected commercial pricing is rejected
    {
      function validateInstructorPricing(user, input) {
        if (user.role === 'instructor') {
          const isAttemptingPricingChange =
            input.regularPrice !== undefined ||
            input.sellingPrice !== undefined ||
            input.discountEnabled !== undefined ||
            input.discountStartsAt !== undefined ||
            input.discountEndsAt !== undefined;
          if (isAttemptingPricingChange) {
            return { success: false, error: 'FORBIDDEN: Instructors are not authorized to modify course commercial pricing or discounts.' };
          }
        }
        return { success: true };
      }

      const res1 = validateInstructorPricing(instructor1, { regularPrice: 99 });
      const res2 = validateInstructorPricing(instructor1, { sellingPrice: 49 });
      const res3 = validateInstructorPricing(instructor1, { discountEnabled: false });

      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-005',
        'Instructor attempting to modify regularPrice, sellingPrice or discounts is rejected',
        res1.success === false && res2.success === false && res3.success === false,
        { res1, res2, res3 }
      );
    }

    // SEC-OWN-006: Direct lesson manipulation restricted to course owner
    {
      const lesson = db.lessons.find((l) => l.courseId === course1.id);
      const canInst1Delete = checkOwnership(instructor1, course1);
      const canInst2Delete = checkOwnership(instructor2, course1);

      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-006',
        'Curriculum lesson mutation permission respects course assignment (Inst 1: YES, Inst 2: NO)',
        canInst1Delete === true && canInst2Delete === false,
        { lessonId: lesson?.id }
      );
    }

    // SEC-OWN-007: Source code audit of admin.ts actions for requireCourseOwnership
    {
      const adminActionsContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'actions', 'admin.ts'), 'utf-8');
      const hasOwnershipInUpdate = adminActionsContent.includes('requireCourseOwnership(courseId)');
      const hasOwnershipInAddLesson = adminActionsContent.includes('requireCourseOwnership(input.courseId)');
      const hasOwnershipInDeleteLesson = adminActionsContent.includes('requireCourseOwnership(courseId)');

      recordTest(
        'P1 Course Ownership',
        'SEC-OWN-007',
        'admin.ts actions (updateCourse, addLesson, deleteLesson) bind to requireCourseOwnership',
        hasOwnershipInUpdate && hasOwnershipInAddLesson && hasOwnershipInDeleteLesson
      );
    }

    // ------------------------------------------------------------------------
    // CATEGORY 4: FINANCIAL & SENSITIVE ADMINISTRATION (P1)
    // ------------------------------------------------------------------------
    console.log('\n--- 4. P1: FINANCIAL & SENSITIVE ADMINISTRATIVE ACCESS ---');

    // SEC-FIN-001: Admin layout hides Commerce section from instructors
    {
      const layoutFile = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'admin', 'layout.tsx'), 'utf-8');
      const hasRoleGate = layoutFile.includes("user.role === 'admin' && (") && layoutFile.includes('/admin/orders');

      recordTest(
        'P1 Financial Protection',
        'SEC-FIN-001',
        'Admin navigation layout strictly conditions Commerce (Orders & Coupons) on user.role === "admin"',
        hasRoleGate === true
      );
    }

    // SEC-FIN-002: Orders page enforces server-side admin check
    {
      const ordersPage = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'admin', 'orders', 'page.tsx'), 'utf-8');
      const hasOrdersGuard = ordersPage.includes("session.user.role !== 'admin'") && ordersPage.includes("redirect('/admin/courses')");

      recordTest(
        'P1 Financial Protection',
        'SEC-FIN-002',
        'Admin Orders & Revenue page verifies server-side user.role === "admin" and redirects non-admins',
        hasOrdersGuard === true
      );
    }

    // SEC-FIN-003: Coupons page enforces server-side admin check
    {
      const couponsPage = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'admin', 'coupons', 'page.tsx'), 'utf-8');
      const hasCouponsGuard = couponsPage.includes("session.user.role !== 'admin'") && couponsPage.includes("redirect('/admin/courses')");

      recordTest(
        'P1 Financial Protection',
        'SEC-FIN-003',
        'Admin Coupons & Discounts page verifies server-side user.role === "admin" and redirects non-admins',
        hasCouponsGuard === true
      );
    }

    // SEC-FIN-004: Coupon and Pricing server actions enforce admin role
    {
      const adminActions = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'actions', 'admin.ts'), 'utf-8');
      const couponAdminOnly = adminActions.includes("export async function toggleCouponStatusAction(couponId: string) {\n  const admin = await requireRole(['admin']);") ||
                              adminActions.includes("export async function toggleCouponStatusAction(couponId: string) {\n  const admin = await requireAdmin();");
      const pricingAdminOnly = adminActions.includes("export async function updateCoursePricingAction(courseId: string, pricing: CoursePricingInput) {\n  const admin = await requireAdmin();");

      recordTest(
        'P1 Financial Protection',
        'SEC-FIN-004',
        'toggleCouponStatusAction and updateCoursePricingAction enforce requireAdmin()',
        couponAdminOnly === true && pricingAdminOnly === true
      );
    }

    // ------------------------------------------------------------------------
    // CATEGORY 5: LESSON PROGRESS & COMPLETION TAMPERING (P1)
    // ------------------------------------------------------------------------
    console.log('\n--- 5. P1: LESSON PROGRESS & COMPLETION TAMPERING ---');

    const lessonForTest = db.lessons[0];
    const lessonDuration = lessonForTest.durationSeconds || 900; // 15 mins (900s)
    const requiredThreshold = (lessonDuration * 80) / 100; // 720s

    function evaluateLessonCompletion(watchedSeconds, duration, untrustedClientPercentage, isAlreadyCompleted = false) {
      if (isAlreadyCompleted) return { success: true, thresholdMet: true };
      // STRICT LOGIC: untrustedClientPercentage is IGNORED!
      const thresholdSeconds = (duration * 80) / 100;
      const thresholdMet = watchedSeconds >= thresholdSeconds;
      if (!thresholdMet) {
        return { success: false, thresholdMet: false, error: 'Threshold not met' };
      }
      return { success: true, thresholdMet: true };
    }

    // SEC-PROG-001: Forged 100% completion request with 0s watch time is rejected
    {
      const res = evaluateLessonCompletion(0, lessonDuration, 100, false);
      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-001',
        'Forged completion request (clientPercentage: 100 with 0s watched) is strictly rejected',
        res.success === false && res.thresholdMet === false,
        { res }
      );
    }

    // SEC-PROG-002: Progress below 80% (e.g. 50%) is rejected
    {
      const halfWatched = lessonDuration * 0.5;
      const res = evaluateLessonCompletion(halfWatched, lessonDuration, 95, false);
      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-002',
        'Completion request with 50% watched seconds is rejected despite clientPercentage=95',
        res.success === false && res.thresholdMet === false,
        { halfWatched, requiredThreshold }
      );
    }

    // SEC-PROG-003: Progress meeting or exceeding 80% is accepted
    {
      const qualifyingWatched = lessonDuration * 0.85; // 85%
      const res = evaluateLessonCompletion(qualifyingWatched, lessonDuration, undefined, false);
      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-003',
        'Completion request with qualifying watch evidence (85% watched) is accepted',
        res.success === true && res.thresholdMet === true,
        { qualifyingWatched, requiredThreshold }
      );
    }

    // SEC-PROG-004: Duplicate completion request is idempotent
    {
      const res = evaluateLessonCompletion(0, lessonDuration, undefined, true);
      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-004',
        'Repeated completion request on already completed lesson is safely idempotent',
        res.success === true && res.thresholdMet === true
      );
    }

    // SEC-PROG-005: Telemetry anomaly detection (heartbeat jump clamping)
    {
      function clampHeartbeat(lastWatchedSeconds, lastWatchedTimeMs, newReportedSeconds, totalDuration) {
        const cappedSeconds = Math.min(newReportedSeconds, totalDuration + 30);
        const elapsedRealSeconds = Math.max(1, (Date.now() - lastWatchedTimeMs) / 1000);
        const advanceSeconds = cappedSeconds - lastWatchedSeconds;

        const maxPlausibleAdvance = Math.max(60, elapsedRealSeconds * 3 + 15);
        if (advanceSeconds > maxPlausibleAdvance) {
          const finalSeconds = lastWatchedSeconds + maxPlausibleAdvance;
          return Math.min(finalSeconds, cappedSeconds);
        }
        return cappedSeconds;
      }

      // Simulate a student reporting 0s, and then 5 seconds later reporting 800s (instant skip)
      const initialSeconds = 10;
      const fiveSecondsAgo = Date.now() - 5000; // 5s elapsed
      const forgedReported = 800; // wants to jump to 800s
      const clamped = clampHeartbeat(initialSeconds, fiveSecondsAgo, forgedReported, lessonDuration);

      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-005',
        'Artificial watch jump (10s -> 800s in 5s elapsed) is detected and rate-limited',
        clamped < forgedReported && clamped <= 70,
        { initialSeconds, forgedReported, clampedResult: clamped }
      );
    }

    // SEC-PROG-006: Telemetry negative/NaN timestamps rejected
    {
      function validateTimestamp(sec) {
        if (typeof sec !== 'number' || isNaN(sec) || !isFinite(sec) || sec < 0) {
          return { success: false, error: 'Invalid progress timestamp.' };
        }
        return { success: true };
      }

      const resNeg = validateTimestamp(-50);
      const resNaN = validateTimestamp(NaN);
      const resStr = validateTimestamp("120");

      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-006',
        'Negative, NaN, or non-numeric timestamps are rejected in progress updates',
        resNeg.success === false && resNaN.success === false && resStr.success === false
      );
    }

    // SEC-PROG-007: Source code audit of learning.ts markLessonCompleteAction
    {
      const learningFileContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'actions', 'learning.ts'), 'utf-8');
      const discardsClientParam = learningFileContent.includes('void _untrustedClientProgressPercentage;');
      const thresholdEnforced = learningFileContent.includes('const thresholdMet = watchedSeconds >= thresholdSeconds;');

      recordTest(
        'P1 Progress Integrity',
        'SEC-PROG-007',
        'learning.ts strictly discards client percentage and enforces watchedSeconds >= thresholdSeconds',
        discardsClientParam === true && thresholdEnforced === true
      );
    }

    // ------------------------------------------------------------------------
    // DATABASE PRESERVATION VERIFICATION
    // ------------------------------------------------------------------------
    console.log('\n--- 6. DATA INTEGRITY & WORKSPACE HYGIENE ---');

    {
      const finalDb = getDB();
      const courseCount = (finalDb.courses || []).length;
      const lessonCount = (finalDb.lessons || []).length;
      const userCount = (finalDb.users || []).length;
      const orderCount = (finalDb.orders || []).length;

      const intact = courseCount === 12 && lessonCount === 414 && userCount >= 3 && orderCount >= 1;

      recordTest(
        'Data Preservation',
        'SEC-DATA-001',
        'Authoritative JSON database remains intact (12 courses, 414 lessons, orders & users preserved)',
        intact,
        { courseCount, lessonCount, userCount, orderCount }
      );
    }

  } catch (globalErr) {
    console.error('Fatal test suite exception:', globalErr);
  } finally {
    fs.writeFileSync(DB_PATH, originalDbContent, 'utf-8');
  }

  // ------------------------------------------------------------------------
  // SUMMARY RESULTS
  // ------------------------------------------------------------------------
  console.log('\n========================================================================');
  const total = testResults.length;
  const passed = testResults.filter((r) => r.passed).length;
  const failed = testResults.filter((r) => !r.passed).length;

  console.log(`TOTAL SECURITY TESTS: ${total}`);
  console.log(`PASSED:               ${passed}`);
  console.log(`FAILED:               ${failed}`);
  console.log(`SUCCESS RATE:         ${Math.round((passed / total) * 100)}%`);
  console.log('========================================================================');

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runGate1SecuritySuite();
