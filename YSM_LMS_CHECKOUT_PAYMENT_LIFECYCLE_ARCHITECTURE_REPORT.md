# YSM LMS — Student Registration, Checkout & Payment Lifecycle Architecture Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Phase:** PHASE 1 — Full Architecture Audit (Read-Only; no schema or checkout code modified yet)

---

## 1. Executive Summary

This report audits the existing authentication, registration, checkout, Razorpay integration, webhook, order/payment ledger, refund, and email systems in YSM Infotech LMS against the target end-to-end payment lifecycle requirements.

---

## 2. Existing Implementation & Live Schema Audit

### A. Authentication & Registration ([auth.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/auth.ts), [session.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/auth/session.ts))
- **Password Hashing:** Node `crypto.scryptSync` with 16-byte random salt + `crypto.timingSafeEqual`.
- **Sessions:** HMAC-SHA256 signed `ysm_session` HTTP-only cookie with `session_version` validation against `public.users`.
- **Registration (`registerAction`):** Collects `name`, `email`, `password`, optional `phone`; prevents duplicate emails; creates `student` user; sends welcome email; redirects to `/learning`.
- **Gaps Identified:**
  1. `registerAction` and `loginAction` do not preserve a `redirectTo` / `/checkout` return path for unauthenticated shoppers coming from cart/checkout.
  2. `processCheckoutAction` in [checkout.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/checkout.ts#L42-L67) currently bypasses authentication for guests, silently attaches orders to an existing `findUserByEmail(email)` user ID *without* password verification, or auto-provisions an account with a random password. **This must be replaced** with explicit redirect to registration/login while preserving the cart.

### B. Live PostgreSQL Schema & Enums (Observed on `zktbvxkgupuqgunryvqg`)
- **Reused Tables:**
  - `public.users` (`id`, `email`, `name`, `phone`, `role`, `is_active`, `session_version`)
  - `public.courses` (`id`, `slug`, `title`, `delivery_type`, `price`, `regular_price`, `selling_price`, `discount_price`, `is_published`)
  - `public.coupons` (`id`, `code`, `discount_type`, `discount_value`, `max_discount_amount`, `min_order_amount`, `is_active`, `expires_at`, `usage_count`, `max_uses`)
  - `public.orders` (`id`, `order_number`, `user_id`, `course_id`, `delivery_type`, `base_amount`, `discount_amount`, `coupon_code`, `total_amount`, `currency`, `status`, `razorpay_order_id`, `created_at`, `updated_at`)
  - `public.payments` (`id`, `order_id`, `razorpay_payment_id`, `razorpay_order_id`, `razorpay_signature`, `amount`, `currency`, `status`, `method`, `captured_at`)
  - `public.refunds` (`id`, `order_id`, `payment_id`, `amount`, `reason`, `processed_by_admin_id`, `created_at`)
  - `public.enrollments` (`id`, `student_id`, `course_id`, `delivery_type`, `source`, `status`, `enrolled_at`, `expires_at`)
  - `public.audit_logs`
- **Observed PostgreSQL Enums:**
  - `order_status`: `pending`, `completed`, `failed`, `refunded`
  - `payment_status`: `created`, `authorized`, `captured`, `failed`, `refunded`
  - `enrollment_status`: `active`, `suspended`, `completed`, `expired`

### C. Checkout, Razorpay & Webhook Gaps
1. **Environment Configuration:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are currently not configured in `.env.local` (Test Mode keys required before live Razorpay checkout calls can execute).
2. **Client-Side Coupon & Cart Trust ([CheckoutView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/cart/CheckoutView.tsx)):**
   - `handleApplyCoupon` hardcodes `YSM20` (20%) and `CAREER50` (15%) in the browser instead of validating against `public.coupons` on the server.
   - `handleCheckout` clears the cart and routes to `/checkout/success` even when `paymentBlocked: true` (`pending` order).
3. **No Server-Side Razorpay Order Creation:**
   - `processCheckoutAction` checks for `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` but does not call `POST https://api.razorpay.com/v1/orders` to create a gateway `razorpay_order_id`.
4. **No Multi-Attempt Tracking or Idempotency:**
   - `pgRecordPaymentAndFulfill` in [postgres.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/postgres.ts#L781) generates `pay_${orderId}_${Date.now()}` with no unique constraint on `razorpay_payment_id` or webhook `event_id`, risking duplicate `payments` rows under concurrent verify + webhook `payment.captured`.
   - `payment_status` enum lacks `pending` and `cancelled`, and `payments` lacks `attempt_number`, `error_code`, `error_description`, `verified_via`, or `idempotency_key`.
   - `verifyPaymentAction` verifies the HMAC signature but does **not** verify `order.total_amount` / `currency` against Razorpay's payment entity or handle uncertain `"verification in progress"` states.
5. **Missing Student & Support Surfaces:**
   - `/learning/orders` does not exist.
   - No `payment_support_requests` table or `"Report Payment Issue"` workflow exists.
   - Admin [payments/page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/admin/payments/page.tsx) and [refunds/page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/admin/refunds/page.tsx) lack search, multi-attempt inspection, duplicate-capture flags, and support request resolution.
6. **Missing Email Templates ([mailer.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/mailer.ts), [templates.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/templates.ts)):**
   - Existing: `welcome`, `payment_confirmation`, `payment_failure`, `enrollment_confirmation`, `password_reset`, `course_notification`, `admin_notification`, `website_enquiry`.
   - Missing: `order_confirmation`, `payment_verification_pending`, `refund_initiated`, `refund_completed`, `support_request_received`.

---

## 3. Target Architecture & Proposed Additive Migration (Before Schema Changes)

To reuse all existing tables (`orders`, `payments`, `refunds`, `enrollments`, `coupons`) without breaking existing data, **one additive migration** is proposed (to be reviewed and approved before applying to production):

1. **`public.order_items`** (supports multi-course carts per single `orders` row while keeping `orders.course_id` for single-course backward compatibility).
2. **`public.payment_attempts`** (tracks every attempt per order: `attempt_number`, `razorpay_order_id`, `razorpay_payment_id` UNIQUE where non-null, `status IN ('created', 'pending', 'authorized', 'captured', 'failed', 'cancelled', 'refunded')`, `method`, `amount`, `currency`, `error_code`, `error_description`, `gateway_payload`, `verified_at`, `created_at`).
3. **`public.razorpay_webhook_events`** (`event_id` / `delivery_hash` PRIMARY KEY for strict webhook idempotency + `event_type`, `razorpay_payment_id`, `processed_at`).
4. **`public.payment_support_requests`** (`id`, `reference_code` UNIQUE, `user_id` FK, `order_id` FK, `payment_attempt_id` FK, `category`, `description`, `transaction_ref`, `status IN ('submitted', 'under_review', 'resolved', 'rejected')`, `admin_resolution_note`, `resolved_by` FK, `created_at`, `updated_at`).
5. **RLS:** Enable `ROW LEVEL SECURITY` with zero permissive PostgREST policies on all new tables; all access goes through server-side authenticated actions/routes (`getSession()`, `requireAdmin()`).

---

## 4. Recommended Next Step

1. Confirm whether to proceed with **Phases 2–12 implementation** (creating the proposed additive migration without applying it to production, updating auth/checkout/retry/webhook/reconciliation, building `/learning/orders`, enhancing `/admin/payments` & `/admin/refunds`, adding the 5 Gmail SMTP templates, and running Razorpay TEST MODE & security tests).
2. Note: For live Razorpay Test Mode checkout & signature tests, `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` will be needed in `.env.local` (all server-side unit/mocked gateway tests can run immediately without modifying `.env.local`).
