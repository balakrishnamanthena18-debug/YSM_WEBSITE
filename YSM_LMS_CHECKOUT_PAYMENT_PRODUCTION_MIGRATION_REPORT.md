# YSM LMS — Checkout & Payment Lifecycle Production Migration Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Status:** **COMPLETED & VERIFIED** (Razorpay TEST MODE live gateway transactions remain **NOT TESTED** pending credentials)

---

## 1. Confirmed Production Target

- **Supabase Project ID:** `zktbvxkgupuqgunryvqg` (verified against both `NEXT_PUBLIC_SUPABASE_URL` and `DATABASE_URL` / `DIRECT_URL` with strict TLS `supabase-root-ca.pem`)
- **Database / Role:** `postgres` / `postgres`

## 2. Migration File & SHA-256

- **Migration File:** [20261224000003_checkout_payment_lifecycle.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000003_checkout_payment_lifecycle.sql)
- **SHA-256:** `df6cbd98c3481d9ccec1788f075e49726c45a9f3073efaf95f071014c599726d`

## 3. Production Backup

- **Backup Path:** `/Users/balakrishna/YSM_WEBSITE/backups/ysm_lms_pre_checkout_lifecycle_20261224.sql`
- **File Size:** `280,453` bytes
- **SHA-256:** `44a18416e0a451f76a7faaff25174e896c96abc9764666151ef415e8a656ad72`
- **Integrity Check:** `pg_dump --schema=public --no-owner --no-acl` with `PGSSLMODE=verify-full`; verified `PostgreSQL database dump` header and `PostgreSQL database dump complete` footer.

## 4. Migration Execution Result & Timestamp

- **Result:** **PASS** (executed inside `BEGIN ... COMMIT` transaction)
- **Applied Timestamp (UTC):** `2026-12-24T12:38:59.934Z`

## 5. Created Tables & Columns

- `public.orders.idempotency_key`: `character varying(128)` (nullable)
- `public.order_items`: `9` columns (`id`, `order_id`, `course_id`, `course_title`, `delivery_type`, `unit_price`, `discount_amount`, `final_price`, `created_at`)
- `public.payment_attempts`: `19` columns (`id`, `order_id`, `user_id`, `attempt_number`, `idempotency_key`, `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`, `status`, `method`, `amount`, `currency`, `error_code`, `error_description`, `verified_via`, `gateway_payload`, `verified_at`, `created_at`, `updated_at`)
- `public.razorpay_webhook_events`: `7` columns (`event_key`, `event_type`, `razorpay_order_id`, `razorpay_payment_id`, `order_id`, `status`, `processed_at`)
- `public.payment_support_requests`: `14` columns (`id`, `reference_code`, `user_id`, `order_id`, `payment_attempt_id`, `category`, `description`, `transaction_ref`, `status`, `admin_resolution_note`, `resolved_by`, `resolved_at`, `created_at`, `updated_at`)

## 6. RLS, Foreign Keys, Constraints & Indexes

- **RLS Enabled (`relrowsecurity = true`):** `order_items`, `payment_attempts`, `razorpay_webhook_events`, `payment_support_requests`
- **PostgREST Policies (`pg_policies`):** `[]` (`0` permissive policies; default-deny)
- **Unique Indexes Added on Existing Tables:**
  - `idx_orders_idempotency_key` on `public.orders(idempotency_key) WHERE idempotency_key IS NOT NULL`
  - `idx_payments_razorpay_payment_id_unique` on `public.payments(razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL`
- **New Table Constraints & Indexes:** Verified all PKs (`p`), FKs (`f`), unique constraints (`u`), check constraints (`c`), and secondary indexes (`idx_order_items_order_id`, `idx_payment_attempts_order_id`, `idx_payment_attempts_user_id`, `idx_payment_attempts_rzp_order`, `idx_payment_attempts_status`, `idx_rzp_webhook_payment_id`, `idx_payment_support_user`, `idx_payment_support_status`).

## 7. Before / After Production Row Counts

| Table | Before Migration | After Migration | After Live Tests & Cleanup |
|---|---:|---:|---:|
| `users` | 5 | 5 | 5 |
| `courses` | 12 | 12 | 12 |
| `orders` | 1 | 1 | 1 |
| `payments` | 1 | 1 | 1 |
| `enrollments` | 2 | 2 | 2 |
| `refunds` | 0 | 0 | 0 |
| `coupons` | 2 | 2 | 2 |

## 8. Live PostgreSQL Functional & Concurrency Tests

Executed using temporary test records (cleaned up completely afterward):

- Multi-course `order_items` insertion (`2` items): **PASS**
- Multiple `payment_attempts` per order: **PASS**
- Concurrent payment attempt protection (`SELECT ... FOR UPDATE` + placeholder attempt): **PASS** (`['blocked', 'created']`)
- Concurrent payment fulfillment protection (`SELECT ... FOR UPDATE` + `ON CONFLICT`): **PASS** (`['already_fulfilled', 'fulfilled']`)
- Unique `razorpay_payment_id` enforcement: **PASS** (`1` payment row)
- Webhook event deduplication (`ON CONFLICT (event_key) DO NOTHING RETURNING`): **PASS**
- Payment support request creation: **PASS**
- Foreign key enforcement (`23503` on invalid `order_id`): **PASS**
- RLS / privilege block for `anon` role (`42501` permission denied on `payment_attempts`): **PASS**

## 9. TypeScript, ESLint, Gate 1 & Production Build

- `node scripts/test_payment_lifecycle.mjs`: **PASS** (`16/16` hardening & concurrency scenarios)
- `npx tsc --noEmit`: **PASS** (`0` errors)
- `npm run lint`: **PASS** (`0` errors)
- `node scripts/gate_1_security_verification_suite.js`: **PASS** (`29/29`)
- `npm run build`: **PASS** (`36/36` static pages)

## 10. Post-Migration RBAC Verification (`npx next start -p 3010`)

- `/learning/orders` (student): `200`, `Pending Migration` banner: `false`
- `/admin/payments` (admin): `200`, `Pending Migration` banner: `false`
- `/admin/payments` (student): `307 -> /learning`
- `/admin/payments` (instructor): `307 -> /admin/courses`
- `/checkout/success?orderId=ord_test` (unauthenticated): `307 -> /login`
- `/checkout/success?orderId=nonexistent` (student): `307 -> /learning/orders`
- `POST /api/webhooks/razorpay` (missing signature): `400`
- `POST /api/webhooks/razorpay` (signature header without `RAZORPAY_WEBHOOK_SECRET` configured): `500` (fail-closed)

## 11. Razorpay Testing Status

- **Razorpay Mode:** TEST MODE enforced (`rzp_test_` prefix required by `getRazorpayConfig()`).
- **Live Razorpay TEST MODE Transactions:** **NOT TESTED** — `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not configured in `.env.local`.

## 12. Remaining Limitations

1. Configure `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `.env.local` (and Vercel staging/production) and run an end-to-end Razorpay Test Mode checkout + webhook verification.
2. `.env.local` was not modified, and no changes were committed, pushed, or deployed.
