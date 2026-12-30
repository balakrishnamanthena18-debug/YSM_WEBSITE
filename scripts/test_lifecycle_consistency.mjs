import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveCourseLifecycleState } from '../src/lib/learning/course-lifecycle.ts';

// 1. New student with no lessons completed -> NOT_STARTED
const s1 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 0,
  enrollmentStatus: 'active',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: false,
  lifecycleMigrationReady: true,
});
assert.equal(s1.state, 'NOT_STARTED');
assert.equal(s1.ctaLabel, 'Start Learning');
assert.equal(s1.progressPercentage, 0);

// 2. Partial completion -> IN_PROGRESS
const s2 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 2,
  enrollmentStatus: 'active',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: false,
  lifecycleMigrationReady: true,
});
assert.equal(s2.state, 'IN_PROGRESS');
assert.equal(s2.ctaLabel, 'Continue Learning');
assert.equal(s2.progressPercentage, 67);

// 3 & 4 & 9. 100% completion, no certificate, lifecycle migration unavailable -> CERTIFICATE_PENDING
const s4 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 3,
  courseProgressIsCompleted: true,
  enrollmentStatus: 'active',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: false,
  lifecycleMigrationReady: false,
});
assert.equal(s4.state, 'CERTIFICATE_PENDING');
assert.equal(s4.ctaLabel, 'View Completed Course');
assert.equal(s4.progressPercentage, 100);
assert.match(s4.pendingReason || '', /administrator/i);

// 5 & 10. Valid issued certificate + migration available -> CERTIFICATE_ISSUED
const s5 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 3,
  courseProgressIsCompleted: true,
  enrollmentStatus: 'active',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: true,
  lifecycleMigrationReady: true,
});
assert.equal(s5.state, 'CERTIFICATE_ISSUED');
assert.equal(s5.ctaLabel, 'View Completed Course');

// 6. Revoked certificate (no active issued cert) -> never treated as CERTIFICATE_ISSUED
const s6 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 3,
  courseProgressIsCompleted: true,
  enrollmentStatus: 'active',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: false,
  hasRevokedCertificate: true,
  lifecycleMigrationReady: true,
});
assert.equal(s6.state, 'CERTIFICATE_PENDING');
assert.notEqual(s6.state, 'CERTIFICATE_ISSUED');

// 7. Expired enrollment -> COMPLETED (not CERTIFICATE_PENDING)
const s7 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 3,
  courseProgressIsCompleted: true,
  enrollmentStatus: 'active',
  enrollmentExpiresAt: '2020-01-01T00:00:00Z',
  courseCertificateEligible: true,
  hasActiveIssuedCertificate: false,
  lifecycleMigrationReady: true,
});
assert.equal(s7.state, 'COMPLETED');
assert.equal(s7.isEnrollmentValid, false);

// 8. Course with certificate_eligible = false -> COMPLETED (not CERTIFICATE_PENDING)
const s8 = deriveCourseLifecycleState({
  totalRequiredLessons: 3,
  completedRequiredLessons: 3,
  courseProgressIsCompleted: true,
  enrollmentStatus: 'active',
  courseCertificateEligible: false,
  hasActiveIssuedCertificate: false,
  lifecycleMigrationReady: true,
});
assert.equal(s8.state, 'COMPLETED');

// Verify MyLearningTabsView no longer uses 'Resume Video'
const myTabsSrc = fs.readFileSync(path.resolve('src/components/learning/MyLearningTabsView.tsx'), 'utf8');
assert.doesNotMatch(myTabsSrc, /Resume Video/);
assert.match(myTabsSrc, /View Completed Course/);

// Verify StudentCertificatesClient handles pendingCertificates without telling completed students to repeat lessons
const stuCertSrc = fs.readFileSync(path.resolve('src/components/learning/StudentCertificatesClient.tsx'), 'utf8');
assert.match(stuCertSrc, /pendingCertificates/);
assert.match(stuCertSrc, /certificates\.length === 0 && pendingCertificates\.length === 0/);

console.log('ALL_LIFECYCLE_CONSISTENCY_TESTS_PASSED (10/10)');
