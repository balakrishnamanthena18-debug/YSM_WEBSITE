# YSM LMS — Production Database Migration Report

**Date:** December 19, 2026  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **MIGRATIONS APPLIED & VERIFIED (ALL CHECKS PASSED)**

---

## 1. Pre-Migration Backup

- **Backup File:** `/Users/balakrishna/YSM_WEBSITE/backups/pre_migration_zktbvxkgupuqgunryvqg_20261219_214606.sql`
- **Method:** `pg_dump --schema=public --no-owner --no-acl` over strict TLS (`PGSSLMODE=verify-full`, `supabase-root-ca.pem`)
- **Size:** `247,781` bytes
- **SHA-256:** `5897370603c43e0a143c41904e789f8e5585c9bf906cd5f91a22a9b823011e4a`
- **Verified Tables in Dump:** `19`

---

## 2. Migration Execution & Schema Verification

### Migration 1: `supabase/migrations/20261219000000_password_reset_tokens.sql`
- **Execution:** `psql -v ON_ERROR_STOP=1` → **PASS** (`EXIT: 0`)
- **Table `password_reset_tokens`:** `6` columns (`id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`)
- **Constraints:** `password_reset_tokens_pkey` (PK), `password_reset_tokens_token_hash_key` (UNIQUE), `password_reset_tokens_user_id_fkey` (FK → `users(id) ON DELETE CASCADE`)
- **Indexes:** `idx_password_reset_tokens_user_id`, `idx_password_reset_tokens_expires_at`, `password_reset_tokens_pkey`, `password_reset_tokens_token_hash_key`
- **RLS:** Enabled (`rowsecurity = t`, zero public/anon policies)

### Migration 2: `supabase/migrations/20261219000001_password_recovery_hardening.sql`
- **Execution:** `psql -v ON_ERROR_STOP=1` → **PASS** (`EXIT: 0`)
- **Table `auth_rate_limits`:** `4` columns (`bucket_key`, `hit_count`, `window_expires_at`, `updated_at`), RLS enabled (`rowsecurity = t`)
- **Column `users.session_version`:** `integer NOT NULL DEFAULT 1`

---

## 3. Existing Data Integrity & `session_version` Verification

| Check | Observed Value | Status |
| :--- | :--- | :---: |
| `users` count | `4` (unchanged) | **PASS** |
| `courses` count | `12` (unchanged) | **PASS** |
| `enrollments` count | `2` (unchanged) | **PASS** |
| `orders` count | `1` (unchanged) | **PASS** |
| `payments` count | `1` (unchanged) | **PASS** |
| `public` tables count | `21` (`19` original + `2` new) | **PASS** |
| Existing `users.session_version` | All `4` users (`usr_stud_001`, `usr_inst_001`, `usr_admin_001`, `usr_admin_sys`) = `1` | **PASS** |

---

## 4. Post-Migration Functional & Security Verification

- **Live SQL Operations (`BEGIN ... ROLLBACK`):** **PASS**
  - Tested `auth_rate_limits` atomic `INSERT ... ON CONFLICT DO UPDATE` (`1..6` hit counts) and `password_reset_tokens` single-use consumption + `users.session_version` increment (`1 -> 2`) + reuse rejection (`0` rows) on a temporary synthetic user inside a rolled-back transaction (zero test rows persisted; zero client passwords touched).
- **Existing LMS Login & Role Authorization (`next start -p 3003` + Playwright):** **PASS**
  - **Student (`student@ysminfotech.com`):** Login → `/learning`; `/admin` rejected (`→ /learning`).
  - **Instructor (`instructor@ysminfotech.com`):** Login → `/admin/courses`; `/admin/orders` rejected (`→ /admin/courses`).
  - **Admin (`admin@ysminfotech.com`):** Login → `/admin`.

---

## 5. Remaining Blockers (Non-Migration)

1. **Email Delivery Configuration:** `APP_URL`, `RESEND_API_KEY`, and `EMAIL_FROM` are not yet set in `.env.local` / Vercel, so password-reset emails will not be delivered until configured.
2. **Razorpay Test Keys & Vercel Deployment:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` remain empty in `.env.local` (test mode); repository changes remain uncommitted locally until you approve Git commit/push and Vercel deployment.
