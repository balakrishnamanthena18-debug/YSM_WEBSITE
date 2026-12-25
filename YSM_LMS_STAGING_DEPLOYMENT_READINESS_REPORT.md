# YSM LMS — Staging Deployment Readiness Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Conclusion:** **`BLOCKED — ACTION REQUIRED`** *(all local build, security, PostgreSQL, and browser login/logout checks PASS; staging deployment requires Vercel project/env setup and committing/pushing the verified local recovery changes when you are ready)*

---

## 1. Logout Verification (`npm run start` + Playwright Chromium)

| Role | Logout Control | Post-Logout URL | `ysm_session` Cleared | Protected Route Revisit | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Student** (`student@ysminfotech.com`) | `button[title="Sign out of portal"]` | `http://localhost:3000/login` | `true` (`sessionAfter=false`) | `/learning` → `/login` | **PASS** |
| **Instructor** (`instructor@ysminfotech.com`) | `button[title="Sign out"]` | `http://localhost:3000/login` | `true` (`sessionAfter=false`) | `/admin/courses` → `/login` | **PASS** |
| **Admin** (`admin@ysminfotech.com`) | `button[title="Sign out"]` | `http://localhost:3000/login` | `true` (`sessionAfter=false`) | `/admin` → `/login` | **PASS** |

---

## 2. Vercel & Next.js Deployment Configuration

- **`.vercel/` & `vercel.json`:** Neither exists in `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`.
- **`next.config.ts`:** Contains `images: { qualities: [75, 90, 92] }`.
- **PostgreSQL Serverless Pooler (`src/lib/db/postgres.ts`):** Automatically detects `VERCEL === '1' || AWS_LAMBDA_FUNCTION_NAME !== undefined` and caps pool size to `max: 2` with `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`, and strict TLS (`ca: SUPABASE_ROOT_CA`, `rejectUnauthorized: true`).

---

## 3. Environment Variable Readiness (No Secret Values Exposed)

### Required for Vercel Staging / Preview Environment Variables

| Variable | Local `.env.local` Status | Staging Requirement | Notes |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **SET** (`len=127`) | **Mandatory** (Build + Runtime) | Verified targeting `postgres.zktbvxkgupuqgunryvqg` on `aws-1-ap-south-1.pooler.supabase.com:6543` (`?pgbouncer=true`). |
| `SESSION_SECRET` | **SET** (`len=64`) | **Mandatory** (`>= 32` chars) | `session.ts` enforces `>= 32` chars in `NODE_ENV === 'production'`. |
| `ENABLE_DEMO_LOGIN` | **SET** (`false`) | Set `false` | `demoLoginAction` is also hard-blocked when `NODE_ENV === 'production'`. |
| `NEXT_PUBLIC_ENABLE_DEMO_LOGIN` | **SET** (`false`) | Set `false` | Hides demo login buttons in `LoginView.tsx`. |
| `RAZORPAY_KEY_ID` | **EMPTY** | **Required for checkout** (`rzp_test_...`) | Must be **TEST MODE** key; checkout remains `paymentBlocked: true` while empty. |
| `RAZORPAY_KEY_SECRET` | **EMPTY** | **Required for checkout & verification** | Must be **TEST MODE** secret. |
| `RAZORPAY_WEBHOOK_SECRET` | **EMPTY** | **Required for `/api/webhooks/razorpay`** | Webhook endpoint returns `500` while empty. |
| `DIRECT_URL` | **SET** (`len=112`) | Optional (migrations only) | Ignored at runtime when `VERCEL === '1' \|\| NODE_ENV === 'production'`. |

---

## 4. Production Fail-Closed Database Verification

Confirmed in `src/lib/db/index.ts` and `src/lib/db/postgres.ts`:
- `isStrictPostgresRuntime()` returns `true` when `VERCEL === '1' || NODE_ENV === 'production'`.
- `getDatabase()`, `saveDatabase()`, `getDatabaseAsync()`, `shouldUsePostgres()`, and `requirePool()` fail closed with `DATABASE CONFIGURATION ERROR` if `DATABASE_URL` is missing or if any JSON disk fallback is attempted.

---

## 5. Parent `package-lock.json` Warning & Safe Resolution

- **Observed Warning:** `Next.js ignored package-lock.json in /Users/balakrishna because it is outside the current Git repository (/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE).`
- **Cause:** `/Users/balakrishna/package-lock.json` (`171,136` bytes) and `/Users/balakrishna/package.json` (`235` bytes) exist in your parent home directory.
- **Safe Resolution Options (not applied):**
  1. **Recommended (code-level, no home-dir changes):** Add `outputFileTracingRoot: path.join(__dirname)` in `next.config.ts` so Next.js scopes file tracing strictly to `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`.
  2. **Or (host-level):** Inspect `/Users/balakrishna/package.json` and `/Users/balakrishna/package-lock.json` and remove/move them only if they were created accidentally in your home directory.

---

## 6. Outstanding Actions Before Staging Deployment

1. **Link / Configure Vercel Project:** Connect the repository to Vercel (or run `vercel link`) and add `DATABASE_URL`, `SESSION_SECRET` (`>= 32` chars), `ENABLE_DEMO_LOGIN=false`, `NEXT_PUBLIC_ENABLE_DEMO_LOGIN=false`, and Razorpay **TEST MODE** variables (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
2. **Populate Razorpay Test Keys Locally (if testing checkout locally):** Add `rzp_test_...` credentials to `.env.local` without committing `.env.local`.
3. **Commit & Push Verified Changes:** Review `git status` / `git diff` and commit/push the restored PostgreSQL implementation when ready to deploy from Git.
