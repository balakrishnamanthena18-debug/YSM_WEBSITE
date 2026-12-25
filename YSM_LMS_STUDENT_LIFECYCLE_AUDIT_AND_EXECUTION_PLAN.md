# YSM Infotech LMS — Student Lifecycle, Acquisition & Payment Monitoring
## Phase 1 Audit & Phase 2 Architecture / Execution Plan

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`

---

## 1. Existing Implementation Inventory (Reused, Not Rebuilt)

- **Authentication & Registration ([auth.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/auth.ts), [session.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/auth/session.ts)):** `registerAction` validates name, email, 10-digit phone, and password, enforces unique email, assigns `role: 'student'`, creates an HMAC-SHA256 `ysm_session` cookie with `sessionVersion`, logs `USER_REGISTERED` to `public.audit_logs`, and triggers `sendWelcomeEmail()` non-blockingly.
- **Checkout & Payment Lifecycle ([lifecycle.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/payments/lifecycle.ts), [checkout.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/checkout.ts), [route.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/api/webhooks/razorpay/route.ts)):** Server-side quoting, idempotent `orders` + `order_items`, `payment_attempts` tracking, `SELECT ... FOR UPDATE` fulfillment, `razorpay_webhook_events` deduplication, `reconcileOrderPaymentStatus`, multi-course/partial refunds (`pgRefundOrder`), and `payment_support_requests`.
- **Portals & Queries:** Student `/learning` ([dashboard-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/learning/dashboard-queries.ts), [LearningDashboardView.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/learning/LearningDashboardView.tsx)), `/learning/orders`, `/admin/students`, `/admin/students/[studentId]` ([student-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/admin/student-queries.ts)), `/admin/payments`, and Gmail SMTP mailer ([mailer.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/mailer.ts), [templates.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/email/templates.ts)).

---

## 2. Current Registration-to-Payment Flow

```
Visitor -> /register (registerAction) -> users (role='student') + audit_logs (USER_REGISTERED) + Welcome Email
       -> /checkout (processCheckoutAction) -> orders (status='pending') + order_items + payment_attempts (created)
       -> Razorpay Modal -> verifyPaymentAction OR /api/webhooks/razorpay
       -> verifyAndFulfillPayment (FOR UPDATE) -> payments (captured) + orders (completed) + enrollments (active)
       -> On failure/abandon: payment_attempts (failed/cancelled/pending) -> /learning/orders (Retry / Reconcile / Support)
```

---

## 3. Current Student Dashboard Behaviour

- `/learning` renders KPI cards (`Total Enrolled`, `Currently Learning`, `Completed`, `Live Cohorts`, `E-Learning`, `Certificates`), `Continue Learning`, `Live Training`, `Announcements`, and `Certificates`.
- **Gap:** When a newly registered student has `0` enrollments, `/learning` shows zeroed KPI cards and empty panels rather than a guided onboarding experience, profile completion, recommended courses, and clear empty-state copy for My Courses, Orders, and Certificates.

---

## 4. Current Admin Visibility

- `/admin` displays basic totals (`totalStudents`, `totalOrders`, `totalRevenue`) without acquisition funnel cohorts, date/course/status filters, or payment-attempt failure visibility.
- `/admin/notifications` displays static SMTP configuration and template names rather than live registration/payment notifications with unread counts and read/unread state.
- Student 360 (`getStudent360Data`) displays enrollments, progress, orders, notes, and engagement, but lacks derived purchase lifecycle status, `payment_attempts`, and `payment_support_requests`.

---

## 5. Identified Gaps (Prioritized)

- **High-01:** No persistent admin notification center (`admin_notifications`) with unread count, read/unread state, and deduplicated registration/payment/support events.
- **High-02:** No automated admin email alerts for new registrations, payment failures, verification-pending events, or payment support requests (with webhook deduplication).
- **Medium-01:** Admin overview lacks **Student Acquisition & Payment Monitoring** metrics and date/course/status filters.
- **Medium-02:** Student Management & Student 360 lack derived purchase lifecycle status (`Newly registered`, `Registered - never purchased`, `Checkout initiated`, `Payment failed`, `Payment pending`, `Successfully purchased`, `Enrolled`, `Suspended`), failed `payment_attempts`, and `payment_support_requests`.
- **Medium-03:** Pre-purchase `/learning` dashboard lacks onboarding welcome experience, profile completion, recommended courses, and standardized empty states.
- **Low-01:** Ensure `refundOrderAction` sends `sendRefundInitiatedEmail` / `sendRefundCompletedEmail` appropriately without rolling back DB state on SMTP failure.

---

## 6. Database Changes (Additive Migration Prepared, NOT Applied)

Existing tables (`users`, `orders`, `order_items`, `payments`, `payment_attempts`, `payment_support_requests`, `enrollments`, `audit_logs`) cover all core lifecycle data. Only one additive table is needed for persistent read/unread & deduplicated admin notifications:
- `supabase/migrations/20261224000005_admin_lifecycle_notifications.sql` (`public.admin_notifications` with `dedupe_key UNIQUE`, `event_type`, `title`, `message`, `student_id`, `order_id`, `payment_attempt_id`, `link_url`, `is_read`, `read_at`, `metadata`, `created_at`, default-deny RLS).
- **Fallback before migration approval:** Notification queries gracefully fall back (`42P01`) to reading `audit_logs`, `payment_attempts`, and `payment_support_requests` in real time so the UI is immediately functional.

---

## 7. API & Server-Action Changes

- `src/lib/notifications/admin-notifications.ts`: `recordAdminNotification()`, `getAdminNotifications()`, `markNotificationReadAction()`, `markAllNotificationsReadAction()`.
- `src/lib/email/mailer.ts`: Add `sendAdminLifecycleAlertEmail()` (using existing `SMTP_USER` / `EMAIL_FROM` admin inbox and `buildAdminNotificationTemplate`) for registration, payment failure, verification pending, and support requests, with non-blocking error handling.
- Wire notification + admin alert triggers into `registerAction`, `reportCheckoutOutcomeAction`, `verifyPaymentAction`, `/api/webhooks/razorpay` (only when newly processed, never on duplicate webhooks), `submitPaymentSupportRequestAction`, and `refundOrderAction`.

---

## 8. Admin Dashboard, Student Management & Student 360 Changes

- `src/lib/admin/lifecycle-analytics.ts`: Real PostgreSQL acquisition & payment monitoring queries supporting date presets (`today`, `7d`, `30d`, `custom`), `courseId`, `paymentStatus`, and `registrationStatus` filters without double-counting `payment_attempts`.
- `src/app/admin/page.tsx` & `LiveAdminDashboard.tsx`: Embed the **Student Acquisition & Payment Monitoring** section with interactive filters.
- `src/app/admin/notifications/page.tsx` & `AdminNotificationsClient.tsx`: Live notification feed with unread badge, mark-read/mark-all-read, event filters, and Student 360 / Payments deep links.
- `src/lib/admin/student-queries.ts` & `Student360Client.tsx`: Add derived purchase lifecycle badge, `payment_attempts` table, `payment_support_requests`, and quick admin actions.

---

## 9. Student Dashboard Changes (`/learning`)

- Extend `getLearningDashboardData()` in `src/lib/learning/dashboard-queries.ts` to return `ordersCount`, `profileCompletionPct`, and `recommendedCourses` (from published `public.courses`) when `kpis.totalEnrolled === 0`.
- Update `LearningDashboardView.tsx` to render the pre-purchase onboarding experience (*"Welcome to YSM Infotech. Your learning journey starts here."*) while preserving 100% of existing post-purchase features.

---

## 10. Security & RBAC Requirements

- All admin queries, endpoints, and actions strictly enforce `requireAdmin()`.
- No service-role keys, payment signatures, or raw gateway secrets exposed in notifications, emails, or client props.
- Parameterized SQL (`$1`, `$2`, ...) across all new queries.

---

## 11. Test Strategy & Verification Sequence

1. Prepare additive migration `20261224000005_admin_lifecycle_notifications.sql` and verify SHA-256 (do not apply).
2. Implement notification service, admin email alerts, lifecycle analytics, Student 360 extensions, and `/learning` onboarding view.
3. Add automated lifecycle test suite `scripts/test_student_lifecycle.mjs` covering registration, payment failures/retries/webhooks, student pre/post-purchase dashboards, admin acquisition/notifications/Student 360, and email delivery/failure safety.
4. Run `node scripts/test_payment_lifecycle.mjs`, `node scripts/test_placement_security.mjs`, `node scripts/test_student_lifecycle.mjs`, `npx tsc --noEmit`, `npm run lint`, `node scripts/gate_1_security_verification_suite.js`, `npm run build`, and live RBAC verification.
5. Produce `YSM_LMS_STUDENT_LIFECYCLE_IMPLEMENTATION_REPORT.md`.

---

## 12. Production Risks & Rollback Considerations

- Until `20261224000005_admin_lifecycle_notifications.sql` is approved and applied, `admin_notifications` falls back (`42P01`) to read-only synthesis from `audit_logs`, `payment_attempts`, and `payment_support_requests` (read/unread persistence activates once the migration is applied).
- Rollback of application code is clean via `git checkout`; no existing production schema is altered.
