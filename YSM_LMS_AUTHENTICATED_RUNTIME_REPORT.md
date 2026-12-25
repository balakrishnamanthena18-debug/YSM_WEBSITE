# YSM LMS — Controlled Authenticated Dashboard Verification Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Database Target:** Supabase PostgreSQL `zktbvxkgupuqgunryvqg` (Transaction Pooler `:6543`, strict TLS)  
**Test Method:** Live `loginAction` Server Action (`POST /login`) + authenticated HTTP SSR & API checks with `ysm_session` cookie (`next dev --webpack` on `http://localhost:3000`, stopped cleanly after verification).

---

## Step 1 — Account Discovery (Read-Only)

Existing active accounts verified in PostgreSQL `users` table (no password hashes or personal data exposed):
- **Student:** `student@ysminfotech.com` (`usr_stud_001`, active, enrolled in `crs_python_for_ai` and `crs_sql`)
- **Instructor:** `instructor@ysminfotech.com` (`usr_inst_001`, active)
- **Admin:** `admin@ysminfotech.com` (`usr_admin_sys`, active) *(plus `demo73313@gmail.com` / `usr_admin_001`, not used)*

---

## Step 2 & 3 — Login & Role-Based Dashboard Verification

### Student (`student@ysminfotech.com`)

| Route / Check | Expected | Observed | Status |
| :--- | :--- | :--- | :--- |
| `loginAction` (`POST /login`) | `200` + `ysm_session` cookie | `200 OK`, `ysm_session` issued | **PASS** |
| `/learning` | `200` | `200 OK` (45,780 bytes, `hasError=false`) | **PASS** |
| `/learning/my-courses` | `200` | `200 OK` (35,036 bytes, `hasError=false`) | **PASS** |
| `/learning/courses/crs_sql` | `200` | `200 OK` (36,524 bytes, `hasError=false`) | **PASS** |
| `/admin` (unauthorized) | Rejected / redirected | `307` → `/learning` | **PASS** |
| `/admin/orders` (unauthorized) | Rejected / redirected | `307` → `/learning` | **PASS** |
| `/api/admin/dashboard/stats` (unauthorized) | `403` | `403 Forbidden` | **PASS** |

### Instructor (`instructor@ysminfotech.com`)

| Route / Check | Expected | Observed | Status |
| :--- | :--- | :--- | :--- |
| `loginAction` (`POST /login`) | `200` + `ysm_session` cookie | `200 OK`, `ysm_session` issued | **PASS** |
| `/admin/courses` | `200` | `200 OK` (135,534 bytes, `hasError=false`) | **PASS** |
| `/admin` (admin-only overview) | Redirected | `307` → `/admin/courses` | **PASS** |
| `/admin/orders` (financial, admin-only) | Rejected / redirected | `307` → `/admin/courses` | **PASS** |
| `/admin/coupons` (financial, admin-only) | Rejected / redirected | `307` → `/admin/courses` | **PASS** |
| `/api/admin/dashboard/stats` (admin-only) | `403` | `403 Forbidden` | **PASS** |

### Admin (`admin@ysminfotech.com`)

| Route / Check | Expected | Observed | Status |
| :--- | :--- | :--- | :--- |
| `loginAction` (`POST /login`) | `200` + `ysm_session` cookie | `200 OK`, `ysm_session` issued | **PASS** |
| `/admin` | `200` | `200 OK` (88,667 bytes, `hasError=false`) | **PASS** |
| `/admin/orders` | `200` | `200 OK` (33,887 bytes, `hasError=false`) | **PASS** |
| `/admin/coupons` | `200` | `200 OK` (34,991 bytes, `hasError=false`) | **PASS** |
| `/api/admin/dashboard/stats` | `200` JSON | `200 OK` (4,093 bytes JSON) | **PASS** |

---

## Step 4 — Functional & Hydration Notes

- **PostgreSQL Data Loading:** **PASS** — All authenticated SSR dashboards and `/api/admin/dashboard/stats` rendered live data from Supabase PostgreSQL with zero `DATABASE CONFIGURATION ERROR` or JSON fallback notices in `task-279.log`.
- **Server Errors:** **PASS** — Zero server errors during all authenticated `GET` dashboard/API requests. *(Three initial `POST /login 500` errors occurred only during script Flight payload formatting before the exact `_1_email`/`_1_password`/`0` format was matched.)*
- **Client-Side Browser Hydration Errors:** **NOT TESTED** — The `chrome_devtools` browser subagent could not connect because Chrome remote debugging (`DevToolsActivePort`) is not enabled on the host; SSR HTML responses had `hasError=false`.

---

## Database Write Audit & Integrity Confirmation

| Table | Before Test | After Test | Delta |
| :--- | ---: | ---: | ---: |
| `users` | 4 | 4 | `0` |
| `courses` | 12 | 12 | `0` |
| `enrollments` | 2 | 2 | `0` |
| `orders` | 1 | 1 | `0` |
| `payments` | 1 | 1 | `0` |
| `audit_logs` | 17 | 20 | **`+3`** *(only the 3 permitted `USER_LOGIN` rows for student, instructor, and admin)* |

Confirmed zero other database records were created, modified, or deleted, and no migrations, seed scripts, payment transactions, or deployments were executed.
