# YSM LMS — Critical Payment Lifecycle Security Hardening Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Reference Review:** [YSM_LMS_CHECKOUT_PAYMENT_FINAL_SECURITY_REVIEW.md](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/YSM_LMS_CHECKOUT_PAYMENT_FINAL_SECURITY_REVIEW.md)

---

## 1. Final Verdicts

| Deliverable / Component | Final Verdict | Notes |
|---|---|---|
| **Database Migration (`20261224000003_checkout_payment_lifecycle.sql`)** | **SAFE TO APPROVE** | Additive only, all FKs match live `VARCHAR(64)` PKs, `0` duplicate `razorpay_payment_id` rows in `public.payments`, default-deny RLS enabled on all 4 new tables. *(Not applied in this task.)* |
| **Hardened Payment Lifecycle Implementation** | **READY FOR MIGRATION & TEST-MODE VERIFICATION** | All 8 findings (**H-01–H-03**, **M-01–M-03**, **L-01–L-02**) are fixed and verified. Live Razorpay TEST MODE transactions remain **NOT TESTED** until `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are configured in `.env.local`. |

---

## 2. Hardening Changes Implemented

### H-01 — Atomic Payment Fulfillment (`src/lib/payments/lifecycle.ts`)
- `verifyAndFulfillPayment` now executes inside `withTransaction` with `SELECT ... FROM public.orders WHERE id = $1 FOR UPDATE`.
- Rejects `refunded` and `cancelled` orders (`Order is refunded and cannot be fulfilled.`).
- Returns `{ success: true, alreadyFulfilled: true }` atomically if already `completed`.
- Inserts into `public.payments` with `ON CONFLICT (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL DO NOTHING` (with `SAVEPOINT sp_pay_insert` fallback for `42P10` prior to migration).
- Atomically updates `orders`, `payments`, `payment_attempts`, and all `enrollments` from `order_items` (`ON CONFLICT (student_id, course_id) DO UPDATE`).

### H-02 — Complete Multi-Course & Partial Refund Handling (`src/lib/db/postgres.ts`, `src/lib/db/index.ts`, `src/app/api/webhooks/razorpay/route.ts`)
- `pgRefundOrder` now locks the order row (`SELECT * FROM orders WHERE id = $1 FOR UPDATE`) and accepts optional `refundAmountInr`.
- **Partial refunds** (`refundAmountInr < total_amount`): preserve `orders.status`, `payments.status`, and active `enrollments`; record the partial refund amount in `public.refunds` and `ORDER_PARTIAL_REFUNDED` in `audit_logs`.
- **Full refunds**: update `orders.status = 'refunded'`, `payments.status = 'refunded'`, `payment_attempts.status = 'refunded'` (with `SAVEPOINT` for `42P01`), suspend `enrollments` and `batch_enrollments` for **every** `course_id` in `public.order_items` (fallback to `[row.course_id]`), decrement `coupons.usage_count` (`GREATEST(0, usage_count - 1)`) if the order was previously `'completed'`, and preserve historical `payments` and `refunds` rows.
- `refund.processed` in [route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts) now passes `refundEntity.amount / 100` to `refundOrder`.

### H-03 — Payment Attempt & Coupon Concurrency (`src/lib/payments/lifecycle.ts`)
- `createPaymentAttemptForOrder` locks `public.orders` with `FOR UPDATE` inside `withTransaction`, checks for `captured`, `pending`, `authorized`, or in-flight `created` attempts, and inserts a `'created'` placeholder attempt row before releasing the DB lock and calling Razorpay `POST /v1/orders` (preventing concurrent attempt creation without holding DB locks across HTTP). If Razorpay fails, the placeholder is marked `'failed'` so retries remain possible.
- `verifyAndFulfillPayment` atomically increments `public.coupons.usage_count` (`WHERE UPPER(code) = UPPER($1) AND (max_uses IS NULL OR usage_count < max_uses)`) inside the locked transaction, ensuring `max_uses` cannot be exceeded and duplicate webhooks never double-increment.

### M-01 — Checkout Success Ownership (`src/app/checkout/success/page.tsx`)
- Requires `getSession()`; unauthenticated requests redirect to `/login`.
- Missing `orderId` or unknown `order` redirects to `/learning/orders` (fail-closed).
- Verifies `order.studentId === session.user.id || session.user.role === 'admin'`, redirecting unauthorized users to `/learning`.

### M-02 — Gateway Verification Fail-Closed & Order Binding (`src/lib/payments/lifecycle.ts`)
- Verifies `params.razorpayOrderId` matches `order.razorpay_order_id` or a `payment_attempts` row for `order.id`.
- Fails closed to `{ success: false, pendingVerification: true }` if gateway config is missing or `fetchGatewayPayment` fails/times out, recording `'pending'` on `payment_attempts` so retries are blocked until reconciliation.
- Requires `gwStatus === 'captured'` explicitly (alongside amount and currency verification).

### M-03 — Checkout Idempotency Key (`src/components/cart/CheckoutView.tsx`)
- Includes normalized coupon code (`appliedCoupon?.code.trim().toUpperCase() || 'NONE'`) in `idempotencyKey`.

### L-01 — Atomic Webhook Event Processing (`src/app/api/webhooks/razorpay/route.ts`)
- Claims events atomically via `INSERT INTO public.razorpay_webhook_events ... ON CONFLICT (event_key) DO NOTHING RETURNING event_key`.
- Updates status on completion, and deletes the claim row if processing fails or throws so Razorpay retries are not permanently lost.

### L-02 — Registration/Login Redirect Preservation (`src/components/auth/RegisterView.tsx`, `src/components/auth/LoginView.tsx`, `src/app/actions/auth.ts`)
- Preserves sanitized internal `redirectTo` query parameters on cross-links between `/register` and `/login`, and rejects backslashes in `sanitizeRedirectPath`.

---

## 3. Verification & Test Evidence

| Check | Result | Details |
|---|---|---|
| `node scripts/test_payment_lifecycle.mjs` | **PASS** | 16/16 hardening & concurrency simulation scenarios passed (concurrent verification, browser+webhook race, duplicate payment IDs, refunded order fulfillment block, multi-course & partial refunds, concurrent attempts, coupon `max_uses` race, gateway timeout, amount/currency/order mismatch, atomic webhook dedupe & failure retry, auth/redirect preservation). |
| `npx tsc --noEmit` | **PASS** | `0` errors. |
| `npm run lint` | **PASS** | `0` errors. |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | `29 / 29` security checks passed. |
| `npm run build` | **PASS** | `36 / 36` static pages generated; all checkout/payment/webhook routes built cleanly. |
| **Live RBAC (`npx next start -p 3009`)** | **PASS** | `/checkout` unauth: `307 -> /register?redirectTo=/checkout`; `/checkout/success?orderId=ord_test` unauth: `307 -> /login`; `/checkout/success?orderId=nonexistent_ord` student: `307 -> /learning/orders`; `/learning/orders` unauth: `307 -> /login`, student: `200`; `/admin/payments` student: `307 -> /learning`, instructor: `307 -> /admin/courses`, admin: `200`; `/register?redirectTo=/checkout` preserves `/login?redirectTo=%2Fcheckout`. |
| **Live Razorpay TEST MODE Transactions** | **NOT TESTED** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not configured in `.env.local`. |
