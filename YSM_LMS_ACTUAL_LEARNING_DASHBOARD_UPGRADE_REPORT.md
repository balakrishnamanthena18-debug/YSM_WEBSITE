# YSM LMS — Actual `/learning` Dashboard Upgrade Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **UPGRADED & VERIFIED**

---

## 1. Root Cause of Zero Metrics & Stale Announcements Message

1. **Zero Metrics (`0`s on `/learning`):**
   - `src/app/learning/page.tsx` previously did not check `user.role`. When logged in as an `admin` (`usr_admin_001` / `usr_admin_5786`) or `instructor` (`usr_inst_001`), who legitimately have `0` student enrollments, the page rendered a student-only empty state (`Total Enrollments: 0`, `Live Cohorts: 0`, `E-Learning Courses: 0`, `Certificates: 0`). Meanwhile, `usr_stud_001` (`student@ysminfotech.com`) has **2 active enrollments** (`enr_sample_001` `RECORDED_SELF_PACED` and `enr_sql_live_001` `LIVE_INSTRUCTOR_LED`).
   - Additionally, `pgGetEnrollmentsByStudentId` in [postgres.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/postgres.ts) filtered only `status = 'active'` (excluding `completed` enrollments and not checking `expires_at`).
2. **Stale Announcements Unavailable Message:**
   - `getAnnouncementsForLearningDashboard()` in [index.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/index.ts) was hardcoded to return `{ available: false, reason: 'Faculty announcements storage (announcements table) is not yet provisioned in PostgreSQL.' }` even though `public.announcements` was provisioned on December 24.
3. **Certificates Not Reading `public.certificates`:**
   - `pgGetCertificatesByStudentId()` in [postgres.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/postgres.ts) synthesized derived IDs from `enrollments WHERE status = 'completed'` instead of querying `public.certificates` (`status = 'issued'`).

---

## 2. Exact Queries & Changes Implemented

| File | Change |
| --- | --- |
| [dashboard-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/learning/dashboard-queries.ts) | New `getLearningDashboardData(user)` querying `enrollments` + `courses` + `course_progress` + `lessons` (last in-progress lesson) + `lesson_progress` + `live_batches` + `live_sessions` + `attendance_records` + `public.certificates` (`status = 'issued'`) + `public.announcements` (`status = 'published'` with role & course audience targeting). Excludes `suspended`, `expired`, and non-eligible enrollments from active access. |
| [postgres.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/postgres.ts) | Updated `pgGetCertificatesByStudentId(studentId)` to read real issued records from `public.certificates` (`WHERE student_id = $1 AND status = 'issued'`). |
| [index.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/db/index.ts) | Connected `getAnnouncementsForLearningDashboard()` to `public.announcements` (`status = 'published'`, `target_audience = 'all_students'`), with `42P01` fallback. |
| [LearningDashboardView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/learning/LearningDashboardView.tsx) & [page.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/learning/page.tsx) | Role-aware dashboard for **Student** (6 clickable KPIs, Continue Learning with thumbnails & last lesson, Live Training batches & meeting links, Faculty Announcements, Certificates), **Admin** (Administrator Portal View, LMS Operations snapshot, optional personal learning only if enrolled), and **Instructor** (Assigned Teaching Courses grid, Faculty Announcements, optional personal learning only if enrolled). |

---

## 3. Verification Results

- **Static & Security Checks:**
  - `npx tsc --noEmit`: **PASS** (0 errors)
  - `npm run lint`: **PASS** (0 errors)
  - `node scripts/gate_1_security_verification_suite.js`: **PASS** (29/29)
  - `npm run build`: **PASS** (37/37 static pages; `/learning` built cleanly)
- **Live Server & Role Checks (`npx next start -p 3008`):**
  - Unauthenticated `/learning`: `307` → `/login`
  - Student (`usr_stud_001`): `200` — displays `Total Enrolled: 2`, `Currently Learning: 2`, `Live Cohorts: 1`, `E-Learning: 1`, `Python for AI` (`Last lesson: Module 2: Control Statements & Loops`, `11%`), `SQL` (`0%`), `Live Training Batches (1)`, live `Faculty Announcements` (no stale message), and `Accredited Credentials (0)`.
  - Admin (`usr_admin_5786`): `200` — displays `Administrator Portal View`, `LMS Operations & Governance` (`12 published courses • 1 active students • 0 published announcements`), zero fabricated student metrics.
  - Instructor (`usr_inst_001`): `200` — displays `Faculty & Instructor Portal`, `Assigned Teaching Courses (12)`, zero fabricated student metrics.
- **Browser Visual & Responsive QA (Headless Chrome CDP):**
  - Student `1440×900` (`overflow: false`, `consoleErrors: []`): [learning_student_1440x900.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/learning_student_1440x900.png)
  - Student `390×844` (`overflow: false`, `consoleErrors: []`): [learning_student_390x844.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/learning_student_390x844.png)
  - Admin `1440×900` (`overflow: false`, `consoleErrors: []`): [learning_admin_1440x900.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/learning_admin_1440x900.png)
  - Instructor `1440×900` (`overflow: false`, `consoleErrors: []`): [learning_instructor_1440x900.png](file:///Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/learning_instructor_1440x900.png)

---

## 4. Remaining Limitations

- Production `public.announcements` and `public.certificates` currently have `0` rows, so `/learning` accurately renders empty states until an administrator publishes an announcement or issues a certificate.
- Scheduled announcements (`status = 'scheduled'`) are intentionally not auto-published because no background scheduler is configured.
