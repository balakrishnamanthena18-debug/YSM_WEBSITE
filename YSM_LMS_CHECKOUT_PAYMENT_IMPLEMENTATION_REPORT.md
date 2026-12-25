# YSM LMS — Student Registration, Checkout & Payment Lifecycle Implementation Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **IMPLEMENTED & VERIFIED** (Pending owner approval for `20261224000003_checkout_payment_lifecycle.sql` and Razorpay TEST MODE keys in `.env.local`)

---

## 1. Architecture & Lifecycle Summary

1. **Authentication & Registration ([auth.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/auth.ts), [page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/checkout/page.tsx)):**
   - Removed guest auto-provisioning and unauthenticated email-attachment from [checkout.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/checkout.ts).
   - `/checkout` redirects unauthenticated users to `/register?redirectTo=/checkout`, preserving cart state in `localStorage` across registration/login (`sanitizeRedirectPath` restricts to internal `/` paths).
2. **Server-Side Order & Razorpay TEST MODE Lifecycle ([razorpay.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/razorpay.ts), [lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts)):**
   - `quoteCheckoutOrder` validates published courses and `public.coupons` strictly server-side.
   - `createIdempotentPendingOrder` creates one `pending` order (`base_price`, `course_title`, `course_slug` reconciled to live `public.orders` schema) + `order_items` rows.
   - `createPaymentAttemptForOrder` enforces Razorpay TEST MODE (`rzp_test_`), calls `POST /v1/orders`, tracks numbered attempts (`created | pending | authorized | captured | failed | cancelled | refunded`), and blocks retries while an attempt is `pending` or `authorized` (`"Payment verification is in progress. Please do not make another payment until the transaction is checked."`).
   - `verifyAndFulfillPayment` verifies constant-time HMAC-SHA256 signatures, gateway amount/currency, and gateway status before atomically inserting into `payments` (`razorpay_payment_id` dedupe), completing the order, and upserting `enrollments`.
   - `reconcileOrderPaymentStatus` queries `GET /v1/orders/:id/payments` to resolve browser-disconnected or delayed payments.
3. **Idempotent Webhooks ([route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts)):**
   - Verifies `x-razorpay-signature`, deduplicates via `public.razorpay_webhook_events`, and handles `payment.captured`, `order.paid`, `payment.authorized`, `payment.failed`, and `refund.processed`.
4. **Student Orders & Support ([page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/learning/orders/page.tsx), [StudentOrdersClient.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/learning/StudentOrdersClient.tsx), [payment-support.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/payment-support.ts)):**
   - `/learning/orders` provides status filters, order/attempt history, receipt download, safe retry, status reconciliation, and **Report Payment Issue** (rejecting card numbers, CVV, OTPs).
5. **Admin Payments & Support ([page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/admin/payments/page.tsx), [AdminPaymentsClient.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/admin/AdminPaymentsClient.tsx)):**
   - Search by order ref, student name/email, or gateway ID; inspect attempts, pending verification queue, duplicate-capture alerts, support resolution, and audit logs.
6. **Gmail SMTP Templates ([templates.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/templates.ts), [mailer.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/mailer.ts)):**
   - Added `order_confirmation`, `payment_verification_pending`, `refund_initiated`, `refund_completed`, and `support_request_received`.

---

## 2. Pending Additive Migration (Not Applied to Production)

- [20261224000003_checkout_payment_lifecycle.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000003_checkout_payment_lifecycle.sql)
  - Adds `orders.idempotency_key` + unique index, unique index on `payments.razorpay_payment_id`, and creates `public.order_items`, `public.payment_attempts`, `public.razorpay_webhook_events`, and `public.payment_support_requests` with default-deny RLS (`ENABLE ROW LEVEL SECURITY`).

---

## 3. Verification Results

- `node scripts/test_payment_lifecycle.mjs`: **PASS**
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run lint`: **PASS** (0 errors)
- `node scripts/gate_1_security_verification_suite.js`: **PASS** (29/29)
- `npm run build`: **PASS** (36/36 static pages; `/checkout`, `/learning/orders`, `/admin/payments`, `/api/webhooks/razorpay` built)
- **Live Server RBAC & Browser QA (`npx next start -p 3008`):**
  - `/checkout` (unauthenticated): `307` → `/register?redirectTo=/checkout`
  - `/learning/orders` (unauthenticated): `307` → `/login`
  - `/learning/orders` (student): `200`, `overflow: false` ([learning_orders_1440x900.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/learning_orders_1440x900.png))
  - `/admin/payments`: Student `307` → `/learning`, Instructor `307` → `/admin/courses`, Admin `200`, `overflow: false` ([admin_payments_1440x900.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/admin_payments_1440x900.png))

---

## 4. Remaining Limitations

1. **Migration Pending Approval:** `20261224000003_checkout_payment_lifecycle.sql` has not been applied to production `zktbvxkgupuqgunryvqg` yet; `/learning/orders` and `/admin/payments` handle `42P01` gracefully until applied.
2. **Razorpay Test Mode Credentials:** `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not yet set in `.env.local`, so live Razorpay Test Mode gateway calls were not executed against Razorpay's API.
