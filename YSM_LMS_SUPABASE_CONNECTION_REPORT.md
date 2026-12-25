# YSM LMS — Supabase Connection & Configuration Verification Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Overall Status:** **`FULLY CONNECTED`** *(PostgreSQL database connectivity verified; see §4 for non-DB `.env.local` items `SESSION_SECRET` and Razorpay)*

---

## Summary of Verification Statuses

| # | Check | Status | Test Type |
| :-: | :--- | :--- | :--- |
| 1 | Supabase project URL | **PASS** | Configuration check |
| 2 | Supabase API key validation | **NOT USED** | Codebase & configuration check |
| 3 | PostgreSQL `DATABASE_URL` | **PASS** | Configuration + live connection test |
| 4 | Transaction Pooler (`:6543`) | **PASS** | Configuration + live connection test |
| 5 | TLS verification (`SUPABASE_ROOT_CA`) | **PASS** | Live connection test (`rejectUnauthorized: true`) |
| 6 | Database read-only query | **PASS** | Live SQL execution |
| 7 | Existing LMS tables accessible | **PASS** | Live SQL schema & row count check |
| 8 | Application PostgreSQL adapter | **PASS** | Static/TS check + live `pg` Pool test |
| 9 | JSON fallback protection | **PASS** | Code inspection (`index.ts`, `postgres.ts`) |

---

## 1. Environment Verification (`.env.local`, no secrets exposed)

- `NEXT_PUBLIC_SUPABASE_URL`: **SET** (`https://zktbvxkgupuqgunryvqg.supabase.co`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: **SET** (`len=208`)
- `SUPABASE_SERVICE_ROLE_KEY`: **SET** (`len=219`)
- `DATABASE_URL`: **SET** (`len=125`, `postgresql://postgres.zktbvxkgupuqgunryvqg@aws-1-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true`)
- `DIRECT_URL`: **SET** (`len=110`, `postgresql://postgres.zktbvxkgupuqgunryvqg@aws-1-ap-south-1.pooler.supabase.com:5432/postgres`)
- `ENABLE_DEMO_LOGIN` / `NEXT_PUBLIC_ENABLE_DEMO_LOGIN`: **SET** (`len=5`, i.e., `false`)
- `SESSION_SECRET`: **EMPTY** *(dev fallback active in `NODE_ENV !== 'production'`; required `>= 32` chars for production)*
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`: **EMPTY** *(checkout payment verification remains blocked until Test Mode keys are added)*

---

## 2. Configuration Checks vs. Live Connection Evidence

1. **Supabase project URL — PASS (Configuration Check):**  
   `NEXT_PUBLIC_SUPABASE_URL` is `https://zktbvxkgupuqgunryvqg.supabase.co`, matching project ref `zktbvxkgupuqgunryvqg`.
2. **Supabase API key validation — NOT USED (Codebase Inspection):**  
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are present in `.env.local`, but the application does not import `@supabase/supabase-js` or call Supabase REST/Auth endpoints; all database operations use `pg` directly.
3. **PostgreSQL `DATABASE_URL` — PASS (Configuration + Live Test):**  
   Targets `aws-1-ap-south-1.pooler.supabase.com` with user `postgres.zktbvxkgupuqgunryvqg` and database `postgres`.
4. **Transaction Pooler — PASS (Configuration + Live Test):**  
   Uses port `6543` with `?pgbouncer=true` and successfully executed read-only queries through the pooler.
5. **TLS verification — PASS (Live Connection Test):**  
   Connected using `pg` `Pool` with `ssl: { ca: <src/lib/db/supabase-root-ca.pem>, rejectUnauthorized: true }` (`Supabase Root 2021 CA`) with zero TLS errors.
6. **Database read-only query — PASS (Live SQL Execution):**
   - `SELECT 1 AS connection_test;` → `[{"connection_test":1}]`
   - `SELECT current_database(), current_user;` → `[{"current_database":"postgres","current_user":"postgres"}]`
7. **Existing LMS tables accessible — PASS (Live SQL Schema & Count Check):**  
   Found **19** `public` tables: `attendance_records`, `audit_logs`, `batch_enrollments`, `coupons`, `course_categories`, `course_progress`, `course_sections`, `courses`, `enrollments`, `instructor_profiles`, `lesson_progress`, `lessons`, `live_batches`, `live_sessions`, `orders`, `payments`, `refunds`, `student_profiles`, `users`.  
   Read-only row counts verified: `users = 4`, `courses = 12`, `enrollments = 2`, `orders = 1`.

---

## 3. Application & Fail-Closed Verification

8. **Application PostgreSQL adapter — PASS:**  
   `pg@8.23.1` and `@types/pg@8.23.1` are installed, `npx tsc --noEmit` passes cleanly, and `src/lib/db/postgres.ts` initializes `Pool` with the exact `SUPABASE_ROOT_CA` and `DATABASE_URL` configuration verified in the live test.
9. **JSON fallback protection — PASS:**  
   In `src/lib/db/index.ts` and `src/lib/db/postgres.ts`, `isStrictPostgresRuntime()` (`VERCEL === '1' || NODE_ENV === 'production'`) forces `getDatabase()`, `saveDatabase()`, `getDatabaseAsync()`, and `requirePool()` to throw `DATABASE CONFIGURATION ERROR` rather than falling back to local JSON.

---

## 4. Startup & Operational Notes

- **Local Development (`npm run dev`):** Ready to connect to Supabase PostgreSQL `zktbvxkgupuqgunryvqg` immediately (`SESSION_SECRET` uses local-only dev fallback when `NODE_ENV !== 'production'`).
- **Production (`next start` / Vercel):** Before running in production mode, set `SESSION_SECRET` (`>= 32` chars) in `.env.local` / Vercel environment variables.
- **Razorpay Checkout:** Remains in blocked/pending mode until `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are populated.
- **Safety Confirmed:** Zero database records were modified, zero migrations/seeds were executed, and zero secrets were printed or logged.
