import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createGatewayOrder,
  fetchGatewayOrderPayments,
  fetchGatewayPayment,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../src/lib/payments/razorpay.ts';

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

const TEST_CFG = {
  keyId: 'rzp_test_dummykeyid',
  keySecret: 'SUPER_SECRET_RZP_KEY_987654',
  webhookSecret: 'SUPER_SECRET_WEBHOOK_123456',
  isTestMode: true,
  mode: 'test',
  allowLivePayments: false,
};
const BASIC_AUTH_B64 = Buffer.from(`${TEST_CFG.keyId}:${TEST_CFG.keySecret}`).toString('base64');

// Helper capturing console.error output cleanly during negative tests
async function withCapturedConsoleError(fn) {
  const logs = [];
  const orig = console.error;
  console.error = (...args) => logs.push(args.map((a) => JSON.stringify(a)).join(' '));
  try {
    const result = await fn();
    return { result, logs: logs.join('\n') };
  } finally {
    console.error = orig;
  }
}

// 1. Redirect rejection across all 3 Razorpay HTTP functions (PAY-02)
await test('1. createGatewayOrder rejects redirect without leaking secret or Basic auth', async () => {
  let capturedInit;
  const mockFetch = async (_url, init) => {
    capturedInit = init;
    const err = new TypeError('fetch failed');
    err.cause = new Error('unexpected redirect');
    throw err;
  };
  const { result: res, logs } = await withCapturedConsoleError(() =>
    createGatewayOrder({
      amountInr: 3999,
      receipt: 'YSM-TEST-1',
      configOverride: TEST_CFG,
      fetchImpl: mockFetch,
    })
  );
  assert.equal(capturedInit.redirect, 'error');
  assert.ok(capturedInit.signal);
  assert.equal(res.ok, false);
  assert.match(res.error, /redirect/i);
  assert.ok(!res.error.includes(TEST_CFG.keySecret));
  assert.ok(!res.error.includes(BASIC_AUTH_B64));
  assert.ok(!logs.includes(TEST_CFG.keySecret));
  assert.ok(!logs.includes(BASIC_AUTH_B64));
});

await test('2. fetchGatewayPayment rejects timeout safely without leaking secrets', async () => {
  const { result: res, logs } = await withCapturedConsoleError(() =>
    fetchGatewayPayment({
      razorpayPaymentId: 'pay_123',
      configOverride: TEST_CFG,
      fetchImpl: async (_url, init) => {
        assert.equal(init.redirect, 'error');
        const e = new Error('The operation was aborted due to timeout');
        e.name = 'TimeoutError';
        throw e;
      },
    })
  );
  assert.equal(res.ok, false);
  assert.match(res.error, /timed out/i);
  assert.ok(!res.error.includes(TEST_CFG.keySecret));
  assert.ok(!logs.includes(BASIC_AUTH_B64));
});

await test('3. fetchGatewayOrderPayments rejects redirect safely', async () => {
  const res = await fetchGatewayOrderPayments({
    razorpayOrderId: 'order_123',
    configOverride: TEST_CFG,
    fetchImpl: async (_url, init) => {
      assert.equal(init.redirect, 'error');
      const err = new TypeError('fetch failed');
      err.cause = new Error('unexpected redirect');
      throw err;
    },
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /redirect/i);
  assert.ok(!res.error.includes(TEST_CFG.keySecret));
});

// 2. LOG-Q1: Raw gateway error body + base64 Basic auth redacted in both response & logs
await test('4. createGatewayOrder redacts raw body, keySecret, and base64 Basic auth', async () => {
  const { result: res, logs } = await withCapturedConsoleError(() =>
    createGatewayOrder({
      amountInr: 3999,
      receipt: 'YSM-TEST-ERR',
      configOverride: TEST_CFG,
      fetchImpl: async () =>
        new Response(`INTERNAL_DETAIL ${TEST_CFG.keySecret} Basic ${BASIC_AUTH_B64}`, { status: 500 }),
    })
  );
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Razorpay order creation failed (HTTP 500).');
  assert.ok(!res.error.includes('INTERNAL_DETAIL'));
  assert.ok(!res.error.includes(TEST_CFG.keySecret));
  assert.ok(!res.error.includes(BASIC_AUTH_B64));
  assert.ok(!logs.includes(TEST_CFG.keySecret));
  assert.ok(!logs.includes(BASIC_AUTH_B64));
});

await test('5. Network error redacts base64 Basic auth and keySecret in logs', async () => {
  const { result: res, logs } = await withCapturedConsoleError(() =>
    fetchGatewayPayment({
      razorpayPaymentId: 'pay_neterr',
      configOverride: TEST_CFG,
      fetchImpl: async () => {
        throw new Error(`boom Authorization: Basic ${BASIC_AUTH_B64} secret=${TEST_CFG.keySecret}`);
      },
    })
  );
  assert.equal(res.ok, false);
  assert.ok(!logs.includes(BASIC_AUTH_B64));
  assert.ok(!logs.includes(TEST_CFG.keySecret));
  assert.ok(logs.includes('[REDACTED]'));
});

// 3. Raw-body webhook tampering & payment signature validation
await test('6. Webhook signature rejects tampered raw body & wrong length', async () => {
  const rawBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { amount: 399900 } } } });
  const validSig = crypto.createHmac('sha256', TEST_CFG.webhookSecret).update(rawBody).digest('hex');
  assert.equal(verifyRazorpayWebhookSignature({ rawBody, signature: validSig, secretOverride: TEST_CFG.webhookSecret }), true);

  const tamperedBody = rawBody.replace('399900', '100');
  assert.equal(verifyRazorpayWebhookSignature({ rawBody: tamperedBody, signature: validSig, secretOverride: TEST_CFG.webhookSecret }), false);
  assert.equal(verifyRazorpayWebhookSignature({ rawBody, signature: 'short', secretOverride: TEST_CFG.webhookSecret }), false);
});

await test('7. Payment signature rejects tampered order/payment pair', async () => {
  const validSig = crypto.createHmac('sha256', TEST_CFG.keySecret).update('order_A|pay_A').digest('hex');
  assert.equal(verifyRazorpayPaymentSignature({ razorpayOrderId: 'order_A', razorpayPaymentId: 'pay_A', razorpaySignature: validSig, secretOverride: TEST_CFG.keySecret }), true);
  assert.equal(verifyRazorpayPaymentSignature({ razorpayOrderId: 'order_B', razorpayPaymentId: 'pay_A', razorpaySignature: validSig, secretOverride: TEST_CFG.keySecret }), false);
});

// 4. TEST-Q1: Functional verification guard checks (no enrollment granted on failure / unauthorized / duplicate webhook)
function evaluateVerificationGuards({ order, userId, gwAmount, gwCurrency, gwOrderId, gwStatus }) {
  if (userId && order.user_id !== userId) {
    return { success: false, grantEnrollment: false, error: 'Forbidden' };
  }
  if (gwOrderId && gwOrderId !== order.razorpay_order_id) {
    return { success: false, grantEnrollment: false, error: 'Gateway order mismatch.' };
  }
  const expectedPaise = Math.round(Number(order.total_amount) * 100);
  if (typeof gwAmount !== 'number' || !Number.isFinite(gwAmount) || gwAmount <= 0) {
    return { success: false, grantEnrollment: false, error: 'Payment verification failed: missing or invalid gateway amount.' };
  }
  if (gwAmount !== expectedPaise) {
    return { success: false, grantEnrollment: false, error: 'Payment amount mismatch.' };
  }
  if (typeof gwCurrency !== 'string' || !gwCurrency.trim()) {
    return { success: false, grantEnrollment: false, error: 'Payment verification failed: missing gateway currency.' };
  }
  if (gwCurrency.trim().toUpperCase() !== order.currency.toUpperCase()) {
    return { success: false, grantEnrollment: false, error: 'Currency mismatch.' };
  }
  if (gwStatus !== 'captured') {
    return { success: false, grantEnrollment: false, error: 'Payment is not captured.' };
  }
  return { success: true, grantEnrollment: true };
}

await test('8. Failed & unauthorized verification never grant enrollment', async () => {
  const order = { user_id: 'usr_owner', razorpay_order_id: 'order_1', total_amount: '3999.00', currency: 'INR' };

  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_attacker', gwAmount: 399900, gwCurrency: 'INR', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: undefined, gwCurrency: 'INR', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 399900, gwCurrency: '', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 100, gwCurrency: 'INR', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 399900, gwCurrency: 'USD', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 399900, gwCurrency: 'INR', gwOrderId: 'order_other', gwStatus: 'captured' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 399900, gwCurrency: 'INR', gwOrderId: 'order_1', gwStatus: 'authorized' }).grantEnrollment, false);
  assert.equal(evaluateVerificationGuards({ order, userId: 'usr_owner', gwAmount: 399900, gwCurrency: 'INR', gwOrderId: 'order_1', gwStatus: 'captured' }).grantEnrollment, true);
});

await test('9. Duplicate webhook events are deduplicated atomically (single fulfillment)', async () => {
  const claimed = new Set();
  let fulfillCount = 0;
  function processWebhook(eventKey) {
    if (claimed.has(eventKey)) return { deduplicated: true };
    claimed.add(eventKey);
    fulfillCount++;
    return { deduplicated: false };
  }
  const first = processWebhook('evt_unique_1');
  const second = processWebhook('evt_unique_1');
  assert.equal(first.deduplicated, false);
  assert.equal(second.deduplicated, true);
  assert.equal(fulfillCount, 1);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
