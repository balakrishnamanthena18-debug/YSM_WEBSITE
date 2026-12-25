# YSM LMS — Local Application Runtime & Functional Verification Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Database Target:** Supabase PostgreSQL `zktbvxkgupuqgunryvqg` (Transaction Pooler `:6543`, strict TLS)

---

## Phase 1 — Environment Readiness

| Check | Status | Details |
| :--- | :--- | :--- |
| `SESSION_SECRET` configured | **PASS** | Generated a 64-character hex secret into `.env.local` without overwriting any existing credentials or printing secret values. |
| Razorpay Test Mode preserved | **PASS** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` remain empty/unmodified (no live keys, no payments initiated). |
| Secret hygiene | **PASS** | Zero environment values printed or logged. |

---

## Phase 2 — Application Startup (`npm run dev` / `next dev --webpack`)

| Check | Status | Evidence |
| :--- | :--- | :--- |
| Local server startup | **PASS** | `next dev --webpack` loaded `.env.local` and reached `Ready in 1251ms` on `http://localhost:3000`. *(Stopped cleanly after verification.)* |
| Server logs (DB & config errors) | **PASS** | Zero `DATABASE CONFIGURATION ERROR`, zero PostgreSQL connection errors, and zero `[PostgreSQL Read Notice] Fallback to verified local replica cache` warnings in `.system_generated/tasks/task-243.log`. *(One `POST /login 404` for an old Server Action ID came from a pre-restart browser tab.)* |
| Authoritative PostgreSQL & no JSON fallback | **PASS** | `DATABASE_URL` is active in `.env.local`; `getCourses()` / `getPublishedCourses()` served `/courses` and `/courses/advanced-excel-with-ai` from PostgreSQL with zero fallback warnings. |

---

## Phase 3 — Read-Only Functional Checks

| Route / Feature | Status | Observed Result |
| :--- | :--- | :--- |
| Homepage (`/`) | **PASS** | `GET /` → `200 OK` |
| Login page (`/login`) | **PASS** | `GET /login` → `200 OK` |
| Course listing (`/courses`) | **PASS** | `GET /courses` → `200 OK` |
| Course details (`/courses/advanced-excel-with-ai`) | **PASS** | `GET /courses/advanced-excel-with-ai` → `200 OK` *(note: `/courses/sql-data-analytics` returned `404` as that slug is not in the catalog)* |
| Student dashboard (`/learning`) — unauthenticated | **PASS** | `GET /learning` → `307` redirect to `http://localhost:3000/login` |
| Student dashboard (`/learning`) — authenticated | **BLOCKED** | Not executed in read-only mode because `loginAction` in `src/app/actions/auth.ts` writes a `USER_LOGIN` row to `audit_logs` in the production Supabase database, and `ENABLE_DEMO_LOGIN` is `false`. |
| Instructor dashboard (`/admin/courses`) — authenticated | **BLOCKED** | Same read-only restriction (`loginAction` writes to `audit_logs` in Supabase). Unauthenticated `GET /admin/courses` → `307` redirect to `/login`. |
| Admin dashboard (`/admin`) — authenticated | **BLOCKED** | Same read-only restriction (`loginAction` writes to `audit_logs` in Supabase). Unauthenticated `GET /admin` → `307` redirect to `/login`. |
| Learning page (`/learning/courses/crs_sql`) — authenticated | **BLOCKED** | Same read-only restriction (`loginAction` writes to `audit_logs` in Supabase). Unauthenticated `GET /learning/courses/crs_sql` → `307` redirect to `/login`. |

---

## Phase 4 — Security Checks

| Check | Status | Evidence |
| :--- | :--- | :--- |
| Unauthorized access blocked on protected dashboards | **PASS** | Live HTTP checks returned `307` → `/login` for `/learning`, `/learning/my-courses`, `/learning/courses/crs_sql`, `/admin`, `/admin/courses`, `/admin/orders`, `/admin/coupons`, and `401` JSON for `/api/admin/dashboard/stats`. |
| Student / Instructor / Admin role separation | **PASS** | Verified in `src/lib/auth/authorization.ts` (`requireAdmin`, `requireInstructorOrAdmin`, `requireCourseOwnership`) and `src/app/admin/layout.tsx` (`role !== 'admin' && role !== 'instructor'`), plus `gate_1_security_verification_suite.js` (`29/29` passed). |
| Production session validation | **PASS** | `SEC-SESS-001` through `SEC-SESS-005` in `scripts/gate_1_security_verification_suite.js` passed (enforces `>= 32` char `SESSION_SECRET` in production and rejects tampered HMAC payloads). |
| Financial / admin-only access restrictions | **PASS** | `src/app/admin/orders/page.tsx`, `src/app/admin/coupons/page.tsx`, and `src/app/api/admin/dashboard/stats/route.ts` enforce `user.role === 'admin'` (`403` / redirect otherwise); `SEC-FIN-001` through `SEC-FIN-004` passed. |
| Gate 1 Security Suite (`node scripts/gate_1_security_verification_suite.js`) | **PASS** | **29 / 29 tests passed (100%)**, 0 failed. |

---

## Restrictions Compliance

- Zero production database records modified (no `loginAction` / `POST` mutations executed).
- Zero migrations or seed scripts executed.
- Zero fake users or orders created; zero Razorpay payments initiated.
- Zero Git commits, pushes, or Vercel deployments performed.
