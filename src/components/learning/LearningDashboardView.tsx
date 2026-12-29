import React from 'react';
import Link from 'next/link';
import type { LearningDashboardPayload } from '@/lib/learning/dashboard-queries';
import { Container } from '@/components/ui/Container';

export function LearningDashboardView({ data }: { data: LearningDashboardPayload }) {
  const { user, kpis, continueLearning, liveTraining, announcements, certificates } = data;
  const isAdmin = user.role === 'admin';
  const isInstructor = user.role === 'instructor';
  const isPrePurchaseStudent = user.role === 'student' && kpis.totalEnrolled === 0;
  const showPersonalLearning = (user.role === 'student' && !isPrePurchaseStudent) || kpis.totalEnrolled > 0;

  const kpiCards = [
    {
      label: 'Total Enrolled',
      value: kpis.totalEnrolled,
      hint: 'Eligible active & completed',
      href: '/learning/my-courses',
      accent: 'text-[#082734]',
    },
    {
      label: 'Currently Learning',
      value: kpis.currentlyLearning,
      hint: 'In-progress programs',
      href: '#continue-learning',
      accent: 'text-[#094860]',
    },
    {
      label: 'Completed',
      value: kpis.completedPrograms,
      hint: 'Finished curriculum',
      href: '/learning/my-courses',
      accent: 'text-emerald-700',
    },
    {
      label: 'Live Cohorts',
      value: kpis.liveCoursesCount,
      hint: 'Instructor-led batches',
      href: '#live-training',
      accent: 'text-emerald-700',
    },
    {
      label: 'E-Learning',
      value: kpis.eLearningCoursesCount,
      hint: 'Self-paced video tracks',
      href: '#continue-learning',
      accent: 'text-[#062C3C]',
    },
    {
      label: 'Certificates',
      value: kpis.certificatesCount,
      hint: 'Verified credentials',
      href: '/learning/certificates',
      accent: 'text-[#094860]',
    },
  ];

  return (
    <div className="py-8 sm:py-10 bg-[#F2F8FA]">
      <Container>
        {/* Role-Aware Masthead */}
        <div className="bg-white rounded-2xl border border-[#D7E7ED] p-6 sm:p-8 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
                {isAdmin
                  ? 'Administrator Portal View'
                  : isInstructor
                  ? 'Faculty & Instructor Portal'
                  : 'YSM Infotech Learning Portal'}
              </span>
              <span className="px-2 py-0.5 rounded bg-[#F2F8FA] border border-[#D7E7ED] font-mono text-[10px] font-bold uppercase text-[#062C3C]">
                {user.role}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#082734]">
              Welcome back, {user.name}
            </h1>
            <p className="text-xs sm:text-sm text-[#4C6670] max-w-2xl leading-relaxed">
              {isAdmin
                ? 'Signed in as an LMS administrator. Access operations, student engagement, and course management below, or review your personal learning if enrolled.'
                : isInstructor
                ? 'Signed in as faculty. Manage your assigned courses and curriculum or review published faculty announcements.'
                : 'Continue your enrolled courses, join scheduled live instructor-led cohorts, and access verified completion certificates.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isAdmin && (
              <>
                <Link
                  href="/admin"
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#062C3C] text-white hover:bg-[#062C3C]"
                >
                  Open Admin Dashboard &rarr;
                </Link>
                <Link
                  href="/admin/student-engagement"
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649]"
                >
                  Student Engagement
                </Link>
              </>
            )}
            {isInstructor && (
              <Link
                href="/admin/courses"
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649]"
              >
                Manage Assigned Courses &rarr;
              </Link>
            )}
            {user.role === 'student' && (
              <>
                <Link
                  href="/learning/my-courses"
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649]"
                >
                  My Courses &rarr;
                </Link>
                <Link
                  href="/courses"
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#082734] bg-[#F2F8FA] border border-[#D7E7ED] hover:bg-[#EBF6F9]"
                >
                  Explore Catalog
                </Link>
              </>
            )}
          </div>
        </div>

        {/* Admin Overview Strip (Admin Only) */}
        {isAdmin && data.adminOverview && (
          <div className="bg-[#062C3C] text-white rounded-2xl p-6 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#38BDF8]">
                Administration Snapshot
              </span>
              <h2 className="text-base font-bold">LMS Operations &amp; Governance</h2>
              <p className="text-xs text-[#D7E7ED]">
                {data.adminOverview.publishedCourses} published courses &bull;{' '}
                {data.adminOverview.activeStudents} active students &bull;{' '}
                {data.adminOverview.publishedAnnouncements} published announcements
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Link
                href="/admin/courses"
                className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
              >
                Courses
              </Link>
              <Link
                href="/admin/announcements"
                className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
              >
                Announcements
              </Link>
              <Link
                href="/admin/certificates"
                className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
              >
                Certificates
              </Link>
            </div>
          </div>
        )}

        {/* Instructor Assigned Courses Strip (Instructor Only) */}
        {isInstructor && (
          <div className="bg-white rounded-2xl border border-[#D7E7ED] p-6 mb-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[#082734]">
                  Assigned Teaching Courses ({data.instructorCourses.length})
                </h2>
                <p className="text-xs text-[#4C6670]">
                  Courses assigned to your faculty profile in PostgreSQL.
                </p>
              </div>
              <Link href="/admin/courses" className="text-xs font-bold text-[#094860] hover:underline">
                Course Studio &rarr;
              </Link>
            </div>
            {data.instructorCourses.length === 0 ? (
              <p className="text-xs text-[#4C6670]">No courses are currently assigned to your account.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.instructorCourses.map((c) => (
                  <Link
                    key={c.id}
                    href={`/admin/courses/${c.id}/curriculum`}
                    className="p-4 rounded-xl border border-[#D7E7ED] hover:border-[#094860] bg-[#F2F8FA] transition-colors space-y-1"
                  >
                    <div className="text-[10px] font-mono uppercase font-bold text-[#094860]">
                      {c.categoryName} &bull; {c.isPublished ? 'Published' : 'Draft'}
                    </div>
                    <div className="text-sm font-bold text-[#082734]">{c.title}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Pre-Purchase Student Onboarding Experience */}
        {isPrePurchaseStudent && (
          <div className="space-y-8 mb-8">
            <div className="bg-white rounded-2xl border border-[#D7E7ED] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#094860] block">
                  Getting Started
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-[#082734]">
                  Welcome to YSM Infotech. Your learning journey starts here.
                </h2>
                <p className="text-xs sm:text-sm text-[#4C6670] leading-relaxed">
                  Explore our industry-focused Data, AI, and Cloud programs, complete checkout
                  securely, and unlock live instructor-led cohorts, hands-on labs, and certificates.
                </p>
              </div>

              <div className="w-full lg:w-64 rounded-xl border border-[#D7E7ED] bg-[#F2F8FA] p-4 space-y-2 shrink-0">
                <div className="flex items-center justify-between text-xs font-semibold text-[#082734]">
                  <span>Profile Completion</span>
                  <span className="font-mono text-[#094860]">{data.profileCompletionPct}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#D7E7ED] overflow-hidden">
                  <div
                    className="h-full bg-[#094860] rounded-full"
                    style={{ width: `${data.profileCompletionPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#4C6670]">
                  Registered account active &bull; Ready to enroll
                </p>
              </div>
            </div>

            {/* Zero-Course Summary Counters + Honest Empty States */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                { label: 'Enrolled Courses', value: 0, empty: "You haven't enrolled in a course yet.", href: '/learning/my-courses' },
                { label: 'Completed Courses', value: 0, empty: 'Complete lessons to track progress.', href: '/learning/my-courses' },
                { label: 'Certificates', value: 0, empty: 'Certificates you earn will appear here.', href: '/learning/certificates' },
                { label: 'Purchases', value: kpis.purchasesCount, empty: 'Your orders will appear here.', href: '/learning/orders' },
              ].map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  className="p-4 rounded-2xl bg-white border border-[#D7E7ED] hover:border-[#094860]/50 transition-colors block"
                >
                  <span className="text-[10px] font-mono uppercase font-bold text-[#4C6670] block">
                    {c.label}
                  </span>
                  <span className="text-2xl font-bold text-[#082734] mt-1 block">{c.value}</span>
                  <span className="text-[11px] text-[#4C6670] mt-1 block">{c.empty}</span>
                </Link>
              ))}
            </div>

            {/* How to Get Started */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { step: '01', title: 'Explore Available Courses', desc: 'Compare live instructor-led cohorts and self-paced e-learning tracks.' },
                { step: '02', title: 'Complete Secure Checkout', desc: 'Review syllabus and enroll securely using Razorpay checkout.' },
                { step: '03', title: 'Start Learning & Labs', desc: 'Access structured lessons, live sessions, and completion certificates.' },
              ].map((s) => (
                <div key={s.step} className="rounded-2xl bg-white border border-[#D7E7ED] p-5 space-y-1.5">
                  <span className="font-mono text-[11px] font-bold text-[#094860]">{s.step}</span>
                  <h3 className="text-sm font-bold text-[#082734]">{s.title}</h3>
                  <p className="text-xs text-[#4C6670] leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>

            {/* Recommended Published Programs */}
            {data.recommendedCourses.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-[#D7E7ED]">
                  <h2 className="text-base sm:text-lg font-bold text-[#082734]">
                    Recommended Programs
                  </h2>
                  <Link href="/courses" className="text-xs font-semibold text-[#094860] hover:underline">
                    Browse Full Catalog &rarr;
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {data.recommendedCourses.map((c) => (
                    <Link
                      key={c.id}
                      href={`/courses/${c.slug}`}
                      className="rounded-2xl bg-white border border-[#D7E7ED] hover:border-[#094860] p-5 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div>
                        <span className="text-[10px] font-mono uppercase font-bold text-[#094860] block">
                          {c.categoryName}
                        </span>
                        <h3 className="text-sm font-bold text-[#082734] mt-1">{c.title}</h3>
                        <p className="text-xs text-[#4C6670] mt-1">{c.duration}</p>
                      </div>
                      <div className="pt-2 border-t border-[#F2F8FA] flex items-center justify-between text-xs">
                        <span className="font-bold text-[#082734]">
                          &#8377;{c.discountPrice.toLocaleString('en-IN')}
                        </span>
                        <span className="font-semibold text-[#094860]">View Program &rarr;</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Support & Orders Quick Strip */}
            <div className="rounded-2xl bg-white border border-[#D7E7ED] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-[#082734]">Need help choosing a program or checking a payment?</h3>
                <p className="text-xs text-[#4C6670] mt-0.5">
                  Review your order &amp; payment attempts or contact YSM Infotech admissions support.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <Link
                  href="/learning/orders"
                  className="px-4 py-2 rounded-xl border border-[#D7E7ED] text-xs font-semibold text-[#082734] hover:bg-[#F2F8FA]"
                >
                  Orders &amp; Payments
                </Link>
                <Link
                  href="/contact"
                  className="px-4 py-2 rounded-xl bg-[#082734] text-white text-xs font-semibold hover:bg-[#094860]"
                >
                  Contact Support
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Clickable Learning Overview KPIs (Shown for Students, or Admin/Instructor with genuine enrollments) */}
        {showPersonalLearning && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 mb-8">
            {kpiCards.map((card) => (
              <Link
                key={card.label}
                href={card.href}
                className="p-4 rounded-2xl bg-white border border-[#D7E7ED] hover:border-[#094860]/50 transition-colors block"
              >
                <span className="text-[10px] font-mono uppercase font-bold text-[#4C6670] block mb-1">
                  {card.label}
                </span>
                <span className={`text-2xl font-bold block ${card.accent}`}>{card.value}</span>
                <span className="text-[10.5px] text-[#4C6670] mt-1 block">{card.hint}</span>
              </Link>
            ))}
          </div>
        )}

        {data.restrictedEnrollmentsCount > 0 && (
          <div className="mb-6 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
            {data.restrictedEnrollmentsCount} enrollment(s) on your account are currently suspended or expired and are excluded from active course access.
          </div>
        )}

        {/* Main Two-Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column (8 cols) */}
          <div className="lg:col-span-8 space-y-8">
            {showPersonalLearning && (
              <>
                {/* Continue Learning */}
                <section id="continue-learning" className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-[#D7E7ED]">
                    <h2 className="text-base sm:text-lg font-bold text-[#082734]">
                      Continue Learning ({continueLearning.length})
                    </h2>
                    <Link
                      href="/learning/my-courses"
                      className="text-xs font-semibold text-[#094860] hover:underline"
                    >
                      All Programs &rarr;
                    </Link>
                  </div>

                  {continueLearning.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#D7E7ED] p-7 text-center space-y-2">
                      <p className="text-xs text-[#4C6670]">
                        You do not have any active or completed course enrollments yet.
                      </p>
                      <Link
                        href="/courses"
                        className="inline-block text-xs font-bold text-[#094860] hover:underline"
                      >
                        Browse Course Catalog &rarr;
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {continueLearning.map((item) => (
                        <div
                          key={item.enrollmentId}
                          className="p-4 sm:p-5 rounded-2xl bg-white border border-[#D7E7ED] flex flex-col sm:flex-row gap-4 sm:items-center justify-between"
                        >
                          <div className="flex items-start gap-4 min-w-0 flex-1">
                            <div className="w-20 h-14 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] overflow-hidden shrink-0 flex items-center justify-center">
                              {item.thumbnailUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={item.thumbnailUrl}
                                  alt={item.title}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] font-mono font-bold text-[#094860]">
                                  YSM
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span className="font-mono text-[10px] font-bold uppercase text-[#094860] bg-[#F2F8FA] px-2 py-0.5 rounded border border-[#D7E7ED]">
                                  {item.categoryName}
                                </span>
                                {item.isCompleted ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                    Completed
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-[#4C6670]">
                                    {item.deliveryType === 'LIVE_INSTRUCTOR_LED'
                                      ? 'Live Cohort'
                                      : 'Self-Paced'}
                                  </span>
                                )}
                              </div>

                              <h3 className="text-sm sm:text-base font-bold text-[#082734] truncate">
                                {item.title}
                              </h3>

                              {item.lastLessonTitle && !item.isCompleted && (
                                <p className="text-[11px] text-[#4C6670] truncate mt-0.5">
                                  Last lesson: <span className="font-medium">{item.lastLessonTitle}</span>
                                </p>
                              )}

                              <div className="mt-2.5 max-w-md">
                                <div className="flex items-center justify-between text-[11px] text-[#4C6670] mb-1">
                                  <span>
                                    {item.completedLessons}/{item.totalLessons} lessons completed
                                  </span>
                                  <span className="font-bold text-[#082734]">
                                    {item.progressPercentage}%
                                  </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-[#D7E7ED] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      item.isCompleted ? 'bg-emerald-600' : 'bg-[#094860]'
                                    }`}
                                    style={{ width: `${item.progressPercentage}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0">
                            <Link
                              href={`/learning/courses/${item.courseId}`}
                              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649] w-full sm:w-auto"
                            >
                              {item.isCompleted
                                ? 'View Completed Course'
                                : item.progressPercentage > 0
                                ? 'Continue Learning'
                                : 'Start Learning'}
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Live Training */}
                <section id="live-training" className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-[#D7E7ED]">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-600" />
                      <h2 className="text-base sm:text-lg font-bold text-[#082734]">
                        Live Training Batches ({liveTraining.length})
                      </h2>
                    </div>
                    <Link
                      href="/courses"
                      className="text-xs font-semibold text-[#094860] hover:underline"
                    >
                      Browse Live Batches &rarr;
                    </Link>
                  </div>

                  {liveTraining.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#D7E7ED] p-6 text-xs text-[#4C6670]">
                      No active live instructor-led cohort enrollments on your account.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {liveTraining.map((lt) => (
                        <div
                          key={lt.enrollmentId}
                          className="p-5 rounded-2xl bg-white border border-[#D7E7ED] space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <span className="font-mono text-[10px] font-bold uppercase text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                {lt.categoryName}
                              </span>
                              <h3 className="text-base font-bold text-[#082734] mt-1">
                                {lt.courseTitle}
                              </h3>
                              <p className="text-xs text-[#4C6670]">
                                Instructor: {lt.instructorName} &bull; {lt.duration}
                              </p>
                            </div>

                            {lt.batch?.meetingLink ? (
                              <a
                                href={lt.batch.meetingLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 shrink-0"
                              >
                                Join Live Classroom &rarr;
                              </a>
                            ) : (
                              <span className="text-[11px] px-3 py-1.5 rounded-lg bg-[#F2F8FA] border border-[#D7E7ED] text-[#4C6670] shrink-0">
                                Meeting link not configured
                              </span>
                            )}
                          </div>

                          {lt.batch ? (
                            <div className="p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-bold text-[#082734]">{lt.batch.title}</span>{' '}
                                <span className="text-[#4C6670]">
                                  &bull; {lt.batch.scheduleDescription}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono text-[11px]">
                                <span className="text-[#4C6670]">{lt.batch.batchCode}</span>
                                <span className="px-2 py-0.5 rounded bg-white border border-[#D7E7ED] capitalize">
                                  {lt.batch.status}
                                </span>
                                {lt.attendanceRate !== null && (
                                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">
                                    Attendance: {lt.attendanceRate}%
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-[#4C6670]">
                              Batch assignment pending. Contact admissions for cohort schedule.
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>

          {/* Right Column: Faculty Announcements & Certificates (4 cols) */}
          <div className="lg:col-span-4 space-y-6">
            {/* Faculty Announcements */}
            <section className="bg-white rounded-2xl border border-[#D7E7ED] p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#D7E7ED]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
                  <h2 className="text-sm font-bold text-[#082734]">Faculty Announcements</h2>
                </div>
                <span className="text-[10px] font-mono uppercase text-[#4C6670]">Published</span>
              </div>

              {!data.announcementsAvailable ? (
                <p className="text-xs text-[#4C6670]">
                  Announcements storage is not yet provisioned in this environment.
                </p>
              ) : announcements.length === 0 ? (
                <p className="text-xs text-[#4C6670]">
                  No published announcements for your role or enrolled courses.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {announcements.map((ann) => (
                    <div
                      key={ann.id}
                      className="text-xs space-y-1 pb-3 border-b border-[#D7E7ED]/70 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#082734] leading-snug">{ann.title}</span>
                      </div>
                      <p className="text-[#4C6670] leading-relaxed">{ann.message}</p>
                      <div className="text-[10px] text-[#4C6670] flex items-center justify-between pt-0.5">
                        <span>{ann.courseTitle || ann.authorName}</span>
                        <span>{new Date(ann.publishedAt).toLocaleDateString('en-IN')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Certificates */}
            <section className="bg-white rounded-2xl border border-[#D7E7ED] p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#D7E7ED]">
                <h2 className="text-sm font-bold text-[#082734]">
                  Accredited Credentials ({certificates.length})
                </h2>
                <Link
                  href="/learning/certificates"
                  className="text-[11px] font-bold text-[#094860] hover:underline"
                >
                  View All &rarr;
                </Link>
              </div>

              {certificates.length === 0 ? (
                <p className="text-xs text-[#4C6670] leading-relaxed">
                  No issued certificates on your account yet. Complete 100% of an eligible program to qualify for an ISO 9001:2015 completion certificate.
                </p>
              ) : (
                <div className="space-y-3">
                  {certificates.map((cert) => (
                    <div
                      key={cert.id}
                      className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] space-y-1.5 text-xs"
                    >
                      <div className="font-bold text-[#082734]">{cert.courseTitle}</div>
                      <div className="text-[11px] text-[#4C6670]">{cert.accreditationBadge}</div>
                      <div className="font-mono text-[11px] text-[#094860] font-semibold">
                        ID: {cert.certificateNumber} &bull; Code: {cert.verificationCode}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-[#4C6670]">
                          Issued {new Date(cert.issuedAt).toLocaleDateString('en-IN')}
                        </span>
                        <Link
                          href="/learning/certificates"
                          className="text-[11px] font-bold text-[#094860] hover:underline"
                        >
                          Verify Credential &rarr;
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </Container>
    </div>
  );
}
