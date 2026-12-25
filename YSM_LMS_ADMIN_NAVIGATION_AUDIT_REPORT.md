# YSM LMS — Admin Sidebar Navigation Completeness Audit

**Date:** December 24, 2026  
**Scope:** Full audit of `/admin` routes, server actions, role/permission coverage, and sidebar navigation.

---

## 1. Existing `/admin` Routes & Permission Coverage

| Route | Component / Page | Allowed Roles | Permission Enforcement | Status |
| :--- | :--- | :--- | :--- | :---: |
| `/admin` | `LiveAdminDashboard` | `admin` | Server-side `getSession()`; redirects `instructor` → `/admin/courses` | **FUNCTIONAL** |
| `/admin/courses` | `CoursesTableView` | `admin`, `instructor` | Server-side `getSession()`; instructors see only assigned courses | **FUNCTIONAL** |
| `/admin/courses/create` | `CourseCreatorView` | `admin`, `instructor` | Inherited from `AdminLayout` + `createCourseAction` | **FUNCTIONAL** |
| `/admin/courses/[courseId]/edit` | `CourseEditorView` | `admin`, `instructor` | Server-side ownership check + `updateCourseAction` (`requireCourseOwnership`) | **FUNCTIONAL** |
| `/admin/courses/[courseId]/curriculum` | `CurriculumBuilderView` | `admin`, `instructor` | Server-side ownership check + section/lesson actions | **FUNCTIONAL** |
| `/admin/courses/[courseId]/batches` | `LiveBatchesView` | `admin`, `instructor` | Server-side ownership check + batch/session/attendance actions | **FUNCTIONAL** |
| `/admin/instructors` | `InstructorsManagementView` | `admin`, `instructor` | Inherited from `AdminLayout` | **FUNCTIONAL** |
| `/admin/students` | `StudentsRegistryView` | `admin` | Server-side `getSession()` (`role === 'admin'`) + `manualEnrollStudentAction` / `revokeStudentEnrollmentAction` | **FUNCTIONAL** |
| `/admin/orders` | `OrdersTable` | `admin` | Server-side `getSession()` (`role === 'admin'`) + `refundOrderAction` | **FUNCTIONAL** |
| `/admin/coupons` | `CouponsManagementView` | `admin` | Server-side `getSession()` (`role === 'admin'`) + `toggleCouponStatusAction` | **FUNCTIONAL** |

---

## 2. Proposed Navigation Audit (Implemented vs. Missing)

Per strict functional integrity rules, **only genuinely implemented routes are included in the sidebar**. Unimplemented features were **not** stubbed with fake or placeholder pages:

| Proposed Section & Item | Audit Result | Notes / Where Functionality Lives |
| :--- | :---: | :--- |
| **OVERVIEW → Dashboard** | **IMPLEMENTED** | `/admin` (`admin` only) |
| **OPERATIONS → Course Management** | **IMPLEMENTED** | `/admin/courses` (+ sub-routes `/create`, `/[courseId]/edit`, `/curriculum`, `/batches`) |
| **OPERATIONS → Categories & Programs** | **MISSING** | No `/admin/categories` route or category CRUD UI exists. |
| **OPERATIONS → Instructor Management** | **IMPLEMENTED** | `/admin/instructors` |
| **OPERATIONS → Student Management & Enrollments/Access** | **IMPLEMENTED** | Combined at `/admin/students` (`admin` only) |
| **COMMERCE → Orders & Refunds** | **IMPLEMENTED** | Combined at `/admin/orders` (`refundOrderAction` is on `/admin/orders`; no separate `/admin/refunds` route) |
| **COMMERCE → Payments & Transactions** | **MISSING (Standalone)** | Razorpay payment status is shown within `/admin/orders`; no separate `/admin/payments` route exists. |
| **COMMERCE → Coupons & Discounts** | **IMPLEMENTED** | `/admin/coupons` (`admin` only) |
| **ACADEMIC MANAGEMENT → Learning Materials** | **MISSING (Standalone)** | Managed per-course in `/admin/courses/[courseId]/curriculum`; no standalone `/admin/materials` route exists. |
| **ACADEMIC MANAGEMENT → Assignments & Assessments** | **MISSING** | Not implemented in `/admin`. |
| **ACADEMIC MANAGEMENT → Certificates** | **MISSING (Admin)** | Only student-facing `/learning/certificates` exists; no `/admin/certificates` route exists. |
| **ACADEMIC MANAGEMENT → Student Progress** | **MISSING (Admin)** | No `/admin/progress` reporting route exists. |
| **COMMUNICATION → Announcements** | **MISSING** | Not implemented in `/admin`. |
| **COMMUNICATION → Email Notifications** | **MISSING (Admin UI)** | Transactional Gmail SMTP works in `src/lib/email/mailer.ts`, but no `/admin/notifications` log/UI exists. |
| **COMMUNICATION → Contact Enquiries** | **MISSING (Admin UI)** | `/api/contact` sends enquiries via Gmail SMTP to `SMTP_USER`; no DB persistence or `/admin/enquiries` inbox exists. |
| **REPORTS & CONFIGURATION → Analytics & Reports** | **MISSING (Standalone)** | Live KPI summary is on `/admin`; no `/admin/analytics` or `/admin/reports` route exists. |
| **REPORTS & CONFIGURATION → Faculty & Roles** | **MISSING** | No RBAC role-assignment UI exists. |
| **REPORTS & CONFIGURATION → Website Content** | **MISSING** | No CMS route exists in `/admin`. |
| **REPORTS & CONFIGURATION → System Settings** | **MISSING** | No `/admin/settings` route exists. |
| **PORTALS → Student Learning View** | **IMPLEMENTED** | `/learning` |
| **PORTALS → Public Course Catalog** | **IMPLEMENTED** | `/courses` |

---

## 3. Navigation Changes Implemented

- Created **`src/components/admin/AdminSidebarNav.tsx`**:
  - Preserves the `#081716` dark sidebar identity and `#5BC4CC` / `#176B68` accents.
  - Uses `usePathname()` for active-route highlighting across `/admin`, `/admin/courses` (including `[courseId]` sub-routes), `/admin/courses/create`, `/admin/instructors`, `/admin/students`, `/admin/orders`, and `/admin/coupons`.
  - Adds a responsive mobile/tablet drawer toggle (`lg:hidden`) so the sidebar collapses cleanly on smaller viewports.
  - Displays a clear **Sign Out** button wired to `logoutAction`.
- Updated **`src/app/admin/layout.tsx`**:
  - Renders `AdminSidebarNav` while preserving the server-side `getSession()` check and `user.role === 'admin' && (...)` Commerce role gate (`SEC-FIN-001`).

---

## 4. Verification Results

| Check | Result | Evidence |
| :--- | :---: | :--- |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors |
| `npm run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | **29 / 29 (100%)** security tests passed (including `SEC-FIN-001`) |
| `npm run build` (`next build --webpack`) | **PASS** | Compiled cleanly; **38 / 38** static pages |
