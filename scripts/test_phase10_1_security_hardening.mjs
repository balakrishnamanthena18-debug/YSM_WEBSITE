import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import ts from 'typescript';
import { sanitizeRedirectPath } from '../src/lib/auth/redirect.ts';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name} -> ${err.message}`);
  }
}

function loadTsModule(relPath, mocks) {
  const fullPath = path.join(process.cwd(), relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = vm.runInNewContext(
    `(function(require, module, exports, process, console) { ${transpiled}\n })`,
    { URL, Date, Buffer, Map, Set, Math, Error, JSON, Promise, setTimeout, clearTimeout }
  );
  const customRequire = (id) => {
    if (id === 'node:crypto') return crypto;
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    throw new Error(`Unexpected require in test harness: ${id}`);
  };
  fn(customRequire, mod, mod.exports, process, console);
  return mod.exports;
}

// --- SEC-10-02: Post-login redirect prefix allowlist ---
await test('1. Redirect allows legitimate student/instructor/admin/checkout/course/verify paths', () => {
  assert.equal(sanitizeRedirectPath('/learning'), '/learning');
  assert.equal(sanitizeRedirectPath('/learning/courses/sql?lesson=1#notes'), '/learning/courses/sql?lesson=1#notes');
  assert.equal(sanitizeRedirectPath('/admin'), '/admin');
  assert.equal(sanitizeRedirectPath('/admin/courses'), '/admin/courses');
  assert.equal(sanitizeRedirectPath('/instructor/students'), '/instructor/students');
  assert.equal(sanitizeRedirectPath('/checkout?course=sql'), '/checkout?course=sql');
  assert.equal(sanitizeRedirectPath('/courses/sql'), '/courses/sql');
  assert.equal(sanitizeRedirectPath('/verify/YSM-CERT-001'), '/verify/YSM-CERT-001');
});

await test('2. Redirect rejects external, protocol-relative, scheme, traversal, and unapproved paths', () => {
  const bad = [
    '',
    '   ',
    'https://evil.example/learning',
    'http://evil.example',
    '//evil.example/learning',
    '/\\evil.example',
    '/learning\\evil',
    'javascript:alert(1)',
    '/learning:alert(1)',
    '/learning/../evil',
    '/learning/%2e%2e/evil',
    '/admin-evil',
    '/learningx',
    '/api/cron/maintenance',
    '/unknown',
    '/learning\r\nX-Injected: 1',
    '/learning/%zz',
  ];
  for (const input of bad) {
    assert.equal(sanitizeRedirectPath(input), null, `Expected null for ${JSON.stringify(input)}`);
  }
});

// --- SEC-10-03: Actual session.ts getSessionSecret() fails closed in prod even with NEXT_PHASE ---
await test('3. getSessionSecret throws in production even when NEXT_PHASE=phase-production-build', () => {
  const sessionMod = loadTsModule('src/lib/auth/session.ts', {
    'next/headers': { cookies: async () => ({}), headers: async () => new Map() },
    'next/navigation': { redirect: () => {} },
    '../db': { findUserById: async () => null },
    './crypto': { generateToken: () => '', signPayload: () => '', verifySignedPayload: () => null },
    './session-mfa-store': {
      createDatabaseSession: async () => ({}),
      revokeDatabaseSessionByToken: async () => {},
      validateDatabaseSession: async () => ({ valid: false }),
    },
  });

  const origNodeEnv = process.env.NODE_ENV;
  const origSecret = process.env.SESSION_SECRET;
  const origPhase = process.env.NEXT_PHASE;
  try {
    process.env.NODE_ENV = 'production';
    process.env.NEXT_PHASE = 'phase-production-build';
    delete process.env.SESSION_SECRET;
    assert.throws(() => sessionMod.getSessionSecret(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = 'short-secret-under-32-chars';
    assert.throws(() => sessionMod.getSessionSecret(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = 'a'.repeat(32);
    assert.equal(sessionMod.getSessionSecret(), 'a'.repeat(32));
  } finally {
    process.env.NODE_ENV = origNodeEnv;
    if (origSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = origSecret;
    if (origPhase === undefined) delete process.env.NEXT_PHASE;
    else process.env.NEXT_PHASE = origPhase;
  }
});

// --- SEC-10-01: Actual rate-limit.ts emits structured JSON alert without raw PII ---
await test('4. Rate limiter emits structured AUTH_RATE_LIMIT_FAIL_OPEN without raw email/IP on DB outage', async () => {
  const rateLimitMod = loadTsModule('src/lib/auth/rate-limit.ts', {
    '@/lib/db': {
      isStrictPostgresRuntime: () => true,
      isPostgresConfigured: () => true,
      consumeDistributedRateLimit: async () => {
        throw new Error('simulated transient DB outage');
      },
    },
  });

  const origError = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const secretEmail = 'audit.secret.user@example.com';
    const secretIp = '203.0.113.42';

    const loginRes = await rateLimitMod.checkLoginRateLimit(secretEmail, secretIp);
    assert.equal(loginRes.allowed, true);
    assert.equal(loginRes.unavailable, true);

    const regRes = await rateLimitMod.checkRegistrationRateLimit(secretEmail, secretIp);
    assert.equal(regRes.allowed, true);
    assert.equal(regRes.unavailable, true);

    const pwRes = await rateLimitMod.checkPasswordResetRateLimit(secretEmail, secretIp);
    assert.equal(pwRes.allowed, false);
    assert.equal(pwRes.unavailable, true);

    assert.equal(logs.length, 3);
    const parsedLogs = logs.map((line) => JSON.parse(line));
    assert.equal(parsedLogs[0].event, 'AUTH_RATE_LIMIT_FAIL_OPEN');
    assert.equal(parsedLogs[0].severity, 'HIGH');
    assert.equal(parsedLogs[0].prefix, 'login');
    assert.equal(parsedLogs[1].event, 'AUTH_RATE_LIMIT_FAIL_OPEN');
    assert.equal(parsedLogs[1].prefix, 'register');
    assert.equal(parsedLogs[2].event, 'AUTH_RATE_LIMIT_FAIL_CLOSED');
    assert.equal(parsedLogs[2].prefix, 'pwreset');

    const combined = logs.join('\n');
    assert.ok(!combined.includes(secretEmail), 'Raw email must never appear in rate-limit logs');
    assert.ok(!combined.includes(secretIp), 'Raw IP must never appear in rate-limit logs');
  } finally {
    console.error = origError;
  }
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
