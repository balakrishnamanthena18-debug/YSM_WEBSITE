# YSM LMS — Final Browser QA Report (Post-Build)

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Server:** `npm run start` (`next start`, Next.js `16.3.8` production build, `http://localhost:3000`, stopped cleanly after QA)  
**Browser:** Headless Chromium via `playwright-core` (`1440x900` desktop & `390x844` mobile)

---

## 1. Public & Authenticated Route Results

| Route / Flow | Desktop (`1440x900`) | Mobile (`390x844`) | Console / Page Errors | Failed HTTP Requests | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/` (Homepage) | `200`, `overflow=false` | `200`, `overflow=false` | `0` | `0` | **PASS** *(see §2 on lazy images)* |
| `/courses` (Course listing) | `200`, `28` imgs (`0` broken), `overflow=false` | `200`, `28` imgs (`0` broken), `overflow=false` | `0` | `0` | **PASS** |
| `/courses/advanced-excel-with-ai` (Details) | `200`, `22` imgs (`0` broken), `overflow=false` | `200`, `22` imgs (`0` broken), `overflow=false` | `0` | `0` | **PASS** |
| `/login` (Login page) | `200`, `1` img (`0` broken), `overflow=false` | `200`, `1` img (`0` broken), `overflow=false` | `0` | `0` | **PASS** |
| Student Login (`student@ysminfotech.com`) | Redirected to `/learning` | — | `0` | `0` | **PASS** |
| `/learning` (Student dashboard) | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| `/learning/my-courses` | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| `/learning/courses/crs_sql` (Learning page) | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| Student → `/admin`, `/admin/orders` | Redirected to `/learning` | — | `0` | `0` | **PASS** |
| Instructor Login (`instructor@ysminfotech.com`) | Redirected to `/admin/courses` | — | `0` | `0` | **PASS** |
| `/admin/courses` (Instructor) | `200`, `21` imgs (`0` broken on nav), `overflow=false` | `200`, `21` imgs (`0` broken), `overflow=false` | `0` | `0` | **PASS** |
| Instructor → `/admin/orders`, `/admin/coupons` | Redirected to `/admin/courses` | — | `0` | `0` | **PASS** |
| Admin Login (`admin@ysminfotech.com`) | Redirected to `/admin` | — | `0` | `0` | **PASS** |
| `/admin` (Admin dashboard) | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| `/admin/courses` (Admin) | `200`, `overflow=false` | `200`, `21` imgs (`0` broken), `overflow=false` | `0` | `0` | **PASS** |
| `/admin/orders` (Admin) | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| `/admin/coupons` (Admin) | `200`, `0` broken imgs, `overflow=false` | `200`, `0` broken imgs, `overflow=false` | `0` | `0` | **PASS** |
| Logout UI click (`logoutAction`) | — | — | — | — | **NOT TESTED** *(icon button uses `title="Sign out"` / `title="Sign out of portal"` rather than text label; role isolation tested via separate browser contexts)* |

---

## 2. Browser Inspection Summary

- **React Hydration & Console Errors:** **PASS** — `0` console errors and `0` uncaught `pageerror` exceptions across all public, Student, Instructor, and Admin flows.
- **Network Requests:** **PASS** — `0` failed requests or HTTP `>= 400` responses across all tested routes.
- **Images & Assets:** **PASS (with lazy-load note)** — Zero HTTP `404`s; all SVG assets exist on disk (`public/images/companies/*.svg`, `public/logos/tools/*.svg`). Below-the-fold `loading="lazy"` images on `/` (`113` marquee/hero imgs) and initial `/admin/courses` (`10` tool icons before second visit) reported `naturalWidth === 0` prior to scroll/decode, and `0` broken images on `/courses`, `/courses/advanced-excel-with-ai`, `/login`, `/learning*`, `/admin`, `/admin/orders`, `/admin/coupons`, and mobile `/admin/courses`.
- **Responsive Layout (`1440x900` & `390x844`):** **PASS** — `overflow=false` (`scrollWidth === innerWidth`) on every tested page.

---

## 3. Workspace `package-lock.json` Warning Investigation

- **Warning:** `⚠ Warning: Next.js ignored package-lock.json in /Users/balakrishna because it is outside the current Git repository (/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE).`
- **Root Cause:** `/Users/balakrishna/package.json` (`235` bytes, `Nov 27 14:02`) and `/Users/balakrishna/package-lock.json` (`171,136` bytes, `Nov 27 14:10`) exist in the parent home directory `/Users/balakrishna/`. Next.js walks upward from the project directory, detects that parent lockfile, and ignores it because it sits outside the Git repo root.
- **Action Taken:** None (per instructions, no lockfiles were moved, deleted, or regenerated).

---

## 4. Database Safety & Integrity

- `users` (`4`), `courses` (`12`), `enrollments` (`2`), `orders` (`1`), and `payments` (`1`) remained **unchanged** (`0` mutations).
- `audit_logs` increased from `20` to `23` (`+3`), strictly corresponding to the 3 `USER_LOGIN` events for Student, Instructor, and Admin.
