import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const authActions = fs.readFileSync(path.join(root, 'src/app/actions/auth.ts'), 'utf8');
const checkoutActions = fs.readFileSync(path.join(root, 'src/app/actions/checkout.ts'), 'utf8');
const webhookRoute = fs.readFileSync(path.join(root, 'src/app/api/webhooks/razorpay/route.ts'), 'utf8');
const supportActions = fs.readFileSync(path.join(root, 'src/app/actions/payment-support.ts'), 'utf8');
const mailerLib = fs.readFileSync(path.join(root, 'src/lib/email/mailer.ts'), 'utf8');
const templatesLib = fs.readFileSync(path.join(root, 'src/lib/email/templates.ts'), 'utf8');
const adminNotifLib = fs.readFileSync(path.join(root, 'src/lib/notifications/admin-notifications.ts'), 'utf8');
const adminNotifActions = fs.readFileSync(path.join(root, 'src/app/actions/admin-notifications.ts'), 'utf8');
const lifecycleAnalytics = fs.readFileSync(path.join(root, 'src/lib/admin/lifecycle-analytics.ts'), 'utf8');
const lifecycleApi = fs.readFileSync(path.join(root, 'src/app/api/admin/lifecycle/route.ts'), 'utf8');
const learningDashQueries = fs.readFileSync(path.join(root, 'src/lib/learning/dashboard-queries.ts'), 'utf8');
const learningDashView = fs.readFileSync(path.join(root, 'src/components/learning/LearningDashboardView.tsx'), 'utf8');
const studentQueries = fs.readFileSync(path.join(root, 'src/lib/admin/student-queries.ts'), 'utf8');
const student360Client = fs.readFileSync(path.join(root, 'src/components/admin/Student360Client.tsx'), 'utf8');
const adminAcqSection = fs.readFileSync(path.join(root, 'src/components/admin/AdminAcquisitionSection.tsx'), 'utf8');
const migSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261224000005_admin_lifecycle_notifications.sql'), 'utf8');

// 1. Registration & Welcome Email Non-Blocking + Admin Notification
assert.match(authActions, /role:\s*'student'/);
assert.match(authActions, /Unable to complete registration with these details/);
assert.match(authActions, /sendWelcomeEmail[\s\S]*\.catch\(\(\) => \{\}\)/);
assert.match(authActions, /recordAdminNotification\([\s\S]*NEW_REGISTRATION/);
assert.match(authActions, /sendAdminLifecycleAlertEmail/);

// 2. Payment Lifecycle Notifications & Webhook Deduplication
assert.match(checkoutActions, /PAYMENT_FAILED/);
assert.match(checkoutActions, /PAYMENT_VERIFICATION_PENDING/);
assert.match(checkoutActions, /PAYMENT_CAPTURED/);
assert.match(webhookRoute, /if \(n\.inserted\)/);
assert.match(webhookRoute, /PAYMENT_CAPTURED/);
assert.match(webhookRoute, /PAYMENT_FAILED/);
assert.match(supportActions, /PAYMENT_SUPPORT_REQUEST/);

// 3. Admin Notification Center & Migration
assert.match(adminNotifLib, /ON CONFLICT \(dedupe_key\) DO NOTHING/);
assert.match(adminNotifLib, /isUndefinedTableError/);
assert.match(adminNotifActions, /await requireAdmin\(\)/);
assert.match(migSql, /ENABLE ROW LEVEL SECURITY/);

// 4. Student Dashboard Pre-Purchase Onboarding & Empty States
assert.match(learningDashQueries, /purchasesCount/);
assert.match(learningDashQueries, /profileCompletionPct/);
assert.match(learningDashQueries, /recommendedCourses/);
assert.match(learningDashView, /Welcome to YSM Infotech\. Your learning journey starts here\./);
assert.match(learningDashView, /You haven't enrolled in a course yet\./);
assert.match(learningDashView, /Your orders will appear here\./);
assert.match(learningDashView, /Certificates you earn will appear here\./);

// 5. Admin Acquisition, Filters, Student 360 & RBAC
assert.match(lifecycleApi, /session\.user\.role !== 'admin'/);
assert.match(lifecycleAnalytics, /derivePurchaseStage/);
assert.match(adminAcqSection, /Student Acquisition &amp; Payment Monitoring/);
assert.match(studentQueries, /purchaseStage/);
assert.match(studentQueries, /paymentAttempts/);
assert.match(student360Client, /Purchase Lifecycle Stage/);

// 6. All Email Templates & Admin Alert Mailer Present
for (const fn of [
  'buildWelcomeTemplate',
  'buildOrderConfirmationTemplate',
  'buildPaymentFailureTemplate',
  'buildPaymentVerificationPendingTemplate',
  'buildPaymentConfirmationTemplate',
  'buildEnrollmentConfirmationTemplate',
  'buildRefundInitiatedTemplate',
  'buildRefundCompletedTemplate',
  'buildSupportRequestReceivedTemplate',
  'buildAdminNotificationTemplate',
]) {
  assert.match(templatesLib, new RegExp(`export function ${fn}\\(`));
}
assert.match(mailerLib, /export async function sendAdminLifecycleAlertEmail\(/);

console.log('PASS: Student Lifecycle, Acquisition & Payment Monitoring verification suite (all assertions passed).');
