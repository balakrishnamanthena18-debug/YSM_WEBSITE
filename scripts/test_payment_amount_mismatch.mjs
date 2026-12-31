import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGatewayOrder, toPaise } from '../src/lib/payments/razorpay.ts';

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
  keyId: 'rzp_test_amountcheck',
  keySecret: 'TEST_SECRET_AMOUNT_CHECK_123456',
  webhookSecret: 'TEST_WEBHOOK_SECRET_123456',
  isTestMode: true,
  mode: 'test',
  allowLivePayments: false,
};

await test('1. toPaise converts INR accurately to integer paise', () => {
  assert.equal(toPaise(1), 100);
  assert.equal(toPaise(999), 99900);
  assert.equal(toPaise(3999), 399900);
  assert.equal(toPaise(0), 0);
  assert.equal(toPaise(19.99), 1999);
  assert.equal(toPaise(-1), null);
  assert.equal(toPaise(Number.NaN), null);
  assert.equal(toPaise(Number.POSITIVE_INFINITY), null);
  assert.equal(toPaise(1.234), null);
});

await test('2. createGatewayOrder sends exact paise for ₹1, ₹999, and ₹3,999', async () => {
  for (const [inr, expectedPaise] of [
    [1, 100],
    [999, 99900],
    [3999, 399900],
  ]) {
    let sentBody;
    const res = await createGatewayOrder({
      amountInr: inr,
      receipt: `YSM-TEST-${inr}`,
      configOverride: TEST_CFG,
      fetchImpl: async (_url, init) => {
        sentBody = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            id: `order_test_${inr}`,
            amount: expectedPaise,
            currency: 'INR',
            receipt: `YSM-TEST-${inr}`,
            status: 'created',
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(sentBody.amount, expectedPaise);
    assert.equal(sentBody.currency, 'INR');
    assert.equal(res.ok, true);
    assert.equal(res.order.amount, expectedPaise);
  }
});

await test('3. createGatewayOrder rejects Razorpay response with mismatched amount (₹3,999 vs ₹1)', async () => {
  const res = await createGatewayOrder({
    amountInr: 1,
    receipt: 'YSM-TEST-MISMATCH',
    configOverride: TEST_CFG,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 'order_wrong_amount',
          amount: 399900,
          currency: 'INR',
          receipt: 'YSM-TEST-MISMATCH',
          status: 'created',
        }),
        { status: 200 }
      ),
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /mismatch/i);
});

await test('4. createGatewayOrder rejects Razorpay response with non-INR currency', async () => {
  const res = await createGatewayOrder({
    amountInr: 1,
    receipt: 'YSM-TEST-CURRENCY',
    configOverride: TEST_CFG,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 'order_wrong_currency',
          amount: 100,
          currency: 'USD',
          receipt: 'YSM-TEST-CURRENCY',
          status: 'created',
        }),
        { status: 200 }
      ),
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /mismatch/i);
});

await test('5. createGatewayOrder rejects zero, negative, or fractional sub-paise amounts', async () => {
  for (const bad of [0, -100, 1.234, Number.NaN]) {
    const res = await createGatewayOrder({
      amountInr: bad,
      receipt: 'YSM-TEST-BAD',
      configOverride: TEST_CFG,
      fetchImpl: async () => {
        throw new Error('fetch should not be called for invalid amount');
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /Invalid payable amount/i);
  }
});

await test('6. Stale pending order, stale attempt, checkout action, and UI guards are enforced', () => {
  const lifecycleSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/payments/lifecycle.ts'), 'utf8');
  const checkoutActionSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/checkout.ts'), 'utf8');
  const checkoutViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/cart/CheckoutView.tsx'), 'utf8');

  // Pending order reuse requires BOTH status === 'pending' AND exact paise match
  assert.match(lifecycleSrc, /existing\.rows\[0\]\.status === 'pending' && existingPaise === quotedPaise/);
  // Stale Razorpay attempt superseded instead of reused
  assert.match(lifecycleSrc, /toPaise\(Number\(latest\.amount\)\) === orderAmountPaise/);
  assert.match(lifecycleSrc, /Superseded due to order amount change/);
  // Checkout server action blocks mismatched amountPaise
  assert.match(checkoutActionSrc, /if \(attempt\.amountPaise !== expectedPaise\)/);
  // Checkout UI binds idempotencyKey to expectedAmountPaise and blocks mismatched modal open
  assert.match(checkoutViewSrc, /\$\{expectedAmountPaise\}/);
  assert.match(checkoutViewSrc, /if \(res\.amountPaise !== expectedAmountPaise\)/);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
