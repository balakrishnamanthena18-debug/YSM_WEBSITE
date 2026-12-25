# YSM LMS — Student Lifecycle Production Migration Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Production Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **MIGRATED & VERIFIED**

---

## 1. Pre-Migration Backup & Hash Verification

- **Migration File:** [20261224000005_admin_lifecycle_notifications.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000005_admin_lifecycle_notifications.sql)
- **Verified SHA-256:** `1cd542a276a7dc23054d8dcf347e70e9bd4dbf3caa673b710c5e3ac334cc1171` (exact match to approved hash)
- **Backup Path:** `/Users/balakrishna/YSM_WEBSITE/backups/ysm_lms_pre_admin_notifications_20261224.sql`
- **Backup Size:** `307,559` bytes
- **Backup SHA-256:** `8f24e89d9a32adcdf34b0249b295aafa85b5d7170c18ab2dc47d98a8779e3225`
- **Backup Integrity:** `pg_dump --schema=public --no-owner --no-acl` (`PGSSLMODE=verify-full`); verified `PostgreSQL database dump` header and `PostgreSQL database dump complete` footer.

---

## 2. Migration Execution & Schema Verification

- **Applied Timestamp (UTC):** `2026-12-24T17:17:06.338Z` (inside `BEGIN ... COMMIT` transaction)
- **Table Created:** `public.admin_notifications` (`13` columns: `id`, `dedupe_key`, `event_type`, `title`, `message`, `student_id`, `order_id`, `payment_attempt_id`, `link_url`, `is_read`, `read_at`, `metadata`, `created_at`)
- **Constraints Verified:**
  - Primary Key: `admin_notifications_pkey`
  - Unique: `admin_notifications_dedupe_key_key`
  - Foreign Keys: `admin_notifications_student_id_fkey` (`users(id)`), `admin_notifications_order_id_fkey` (`orders(id)`), `admin_notifications_payment_attempt_id_fkey` (`payment_attempts(id)`)
  - Check: `admin_notifications_event_type_check`
- **Indexes Verified:** `admin_notifications_pkey`, `admin_notifications_dedupe_key_key`, `idx_admin_notifications_unread_created`, `idx_admin_notifications_event_type`
- **RLS Verified:** `relrowsecurity = true`; `0` permissive `pg_policies` (default-deny; server-side `postgres` pool only).
- **Existing Row Counts (Before / After):** `users: 5 / 5`, `courses: 12 / 12`, `orders: 1 / 1`, `payments: 1 / 1`, `enrollments: 2 / 2`, `admin_notifications: 0` (after temporary test cleanup).

---

## 3. Live Functional, Deduplication & Failure Tests

Executed using temporary test records (subsequently deleted, confirming `admin_notifications: 0`, `users: 5`):

- Registration notification insertion & `dedupe_key` deduplication: **PASS**
- Concurrent duplicate webhook notification deduplication (`Promise.all`): **PASS** (`[false, true]`)
- Persistent read/unread state (`is_read`, `read_at`): **PASS**
- Direct PostgREST `anon` access (`401`/`403`) and `SET LOCAL ROLE anon` (`42501`): **PASS**
- Simulated SMTP failure non-blocking behavior (user record persists when email fails): **PASS**

---

## 4. Quality Gates, Build & Post-Migration RBAC

- `node scripts/test_payment_lifecycle.mjs`: **PASS** (`16/16`)
- `node scripts/test_placement_security.mjs`: **PASS**
- `node scripts/test_student_lifecycle.mjs`: **PASS**
- `npx tsc --noEmit`: **PASS** (`0` errors)
- `npm run lint`: **PASS** (`0` errors)
- `node scripts/gate_1_security_verification_suite.js`: **PASS** (`29/29`)
- `npm run build`: **PASS** (`37/37` static pages)
- **Live RBAC (`npx next start -p 3022`):** `/admin` (`200` admin), `/admin/notifications` (`200` admin, pending-migration banner gone; `307` student/instructor), `/api/admin/lifecycle` (`401` unauth, `403` student/instructor, `200` admin).

---

## 5. Remaining Limitations

1. Live Razorpay TEST MODE transactions remain **NOT TESTED** until `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are configured in `.env.local`.
2. `.env.local` was not modified, and no changes were committed, pushed, or deployed.
