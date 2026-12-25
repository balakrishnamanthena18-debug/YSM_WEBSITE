# YSM LMS — Environment Configuration Readiness Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Mode:** Read-only inspection (no database connections, no SQL execution, no credential output)

---

## 1. Environment Variable Inventory (`src/`)

Every `process.env` reference in `src/`:

| Variable | Where Used | Required Locally? | Required in Production / Vercel? |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | `src/lib/db/postgres.ts` (`getCleanDatabaseUrl`) | Recommended (or `DIRECT_URL`) | **Mandatory** (Transaction Pooler `:6543`) |
| `DIRECT_URL` | `src/lib/db/postgres.ts` (`getCleanDatabaseUrl`) | Optional fallback when `DATABASE_URL` unset | Ignored by runtime (migrations only) |
| `SESSION_SECRET` | `src/lib/auth/session.ts` (`getSessionSecret`) | Optional (dev fallback active) | **Mandatory** (`>= 32` chars) |
| `ENABLE_DEMO_LOGIN` | `src/app/actions/auth.ts` (`demoLoginAction`) | Optional (`'true'` to enable demo login) | Must be `'false'` / unset (blocked when `NODE_ENV === 'production'`) |
| `NEXT_PUBLIC_ENABLE_DEMO_LOGIN` | `src/components/auth/LoginView.tsx` | Optional (`'true'` to show demo buttons) | Must be `'false'` / unset |
| `RAZORPAY_KEY_ID` | `src/app/actions/checkout.ts` | Required for checkout testing (`rzp_test_...`) | **Mandatory** |
| `RAZORPAY_KEY_SECRET` | `src/app/actions/checkout.ts` | Required for checkout & HMAC verification | **Mandatory** |
| `RAZORPAY_WEBHOOK_SECRET` | `src/app/api/webhooks/razorpay/route.ts` | Optional unless testing webhooks | **Mandatory** for webhook endpoint |
| `NODE_ENV`, `VERCEL`, `AWS_LAMBDA_FUNCTION_NAME`, `NEXT_PHASE` | `postgres.ts`, `session.ts`, `auth.ts`, `LoginView.tsx` | Runtime-managed | Runtime-managed |

---

## 2. Expected `DATABASE_URL` and `DIRECT_URL` Formats

In `src/lib/db/postgres.ts`:
- `getCleanDatabaseUrl()` trims whitespace, strips surrounding quotes, and requires length `> 10`.
- `isStrictPostgresRuntime()` (`VERCEL === '1' || NODE_ENV === 'production'`) accepts **only `DATABASE_URL`** (no fallback to `DIRECT_URL`).
- For Supabase project `zktbvxkgupuqgunryvqg`:
  - **`DATABASE_URL` (Supabase Transaction Pooler, port `6543`):**
    ```text
    postgresql://postgres.zktbvxkgupuqgunryvqg:[DB_PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres?pgbouncer=true
    ```
  - **`DIRECT_URL` (Direct PostgreSQL, port `5432`, local/migrations only):**
    ```text
    postgresql://postgres:[DB_PASSWORD]@db.zktbvxkgupuqgunryvqg.supabase.co:5432/postgres?sslmode=verify-full
    ```

---

## 3. Transaction Pooler & TLS Verification (`src/lib/db/postgres.ts`)

- **Pool Sizing:** `max: isServerless ? 2 : 10` (`isServerless` checks `VERCEL === '1' || AWS_LAMBDA_FUNCTION_NAME !== undefined`), `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`.
- **Pool Cache Invalidation:** `global._pgPool` is closed and recreated if `connectionString` changes (`global._pgPoolUrl !== connectionString`).
- **TLS Enforcement:** `ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true }` using the verified **Supabase Root 2021 CA** certificate (`CN=Supabase Root 2021 CA`, valid `2021-04-28` to `2031-04-26`).

---

## 4. `SESSION_SECRET` Validation & Production Fail-Closed Behavior

Verified in `src/lib/auth/session.ts`:
- **Production (`NODE_ENV === 'production' && NEXT_PHASE !== 'phase-production-build'`):** `SESSION_SECRET` is strictly mandatory and must be **`>= 32` characters**. Missing or short secrets throw `SECURITY MISCONFIGURATION: SESSION_SECRET must be configured with at least 32 characters in production.` `getSession()` catches this and returns `null` (fail-closed).
- **Cookie Flags:** `httpOnly: true`, `secure: process.env.NODE_ENV === 'production'`, `sameSite: 'lax'`, `maxAge: 604800` (7 days).
- **Local Development:** Falls back to `LOCAL_DEV_ONLY_SESSION_SECRET_DO_NOT_USE_IN_PRODUCTION_32CHARS!` only when `NODE_ENV !== 'production'`.

---

## 5. Razorpay Test-Mode Configuration

Verified in `src/app/actions/checkout.ts` and `src/app/api/webhooks/razorpay/route.ts`:
- **Checkout (`checkoutAction`):** Requires `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. If either is absent, orders remain `pending` with `paymentBlocked: true` and course access is withheld.
- **Signature Verification (`verifyPaymentAction`):** Computes HMAC-SHA256 of `${razorpayOrderId}|${razorpayPaymentId}` with `RAZORPAY_KEY_SECRET` and compares via `crypto.timingSafeEqual`.
- **Webhooks (`/api/webhooks/razorpay`):** Requires `RAZORPAY_WEBHOOK_SECRET` (returns `500` if unset) and verifies `x-razorpay-signature` via HMAC-SHA256 + `crypto.timingSafeEqual` (`400` if header missing, `401` if invalid).
- **Test Mode Requirement:** Use `rzp_test_...` for `RAZORPAY_KEY_ID` paired with its Test Mode `RAZORPAY_KEY_SECRET`.

---

## 6. `.env.local` Status & Git Protection

- **Current `.env.local` Variable Names (values omitted):**
  - `SESSION_SECRET` = EMPTY
  - `RAZORPAY_KEY_ID` = EMPTY
  - `RAZORPAY_KEY_SECRET` = EMPTY
  - `RAZORPAY_WEBHOOK_SECRET` = EMPTY
- **Missing from `.env.local`:** `DATABASE_URL` (and optionally `DIRECT_URL`, `ENABLE_DEMO_LOGIN`, `NEXT_PUBLIC_ENABLE_DEMO_LOGIN`).
- **Git Protection Verified:** `git check-ignore -v .env.local` → `.gitignore:34:.env*	.env.local`.

---

## 7. `.env.example` Verification

- [`.env.example`](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/.env.example) contains **safe placeholders only** (`[password]`, `[project-ref]`, `eyJhbGciOi...`, `rzp_test_...`, `your-random-32-character-or-longer-secret-key-here`).
- *Note:* `.env.example` also lists `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, and `NEXT_PUBLIC_APP_URL`, which are not currently referenced in `src/`.

---

## 8. Production / Vercel JSON Fallback Check

Confirmed **no silent JSON fallback can operate** when `VERCEL === '1' || NODE_ENV === 'production'`:
- `getDatabase()` and `saveDatabase()` in `src/lib/db/index.ts` immediately throw `DATABASE CONFIGURATION ERROR`.
- `shouldUsePostgres()` calls `assertDatabaseConfigured()`, failing closed if `DATABASE_URL` is missing or invalid.
- `getDatabaseAsync()` propagates PostgreSQL errors directly without falling back to JSON.
- All `pgUpsert*`, `pgDelete*`, and `pgLogAuditAction` functions call `requirePool()` and throw if unconfigured.

---

## 9. Remaining Configuration & Implementation Blockers

1. **Empty `.env.local`:** `DATABASE_URL`, `SESSION_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` must be populated before local PostgreSQL connectivity and Razorpay test-mode checkout can run.
2. **`.env.example` Ignored by `.gitignore`:** Line 34 of `.gitignore` (`.env*`) ignores `.env.example`; add `!.env.example` if you want it committed to GitHub.
3. **Unprovisioned Schema Features:** `quizzes`, `quiz_attempts`, `assignments`, `assignment_submissions`, `reviews`, and standalone `certificates` tables are not in `20261127000000_ysm_lms_production_schema.sql` and fail closed with `FEATURE_UNAVAILABLE` in PostgreSQL mode.
