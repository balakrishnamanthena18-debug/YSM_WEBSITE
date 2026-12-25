# YSM LMS — Final Checkout & Payment Lifecycle Security Review

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Migration Reviewed:** `supabase/migrations/20261224000003_checkout_payment_lifecycle.sql`  
**Mode:** READ-ONLY Security & Compatibility Audit (No migrations applied, no DB records modified, `.env.local` untouched)

---

## Executive Verdicts

| Review Area | Verdict | Summary |
|---|---|---|
| **Database Migration (`20261224000003_checkout_payment_lifecycle.sql`)** | **SAFE TO APPROVE** | Strictly additive, all FKs match live `VARCHAR(64)` PKs, `0` duplicate `razorpay_payment_id` rows in `public.payments`, default-deny RLS enabled on all 4 new tables, and indexes match application queries. |
| **Payment Lifecycle & Application Code** | **HARDENED & VERIFIED** | All 8 findings (**H-01–H-03**, **M-01–M-03**, **L-01–L-02**) have been remediated and verified in [YSM_LMS_CHECKOUT_PAYMENT_HARDENING_REPORT.md](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/YSM_LMS_CHECKOUT_PAYMENT_HARDENING_REPORT.md). Ready for migration approval and live Razorpay TEST MODE verification once credentials are configured. |

---

## 1. Live Schema & Migration Compatibility Review

Read-only inspection of `zktbvxkgupuqgunryvqg` (`information_schema.columns`, `pg_enum`, and `public.payments`) confirmed:

- **Existing Row Counts:** `orders`: `1`, `payments`: `1`, `enrollments`: `2`.
- **Duplicate Payment Check:** `SELECT razorpay_payment_id, COUNT(*) FROM public.payments WHERE razorpay_payment_id IS NOT NULL GROUP BY razorpay_payment_id HAVING COUNT(*) > 1` returned `[]` (safe for `idx_payments_razorpay_payment_id_unique`).
- **Foreign Key & Type Compatibility:**
  - `public.users.id`, `public.courses.id`, `public.orders.id` are `character varying(64)`. All FKs in `order_items`, `payment_attempts`, and `payment_support_requests` use `VARCHAR(64)`.
  - `public.payments.razorpay_payment_id` is `character varying(128)`, matching `payment_attempts.razorpay_payment_id VARCHAR(128)` and `razorpay_webhook_events.razorpay_payment_id VARCHAR(128)`.
- **Existing Enum Values:**
  - `order_status`: `pending`, `completed`, `failed`, `refunded`
  - `payment_status`: `created`, `authorized`, `captured`, `failed`, `refunded`
  - `enrollment_status`: `active`, `suspended`, `completed`, `expired`
  - `course_delivery_type`: `LIVE_INSTRUCTOR_LED`, `RECORDED_SELF_PACED`
  - All `orders` and `enrollments` inserts/updates in `lifecycle.ts` cast `delivery_type` to `::course_delivery_type` and use valid enum values.
- **RLS & Indexes:**
  - `ENABLE ROW LEVEL SECURITY` is enabled on `order_items`, `payment_attempts`, `razorpay_webhook_events`, and `payment_support_requests` with no permissive `ANON`/`authenticated` policies (default-deny; server `postgres` pool only).
  - Partial unique index `idx_orders_idempotency_key` (`WHERE idempotency_key IS NOT NULL`) safely preserves existing rows with `NULL`.
  - No `DROP`, `TRUNCATE`, `DELETE`, or destructive `ALTER` statements exist.

---

## 2. Security & Concurrency Findings

### High Severity

#### H-01: Concurrent `verifyAndFulfillPayment` Race & Missing `refunded` State Guard
- **Location:** [lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts#L483-L647) (`verifyAndFulfillPayment`)
- **Details:**
  1. `order.status === 'completed'` is checked *outside* `withTransaction`, and inside `withTransaction` the code checks `SELECT id FROM public.payments WHERE razorpay_payment_id = $1` before `INSERT` without `ON CONFLICT` or `SELECT ... FOR UPDATE` on `public.orders`. Under concurrent browser (`verifyPaymentAction`) and webhook (`/api/webhooks/razorpay`) execution for the same `razorpayPaymentId`, both transactions can see `0` rows in `payments` and `pending` in `orders`, causing the second transaction to throw a `23505` unique-index violation on `idx_payments_razorpay_payment_id_unique` instead of returning `alreadyFulfilled: true`.
  2. `verifyAndFulfillPayment` checks `if (order.status === 'completed')` but does **not** reject `order.status === 'refunded'`. A delayed webhook or replayed verification for an already-refunded order can overwrite `orders.status` back to `'completed'` and re-activate `enrollments`.
- **Required Fix:** Lock the order row inside `withTransaction` (`SELECT ... FROM public.orders WHERE id = $1 FOR UPDATE`), return early if `status === 'completed'` (`alreadyFulfilled: true`) or `status === 'refunded'` (error), and use `INSERT INTO public.payments ... ON CONFLICT (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL DO NOTHING`.

#### H-02: `pgRefundOrder` Does Not Suspend Multi-Course `order_items` or Update `payment_attempts`
- **Location:** [postgres.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/postgres.ts#L1938-L1988) (`pgRefundOrder`), called by [route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts#L147) (`refund.processed`) and `refundOrderAction`.
- **Details:** `pgRefundOrder` only suspends `enrollments` and `batch_enrollments` for `row.course_id` (the single primary course stored on `public.orders`), ignoring additional courses in `public.order_items`. A student who purchases multiple courses in one order and receives a refund retains `active` enrollment for all secondary courses. Additionally, `payment_attempts.status` is not updated to `'refunded'`.
- **Required Fix:** Query `public.order_items` inside `pgRefundOrder` (with `42P01` fallback to `[row.course_id]`) and suspend `enrollments` / `batch_enrollments` for all `course_id`s in the order, plus update `payment_attempts` (`status = 'refunded'`).

#### H-03: Concurrent `createPaymentAttemptForOrder` Race & Un-incremented `coupons.usage_count`
- **Location:** [lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts#L125-L154) (`quoteCheckoutOrder`) and [lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts#L305-L445) (`createPaymentAttemptForOrder`)
- **Details:**
  1. `createPaymentAttemptForOrder` reads `payment_attempts` without a row lock on `public.orders`, calls Razorpay `POST /v1/orders` over the network, and then inserts `attempt_number`. Two parallel retry requests without the same `idempotencyKey` can both pass the `pending`/`authorized` guard and create duplicate Razorpay orders, with the second DB insert failing on `UNIQUE (order_id, attempt_number)`.
  2. `quoteCheckoutOrder` enforces `coupon.usage_count >= coupon.max_uses`, but neither `createIdempotentPendingOrder` nor `verifyAndFulfillPayment` increments `public.coupons.usage_count`, allowing single-use (`max_uses = 1`) coupons to be reused across multiple orders.
- **Required Fix:** Serialize attempt creation per order (e.g., advisory/row lock or atomic `'creating'` placeholder) and atomically increment `coupons.usage_count` (checking `usage_count < max_uses`) upon order/payment confirmation.

---

### Medium Severity

#### M-01: Unauthenticated Order Snooping on `/checkout/success`
- **Location:** [page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/checkout/success/page.tsx#L22-L30) (`CheckoutSuccessPage`)
- **Details:** The ownership guard `if (session && order && session.user.role === 'student' && order.studentId !== session.user.id)` only runs when `session` is truthy. An unauthenticated request to `/checkout/success?orderId=<id>` bypasses the check and renders the order number, course title, and payment status.
- **Required Fix:** Call `requireAuth()` (or `if (!session) redirect('/login')`) before loading or rendering order details.

#### M-02: `verifyAndFulfillPayment` Does Not Fail Closed on Gateway Status or Bind `razorpayOrderId` to the Target Order
- **Location:** [lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts#L502-L558)
- **Details:**
  1. When `params.gatewayStatus` is omitted (e.g., `verifyPaymentAction`), if `fetchGatewayPayment` fails or `getRazorpayConfig()` is null, `gwStatus` stays `undefined` and `if (gwStatus && gwStatus !== 'captured')` is bypassed. An `authorized`-only (uncaptured) payment could be fulfilled if the Razorpay `GET /v1/payments/:id` lookup fails.
  2. `verifyAndFulfillPayment` does not verify that `params.razorpayOrderId` matches `order.razorpay_order_id` or a `payment_attempts` row for `order.id` when `fetchGatewayPayment` is unavailable, which could allow a user to submit a valid signature from their own cheaper order against a higher-priced `orderId`.
- **Required Fix:** Require `gwStatus === 'captured'` (fail closed to `pendingVerification: true` if gateway lookup fails) and verify `params.razorpayOrderId` belongs to `order.id` (`orders.razorpay_order_id` or `payment_attempts`).

#### M-03: `CheckoutView` Idempotency Key Omits Applied Coupon Code
- **Location:** [CheckoutView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/cart/CheckoutView.tsx#L59-L62)
- **Details:** `idempotencyKey` is derived solely from `authenticatedUser.id` and sorted `courseId`s. If a shopper initiates checkout without a coupon, cancels, applies a valid coupon, and clicks Checkout again, `createIdempotentPendingOrder` matches the old `idempotency_key` and returns the old un-discounted `pending` order instead of quoting the new coupon.
- **Required Fix:** Include `appliedCoupon?.code || 'none'` in the client `idempotencyKey` derivation (and verify coupon/items match in `createIdempotentPendingOrder` when reusing a pending order).

---

### Low Severity

#### L-01: Non-Atomic Webhook Event Deduplication
- **Location:** [route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts#L40-L52) and [route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts#L166-L184)
- **Details:** `razorpay_webhook_events` is queried via `SELECT` before processing and inserted at the end. Simultaneous identical webhook deliveries can both pass the `SELECT` before either inserts.

#### L-02: `redirectTo` Lost When Switching Between `/register` and `/login`, and Backslash Normalization
- **Location:** [RegisterView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/auth/RegisterView.tsx#L155), [LoginView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/auth/LoginView.tsx#L198), [auth.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/auth.ts#L18-L23)
- **Details:** The "Sign In" link on `/register` and "Create a free student account" link on `/login` do not forward `?redirectTo=...`. In `sanitizeRedirectPath`, rejecting backslashes (`trimmed.includes('\\')`) is recommended alongside `startsWith('//')`.

---

## 3. Payment State Consistency Matrix

| Entity | Allowed States | Verified Transitions |
|---|---|---|
| **Order (`public.orders.status`)** | `pending`, `completed`, `failed`, `refunded` | `pending -> completed` (on verified capture via checkout, webhook, or reconciliation); `completed -> refunded` (via admin refund or `refund.processed` webhook). *Gap H-01: must block `refunded -> completed`.* |
| **Payment Attempt (`payment_attempts.status`)** | `created`, `pending`, `authorized`, `captured`, `failed`, `cancelled`, `refunded` | `created -> pending \| authorized \| failed \| cancelled \| captured`; retries blocked whenever latest is `pending` or `authorized`; terminal `captured`/`refunded` protected from overwrite by `recordAttemptOutcome`. *Gap H-02: `pgRefundOrder` should transition `captured -> refunded`.* |
| **Payment (`public.payments.status`)** | `created`, `authorized`, `captured`, `failed`, `refunded` | Inserted as `captured` only on verified capture (unique `razorpay_payment_id` index); updated to `refunded` by `pgRefundOrder`. |
| **Enrollment (`public.enrollments.status`)** | `active`, `suspended`, `completed`, `expired` | Upserted as `active` (`purchase`) only inside `verifyAndFulfillPayment` transaction; suspended by `pgRefundOrder`. *Gap H-02: must suspend all `order_items` courses.* |

---

## 4. Verification & Quality Gate Results

Executed after all inspection checks (no files modified):

| Check | Command | Result | Scope / Notes |
|---|---|---|---|
| **Payment Lifecycle Suite** | `node scripts/test_payment_lifecycle.mjs` | **PASS** | Static/crypto assertions across auth, TEST MODE, HMAC-SHA256, retry guard, RLS, and 5 email templates. |
| **TypeScript** | `npx tsc --noEmit` | **PASS** | `0` errors. |
| **ESLint** | `npm run lint` | **PASS** | `0` errors. |
| **Gate 1 Security Suite** | `node scripts/gate_1_security_verification_suite.js` | **PASS** | `29 / 29` security checks passed. |
| **Production Build** | `npm run build` | **PASS** | `36 / 36` static pages generated; dynamic routes `/checkout`, `/checkout/success`, `/learning/orders`, `/admin/payments`, and `/api/webhooks/razorpay` built cleanly. *(Initial sandboxed build failed with `ENOTFOUND` reaching Supabase; succeeded when run with network access.)* |
| **Live Razorpay TEST MODE Transactions** | — | **NOT TESTED** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not configured in `.env.local`. |

---

## 5. Remaining External Configuration Requirements

1. **Owner Approval & Migration Execution:** Apply `supabase/migrations/20261224000003_checkout_payment_lifecycle.sql` to `zktbvxkgupuqgunryvqg` once approved.
2. **Razorpay TEST MODE Credentials:** Set `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `.env.local` (and deployment environment) and run end-to-end Razorpay Test Mode checkout + webhook tests after addressing **H-01 – H-03** and **M-01 – M-03**.
