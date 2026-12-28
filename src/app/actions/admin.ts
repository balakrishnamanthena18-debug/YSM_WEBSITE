'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import {
  requireAdmin,
  requireInstructorOrAdmin,
  requireCourseOwnership,
} from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import {
  sendCourseNotificationEmail,
  sendTransactionalEmail,
} from '@/lib/email/mailer';
import {
  enqueueEmailOutboxEvent,
  hasActiveOrSentOutboxEvent,
  processEmailOutboxBatch,
  resolveAuthoritativeAppBaseUrl,
} from '@/lib/email/outbox';
import { buildCourseNotificationTemplate } from '@/lib/email/templates';
import { isApprovedCourse } from '@/lib/catalog/approved-courses';
import {
  createInvitedStudentAccount,
  hasPendingStudentActivation,
} from '@/lib/auth/student-activation';
import {
  findUserByEmail,
  getAllCourses,
  getCourseById,
  getCourseBySlug,
  createCourse,
  updateCourse,
  duplicateCourse,
  deleteCourse,
  canDeleteCourse,
  getCategories,
  getAllInstructors,
  getEnrollment,
  createEnrollment,
  revokeEnrollment,
  createSection,
  updateSection,
  deleteSection,
  reorderSections,
  createLesson,
  updateLesson,
  deleteLesson,
  getLessonById,
  logAuditAction,
  toggleCouponActive,
  refundOrder,
  getLiveBatchById,
  createLiveBatch,
  updateLiveBatch,
  deleteLiveBatch,
  getLiveSessionById,
  createLiveSession,
  updateLiveSession,
  deleteLiveSession,
  recordAttendance,
  getBatchEnrollments,
} from '@/lib/db';
import {
  Course,
  CourseStatus,
  LiveBatch,
  LiveSession,
  BatchStatus,
  CreateCourseInput,
  UpdateCourseInput,
  CoursePricingInput,
} from '@/lib/db/schema';
import { parseAndValidateYouTubeUrl } from '@/lib/video/youtube';

function revalidateCatalogPaths(slug?: string) {
  revalidatePath('/admin');
  revalidatePath('/admin/courses');
  revalidatePath('/admin/enrollments');
  revalidatePath('/courses');
  revalidatePath('/e-learning');
  revalidatePath('/learning');
  revalidatePath('/learning/my-courses');
  if (slug) revalidatePath(`/courses/${slug}`);
}

export async function createCourseAction(input: CreateCourseInput) {
  const admin = await requireRole(['admin', 'instructor']);

  if (!input.title || !input.title.trim()) {
    return { success: false, error: 'Course title is required.' };
  }

  // Generate URL-safe slug if not provided
  const baseSlug = (input.slug || input.title)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  if (!baseSlug) {
    return { success: false, error: 'Valid course slug could not be determined.' };
  }

  // Ensure slug uniqueness
  const existingWithSlug = await getCourseBySlug(baseSlug);
  if (existingWithSlug) {
    return {
      success: false,
      error: `A course with slug "${baseSlug}" already exists. Please choose a unique slug.`,
    };
  }

  // Validate pricing
  const regularPrice = Math.max(0, Number(input.regularPrice) || 0);
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);

  if (input.discountEnabled && sellingPrice > regularPrice) {
    return {
      success: false,
      error: 'Selling price cannot exceed regular price when discount is enabled.',
    };
  }

  const discountPercentage =
    regularPrice > 0 ? Math.round(((regularPrice - sellingPrice) / regularPrice) * 100) : 0;

  // Resolve category
  const categories = await getCategories();
  const category = categories.find((c) => c.id === input.categoryId) || categories[0];

  // Resolve instructor
  const instructors = await getAllInstructors();
  let instructor =
    instructors.find((i) => i.id === input.instructorId) ||
    instructors.find((i) => i.id === admin.id) ||
    instructors[0];

  // If requester is an instructor, strictly force assignment to themselves:
  if (admin.role === 'instructor') {
    instructor = instructors.find((i) => i.id === admin.id) || {
      id: admin.id,
      name: admin.name,
      title: 'Course Instructor',
      bio: 'YSM Infotech Certified Technical Instructor',
      avatarUrl: '/images/team/placeholder.png',
      email: admin.email,
      expertise: ['Full Stack Development', 'AI/ML'],
      assignedCourseIds: [],
    };
  }

  const now = new Date().toISOString();
  const courseId = `crs_${baseSlug.replace(/[^a-z0-9]/g, '_')}_${Date.now().toString().slice(-4)}`;

  const durationVal = input.durationValue || 8;
  const durationUnit = input.durationUnit || 'Weeks';
  const durationString = `${durationVal} ${durationUnit}`;

  const status: CourseStatus = input.status || 'draft';
  const isPublished = status === 'published';

  const newCourse: Course = {
    id: courseId,
    slug: baseSlug,
    title: input.title.trim(),
    subtitle: input.subtitle?.trim() || 'ISO 9001:2015 Accredited IT Training & Certification',
    description: input.description.trim(),
    overviewParagraphs: [input.description.trim()],
    categoryId: category.id,
    categorySlug: category.slug,
    categoryName: category.name,
    deliveryType: input.deliveryType || 'LIVE_INSTRUCTOR_LED',
    duration: durationString,
    durationValue: durationVal,
    durationUnit,
    skillLevel: input.skillLevel || 'Intermediate',
    trainingMode: input.deliveryType === 'RECORDED_SELF_PACED' ? 'Recorded Self-Paced & 24/7 LMS' : 'Instructor-Led Live & Practical Labs',
    price: regularPrice,
    regularPrice,
    discountPrice: sellingPrice,
    sellingPrice,
    discountPercentage,
    discountEnabled: input.discountEnabled ?? true,
    validityType: input.validityType || 'lifetime',
    validityDuration: input.validityDuration || 365,
    validityDurationUnit: 'Days',
    language: input.language || 'English',
    thumbnailUrl: input.thumbnailUrl || '/logos/tools/python.svg',
    bannerUrl: '/images/hero/Modern Open-Plan Office with City Views.png',
    promoVideoUrl: input.promotionalVideoUrl || 'https://www.youtube.com/watch?v=kqtD5dpn9C8',
    promotionalVideoUrl: input.promotionalVideoUrl || 'https://www.youtube.com/watch?v=kqtD5dpn9C8',
    rating: 5.0,
    reviewsCount: 0,
    studentsCount: 0,
    isPublished,
    status,
    isFeatured: false,
    instructorId: instructor.id,
    instructorName: instructor.name,
    instructorTitle: instructor.title,
    instructorBio: instructor.bio,
    instructorAvatarUrl: instructor.avatarUrl,
    tags: input.tags || [],
    toolsCovered: input.tags || [],
    prerequisites: ['Basic computer proficiency and eager willingness to learn.'],
    learningOutcomes: ['Complete mastery of core architecture and industry projects.'],
    featureBadges: ['Expert-led Training', 'Practical Labs', 'ISO 9001:2015 Certified'],
    certificateEligible: true,
    displayOrder: (await getAllCourses()).length + 1,
    seoTitle: input.seoTitle || `${input.title.trim()} Training | YSM Infotech`,
    seoDescription: input.seoDescription || input.description.trim().slice(0, 160),
    createdAt: now,
    updatedAt: now,
  };

  await createCourse(newCourse);

  logAuditAction(admin.id, 'COURSE_CREATED', 'Course', newCourse.id, {
    title: newCourse.title,
    slug: newCourse.slug,
    price: regularPrice,
    sellingPrice,
  });

  revalidateCatalogPaths(newCourse.slug);

  return { success: true, course: newCourse };
}

export async function updateCourseAction(courseId: string, input: UpdateCourseInput) {
  let admin;
  let course: Course;
  try {
    const auth = await requireCourseOwnership(courseId);
    admin = auth.user;
    course = auth.course;
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unauthorized' };
  }

  // Enforce Instructor Restrictions:
  if (admin.role === 'instructor') {
    // 1. Cannot reassign course ownership
    if (input.instructorId && input.instructorId !== course.instructorId) {
      return { success: false, error: 'FORBIDDEN: Instructors cannot reassign course ownership.' };
    }
    // 2. Cannot alter protected pricing fields
    const isAttemptingPricingChange =
      input.regularPrice !== undefined ||
      input.sellingPrice !== undefined ||
      input.discountEnabled !== undefined ||
      input.discountStartsAt !== undefined ||
      input.discountEndsAt !== undefined;
    if (isAttemptingPricingChange) {
      return {
        success: false,
        error: 'FORBIDDEN: Instructors are not authorized to modify course commercial pricing or discounts.',
      };
    }
  }

  const patch: Partial<Course> = {};

  if (input.title !== undefined) {
    if (!input.title.trim()) return { success: false, error: 'Title cannot be empty.' };
    patch.title = input.title.trim();
  }

  if (input.slug !== undefined) {
    const cleanSlug = input.slug.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    if (!cleanSlug) return { success: false, error: 'Invalid slug.' };
    if (cleanSlug !== course.slug) {
      const existing = await getCourseBySlug(cleanSlug);
      if (existing && existing.id !== courseId) {
        return { success: false, error: `Slug "${cleanSlug}" is already in use by another course.` };
      }
      patch.slug = cleanSlug;
    }
  }

  if (input.subtitle !== undefined) patch.subtitle = input.subtitle.trim();
  if (input.description !== undefined) {
    patch.description = input.description.trim();
    patch.overviewParagraphs = [input.description.trim()];
  }

  if (input.categoryId !== undefined) {
    const categories = await getCategories();
    const category = categories.find((c) => c.id === input.categoryId);
    if (category) {
      patch.categoryId = category.id;
      patch.categorySlug = category.slug;
      patch.categoryName = category.name;
    }
  }

  if (input.deliveryType !== undefined) {
    patch.deliveryType = input.deliveryType;
    patch.trainingMode =
      input.deliveryType === 'RECORDED_SELF_PACED'
        ? 'Recorded Self-Paced & 24/7 LMS'
        : 'Instructor-Led Live & Practical Labs';
  }

  if (input.skillLevel !== undefined) patch.skillLevel = input.skillLevel;
  if (input.language !== undefined) patch.language = input.language.trim();

  // Duration handling
  if (input.durationValue !== undefined || input.durationUnit !== undefined) {
    const val = input.durationValue !== undefined ? input.durationValue : course.durationValue || 8;
    const unit = input.durationUnit || course.durationUnit || 'Weeks';
    patch.durationValue = val;
    patch.durationUnit = unit;
    patch.duration = `${val} ${unit}`;
  } else if (input.duration !== undefined) {
    patch.duration = input.duration.trim();
  }

  // Pricing handling
  const regPrice = input.regularPrice !== undefined ? Number(input.regularPrice) : course.regularPrice ?? course.price;
  const sellPrice = input.sellingPrice !== undefined ? Number(input.sellingPrice) : course.sellingPrice ?? course.discountPrice;
  const discountEnabled = input.discountEnabled !== undefined ? input.discountEnabled : course.discountEnabled ?? true;

  if (regPrice < 0 || sellPrice < 0) {
    return { success: false, error: 'Course prices must be non-negative.' };
  }
  if (discountEnabled && sellPrice > regPrice) {
    return { success: false, error: 'Selling price cannot exceed regular price when discount is enabled.' };
  }

  patch.regularPrice = regPrice;
  patch.price = regPrice;
  patch.sellingPrice = sellPrice;
  patch.discountPrice = sellPrice;
  patch.discountEnabled = discountEnabled;
  patch.discountPercentage = regPrice > 0 ? Math.round(((regPrice - sellPrice) / regPrice) * 100) : 0;
  if (input.discountStartsAt !== undefined) patch.discountStartsAt = input.discountStartsAt;
  if (input.discountEndsAt !== undefined) patch.discountEndsAt = input.discountEndsAt;

  // Validity handling
  if (input.validityType !== undefined) patch.validityType = input.validityType;
  if (input.validityDuration !== undefined) patch.validityDuration = Number(input.validityDuration);

  // Instructor handling
  if (input.instructorId !== undefined) {
    const instructors = await getAllInstructors();
    const instructor = instructors.find((i) => i.id === input.instructorId);
    if (instructor) {
      patch.instructorId = instructor.id;
      patch.instructorName = instructor.name;
      patch.instructorTitle = instructor.title;
      patch.instructorBio = instructor.bio;
      patch.instructorAvatarUrl = instructor.avatarUrl;
    }
  }

  // Media handling
  if (input.thumbnailUrl !== undefined) patch.thumbnailUrl = input.thumbnailUrl.trim();
  if (input.promotionalVideoUrl !== undefined) {
    patch.promotionalVideoUrl = input.promotionalVideoUrl.trim();
    patch.promoVideoUrl = input.promotionalVideoUrl.trim();
  }

  // Status & SEO
  if (input.status !== undefined) {
    patch.status = input.status;
    patch.isPublished = input.status === 'published';
  }
  if (input.tags !== undefined) {
    patch.tags = input.tags;
    patch.toolsCovered = input.tags;
  }
  if (input.seoTitle !== undefined) patch.seoTitle = input.seoTitle.trim();
  if (input.seoDescription !== undefined) patch.seoDescription = input.seoDescription.trim();

  const updated = await updateCourse(courseId, patch);

  logAuditAction(admin.id, 'COURSE_UPDATED', 'Course', courseId, {
    updatedFields: Object.keys(patch),
    regularPrice: patch.regularPrice,
    sellingPrice: patch.sellingPrice,
  });

  revalidatePath(`/admin/courses/${courseId}/edit`);
  revalidateCatalogPaths(course.slug);
  if (patch.slug && patch.slug !== course.slug) revalidatePath(`/courses/${patch.slug}`);

  return { success: true, course: updated };
}

export async function updateCoursePricingAction(courseId: string, pricing: CoursePricingInput) {
  const admin = await requireAdmin();
  const course = await getCourseById(courseId);
  if (!course) {
    return { success: false, error: 'Course not found.' };
  }

  const regularPrice = Math.max(0, Number(pricing.regularPrice) || 0);
  const sellingPrice = Math.max(0, Number(pricing.sellingPrice) || 0);
  const discountEnabled = pricing.discountEnabled ?? true;

  if (discountEnabled && sellingPrice > regularPrice) {
    return {
      success: false,
      error: 'Selling price cannot exceed regular price when discount is enabled.',
    };
  }

  const discountPercentage =
    regularPrice > 0 ? Math.round(((regularPrice - sellingPrice) / regularPrice) * 100) : 0;

  const updated = await updateCourse(courseId, {
    regularPrice,
    price: regularPrice,
    sellingPrice,
    discountPrice: sellingPrice,
    discountPercentage,
    discountEnabled,
    discountStartsAt: pricing.discountStartsAt,
    discountEndsAt: pricing.discountEndsAt,
  });

  logAuditAction(admin.id, 'COURSE_PRICING_UPDATED', 'Course', courseId, {
    oldRegular: course.regularPrice ?? course.price,
    newRegular: regularPrice,
    oldSelling: course.sellingPrice ?? course.discountPrice,
    newSelling: sellingPrice,
    discountPercentage,
  });

  revalidatePath(`/admin/courses/${courseId}/edit`);
  revalidateCatalogPaths(course.slug);

  return { success: true, course: updated };
}

export async function toggleCoursePublishAction(courseId: string, targetStatus?: CourseStatus) {
  const { user: admin, course } = await requireCourseOwnership(courseId);

  const newStatus: CourseStatus =
    targetStatus || (course.isPublished ? 'draft' : 'published');
  const isPublished = newStatus === 'published';

  await updateCourse(courseId, { status: newStatus, isPublished });
  logAuditAction(admin.id, 'COURSE_PUBLISH_TOGGLED', 'Course', courseId, {
    status: newStatus,
    isPublished,
  });

  revalidatePath(`/admin/courses/${courseId}/edit`);
  revalidateCatalogPaths(course.slug);

  return { success: true, status: newStatus, isPublished };
}

export async function archiveCourseAction(courseId: string) {
  const { user: admin, course } = await requireCourseOwnership(courseId);

  const updated = await updateCourse(courseId, { status: 'archived', isPublished: false });
  logAuditAction(admin.id, 'COURSE_ARCHIVED', 'Course', courseId, { title: course.title });

  revalidateCatalogPaths(course.slug);
  return { success: true, course: updated };
}

export async function duplicateCourseAction(courseId: string) {
  const { user: admin } = await requireCourseOwnership(courseId);

  const duplicated = await duplicateCourse(courseId);
  if (!duplicated) return { success: false, error: 'Failed to duplicate course.' };

  // If instructor, strictly ensure duplicated course remains assigned to them
  if (admin.role === 'instructor') {
    await updateCourse(duplicated.id, {
      instructorId: admin.id,
      instructorName: admin.name,
    });
  }

  logAuditAction(admin.id, 'COURSE_DUPLICATED', 'Course', duplicated.id, {
    sourceCourseId: courseId,
    duplicatedSlug: duplicated.slug,
  });

  revalidateCatalogPaths(duplicated.slug);

  return { success: true, course: duplicated };
}

export async function deleteCourseAction(courseId: string, force = false) {
  const admin = await requireRole(['admin']);
  const course = await getCourseById(courseId);
  if (!course) return { success: false, error: 'Course not found.' };

  const check = await canDeleteCourse(courseId);
  if (!check.canDelete && !force) {
    return {
      success: false,
      error: check.message,
      canForce: false,
      enrolledCount: check.enrolledCount,
    };
  }

  const res = await deleteCourse(courseId, force);
  if (!res.success) return { success: false, error: res.error || 'Failed to delete course.' };

  logAuditAction(admin.id, 'COURSE_DELETED', 'Course', courseId, { title: course.title });

  revalidateCatalogPaths(course.slug);

  return { success: true };
}

export async function lookupStudentAccountForAdminAction(rawEmail: string): Promise<{
  status: 'invalid' | 'not_found' | 'active' | 'pending_activation' | 'suspended' | 'non_student';
  name?: string;
  role?: string;
}> {
  await requireRole(['admin']);
  const email = (rawEmail || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: 'invalid' };
  }
  const existing = await findUserByEmail(email);
  if (!existing) {
    return { status: 'not_found' };
  }
  if (existing.role !== 'student') {
    return { status: 'non_student', name: existing.name, role: existing.role };
  }
  if (existing.isActive) {
    return { status: 'active', name: existing.name, role: existing.role };
  }
  const pending = await hasPendingStudentActivation(existing.id);
  return {
    status: pending ? 'pending_activation' : 'suspended',
    name: existing.name,
    role: existing.role,
  };
}

export async function resendStudentActivationAction(rawEmail: string): Promise<{
  success: boolean;
  error?: string;
  emailStatus?: 'queued' | 'already_queued' | 'enqueue_failed';
}> {
  const admin = await requireRole(['admin']);
  const email = (rawEmail || '').trim().toLowerCase();
  const user = await findUserByEmail(email);
  if (!user || user.role !== 'student') {
    return { success: false, error: 'Student account not found.' };
  }
  if (user.isActive) {
    return { success: false, error: 'Student account is already active and verified.' };
  }

  const baseUrl = resolveAuthoritativeAppBaseUrl();
  if (!baseUrl) {
    return {
      success: false,
      emailStatus: 'enqueue_failed',
      error: 'APP_URL is not configured with a valid HTTPS URL for production.',
    };
  }

  const enq = await enqueueEmailOutboxEvent({
    eventKey: `confirm:${user.id}:${Math.floor(Date.now() / 10_000)}`,
    category: 'welcome',
    templateKey: 'student_email_confirmation',
    payload: {
      userId: user.id,
      recipientName: user.name,
    },
    toEmail: user.email,
    subject: 'Confirm Your Email — YSM INFOTECH',
  });

  const emailStatus: 'queued' | 'already_queued' | 'enqueue_failed' = enq.enqueued
    ? 'queued'
    : enq.alreadyExists
    ? 'already_queued'
    : 'enqueue_failed';

  if (enq.enqueued) {
    after(async () => {
      await processEmailOutboxBatch(`after_resend_${admin.id}`, 5).catch(() => {});
    });
  }

  logAuditAction(admin.id, 'STUDENT_ACTIVATION_RESENT', 'User', user.id, {
    email: user.email,
    emailStatus,
  });

  if (emailStatus === 'enqueue_failed') {
    return {
      success: false,
      emailStatus,
      error: 'Activation token refreshed, but queueing the email failed. Please retry.',
    };
  }
  return { success: true, emailStatus };
}

export async function manualEnrollStudentAction(
  studentEmail: string,
  courseId: string,
  accessType?: 'E_LEARNING' | 'LIVE_TRAINING',
  batchId?: string,
  studentName?: string
): Promise<{
  success: boolean;
  error?: string;
  invitedNewAccount?: boolean;
  pendingActivation?: boolean;
  emailSent?: boolean;
  emailStatus?: 'queued' | 'already_queued' | 'enqueue_failed';
}> {
  const admin = await requireRole(['admin']);
  const cleanEmail = (studentEmail || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: 'Please enter a valid student email address.' };
  }

  const course = await getCourseById(courseId);
  if (!course) {
    return { success: false, error: 'Target course not found.' };
  }
  if (!isApprovedCourse(course) || !course.isPublished || course.status === 'archived') {
    return {
      success: false,
      error: 'Selected course is not eligible or published for manual enrollment.',
    };
  }

  const resolvedDeliveryType =
    accessType === 'E_LEARNING'
      ? 'RECORDED_SELF_PACED'
      : accessType === 'LIVE_TRAINING'
      ? 'LIVE_INSTRUCTOR_LED'
      : course.deliveryType;

  const supportsELearning =
    course.supportsELearning ?? course.deliveryType === 'RECORDED_SELF_PACED';
  const supportsLiveTraining =
    course.supportsLiveTraining ?? course.deliveryType === 'LIVE_INSTRUCTOR_LED';

  if (resolvedDeliveryType === 'RECORDED_SELF_PACED' && !supportsELearning) {
    return {
      success: false,
      error: 'Selected course does not support self-paced E-Learning enrollment.',
    };
  }
  if (resolvedDeliveryType === 'LIVE_INSTRUCTOR_LED' && !supportsLiveTraining) {
    return {
      success: false,
      error: 'Selected course does not support instructor-led Live Training enrollment.',
    };
  }

  let validatedBatch:
    | {
        id: string;
        batchCode: string;
        title: string;
        instructorName: string;
        scheduleDescription: string;
      }
    | undefined;

  if (resolvedDeliveryType === 'LIVE_INSTRUCTOR_LED') {
    if (!batchId?.trim()) {
      return {
        success: false,
        error: 'Please select a live batch/cohort for Live Training enrollment.',
      };
    }
    const batch = await getLiveBatchById(batchId.trim());
    if (!batch || batch.courseId !== course.id) {
      return {
        success: false,
        error: 'Selected live batch does not belong to the chosen Live Training course.',
      };
    }
    if (!batch.isPublished || batch.status === 'cancelled' || batch.status === 'completed') {
      return {
        success: false,
        error: 'Selected live batch is no longer active for enrollment.',
      };
    }
    validatedBatch = {
      id: batch.id,
      batchCode: batch.batchCode,
      title: batch.title,
      instructorName: batch.instructorName,
      scheduleDescription: batch.scheduleDescription,
    };
  }

  let student = await findUserByEmail(cleanEmail);
  let invitedNewAccount = false;
  let pendingActivation = false;

  if (!student) {
    const invited = await createInvitedStudentAccount({
      email: cleanEmail,
      name: studentName,
    });
    student = invited.user;
    invitedNewAccount = true;
    pendingActivation = true;
    logAuditAction(admin.id, 'STUDENT_INVITED', 'User', student.id, {
      email: cleanEmail,
    });
  } else {
    if (student.role !== 'student') {
      return {
        success: false,
        error: `This email belongs to a ${student.role} account. Student enrollment is only permitted for student accounts.`,
      };
    }
    if (!student.isActive) {
      const hasInvite = await hasPendingStudentActivation(student.id);
      if (!hasInvite) {
        return {
          success: false,
          error: 'This student account is suspended. Reactivate the account before granting enrollment.',
        };
      }
      pendingActivation = true;
    }
  }

  const existing = await getEnrollment(student.id, course.id);
  if (existing && existing.status === 'active') {
    return {
      success: false,
      error: 'Student already has an active enrollment for this course.',
    };
  }

  let enrollment;
  try {
    enrollment = await createEnrollment(student.id, course.id, 'manual_admin', {
      deliveryType: resolvedDeliveryType,
      batchId: validatedBatch?.id,
      rejectDuplicateActive: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to grant enrollment.';
    logAuditAction(admin.id, 'MANUAL_ENROLLMENT_FAILED', 'Course', course.id, {
      studentEmail: cleanEmail,
      error: msg,
      invitedNewAccount,
    });
    if (msg.startsWith('DUPLICATE_ENROLLMENT:')) {
      return { success: false, error: 'Student already has an active enrollment for this course.' };
    }
    if (msg.startsWith('BATCH_FULL:')) {
      return {
        success: false,
        error: 'Selected live batch has reached maximum capacity. Please choose another batch.',
      };
    }
    return {
      success: false,
      error: invitedNewAccount
        ? `Student account was created, but enrollment failed: ${msg} You can safely retry enrollment.`
        : msg,
    };
  }

  logAuditAction(admin.id, 'MANUAL_ENROLLMENT_GRANTED', 'Enrollment', enrollment.id, {
    studentEmail: cleanEmail,
    courseTitle: course.title,
    accessType: resolvedDeliveryType,
    batchId: validatedBatch?.id || null,
    invitedNewAccount,
  });

  // Enqueue structured durable outbox emails post-commit; never store raw tokens in outbox
  let queuedCount = 0;
  let alreadyQueuedCount = 0;
  let enqueueFailedCount = 0;

  const baseUrl = resolveAuthoritativeAppBaseUrl();
  if (!baseUrl) {
    enqueueFailedCount += 1;
  } else {
    let shouldEnqueueInvite = invitedNewAccount;
    if (!invitedNewAccount && pendingActivation) {
      const hasExistingInviteEmail = await hasActiveOrSentOutboxEvent(`invite:${student.id}:`);
      if (!hasExistingInviteEmail) {
        shouldEnqueueInvite = true;
      }
    }

    if (shouldEnqueueInvite) {
      const enq = await enqueueEmailOutboxEvent({
        eventKey: `invite:${student.id}:${enrollment.id}`,
        category: 'welcome',
        templateKey: 'student_invitation',
        payload: {
          userId: student.id,
          recipientName: student.name,
          courseId: course.id,
          courseTitle: course.title,
          enrollmentId: enrollment.id,
        },
        toEmail: student.email,
        subject: 'Welcome to YSM INFOTECH — Activate Your Student Account',
      });
      if (enq.enqueued) queuedCount += 1;
      else if (enq.alreadyExists) alreadyQueuedCount += 1;
      else enqueueFailedCount += 1;
    }

    const isLive = resolvedDeliveryType === 'LIVE_INSTRUCTOR_LED' && Boolean(validatedBatch);
    const enqEnroll = await enqueueEmailOutboxEvent({
      eventKey: isLive ? `enroll_live:${enrollment.id}` : `enroll_el:${enrollment.id}`,
      category: 'enrollment_confirmation',
      templateKey: isLive ? 'live_training_enrollment' : 'elearning_enrollment',
      payload: isLive && validatedBatch
        ? {
            userId: student.id,
            recipientName: student.name,
            courseId: course.id,
            courseTitle: course.title,
            enrollmentId: enrollment.id,
            batchCode: validatedBatch.batchCode,
            batchTitle: validatedBatch.title,
            instructorName: validatedBatch.instructorName,
            scheduleDescription: validatedBatch.scheduleDescription,
          }
        : {
            userId: student.id,
            recipientName: student.name,
            courseId: course.id,
            courseTitle: course.title,
            enrollmentId: enrollment.id,
          },
      toEmail: student.email,
      subject: isLive
        ? `Your Live Training Enrollment Is Confirmed — ${course.title}`
        : `Your E-Learning Enrollment Is Confirmed — ${course.title}`,
    });
    if (enqEnroll.enqueued) queuedCount += 1;
    else if (enqEnroll.alreadyExists) alreadyQueuedCount += 1;
    else enqueueFailedCount += 1;
  }

  if (queuedCount > 0) {
    after(async () => {
      await processEmailOutboxBatch(`after_enroll_${admin.id}`, 5).catch(() => {});
    });
  }

  const emailStatus: 'queued' | 'already_queued' | 'enqueue_failed' =
    enqueueFailedCount > 0 && queuedCount === 0 && alreadyQueuedCount === 0
      ? 'enqueue_failed'
      : queuedCount > 0
      ? 'queued'
      : 'already_queued';

  revalidatePath('/admin');
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  revalidatePath(`/admin/students/${student.id}`);
  revalidatePath(`/admin/courses/${course.id}/batches`);
  revalidatePath('/learning');
  revalidatePath('/learning/my-courses');

  return {
    success: true,
    invitedNewAccount,
    pendingActivation,
    emailSent: emailStatus === 'queued' || emailStatus === 'already_queued',
    emailStatus,
  };
}

export async function revokeStudentEnrollmentAction(studentId: string, courseId: string) {
  const admin = await requireRole(['admin']);
  const res = await revokeEnrollment(studentId, courseId, admin.id);
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  return { success: res };
}

export async function addCourseSectionAction(courseId: string, title: string) {
  const { user: admin } = await requireCourseOwnership(courseId);
  const section = await createSection({
    id: `sec_${courseId}_${Date.now()}`,
    courseId,
    title,
    displayOrder: 99,
    isPublished: true,
    createdAt: new Date().toISOString(),
  });

  logAuditAction(admin.id, 'SECTION_CREATED', 'CourseSection', section.id, { title });
  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  return { success: true, section };
}

export async function updateCourseSectionAction(sectionId: string, courseId: string, title: string) {
  const { user: admin } = await requireCourseOwnership(courseId);
  if (!title || !title.trim()) {
    return { success: false, error: 'Section title is required.' };
  }
  const updated = await updateSection(sectionId, { title: title.trim() });
  if (!updated) {
    return { success: false, error: 'Section not found.' };
  }
  logAuditAction(admin.id, 'SECTION_UPDATED', 'CourseSection', sectionId, { courseId, title });
  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  return { success: true, section: updated };
}

export async function deleteCourseSectionAction(sectionId: string, courseId: string) {
  const { user: admin } = await requireCourseOwnership(courseId);
  await deleteSection(sectionId);
  logAuditAction(admin.id, 'SECTION_DELETED', 'CourseSection', sectionId, { courseId });
  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  return { success: true };
}

export async function reorderCourseSectionsAction(courseId: string, sectionIds: string[]) {
  const { user: admin } = await requireCourseOwnership(courseId);
  const updated = await reorderSections(courseId, sectionIds);
  logAuditAction(admin.id, 'SECTIONS_REORDERED', 'Course', courseId, { sectionIds });
  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  return { success: true, sections: updated };
}

export interface AddLessonInput {
  sectionId: string;
  courseId: string;
  title: string;
  description?: string;
  youtubeUrl: string;
  durationMinutes: number;
  isFreePreview: boolean;
  isRequired?: boolean;
  isPublished?: boolean;
  position?: number;
}

export async function addLessonAction(
  sectionIdOrInput: string | AddLessonInput,
  courseId?: string,
  title?: string,
  durationMinutes?: number,
  isPreview?: boolean,
  videoUrl?: string
) {
  // Normalize parameters (supports both object signature and positional signature)
  const input: AddLessonInput =
    typeof sectionIdOrInput === 'object'
      ? sectionIdOrInput
      : {
          sectionId: sectionIdOrInput,
          courseId: courseId!,
          title: title!,
          youtubeUrl: videoUrl || 'https://www.youtube.com/watch?v=kqtD5dpn9C8',
          durationMinutes: durationMinutes || 15,
          isFreePreview: Boolean(isPreview),
          isRequired: true,
          isPublished: true,
        };

  if (!input.courseId) {
    return { success: false, error: 'Target course ID is required.' };
  }

  const { user: admin } = await requireCourseOwnership(input.courseId);

  if (!input.title || !input.title.trim()) {
    return { success: false, error: 'Lesson title is required.' };
  }

  // Strict server-side YouTube URL validation & ID extraction
  const ytResult = parseAndValidateYouTubeUrl(input.youtubeUrl);
  if (!ytResult.valid || !ytResult.videoId) {
    return {
      success: false,
      error: ytResult.error || 'Invalid YouTube video URL. Please provide a valid YouTube link.',
    };
  }

  const durationSeconds = Math.max(1, input.durationMinutes || 15) * 60;
  const now = new Date().toISOString();

  const lesson = await createLesson({
    id: `les_${input.sectionId}_${Date.now()}`,
    sectionId: input.sectionId,
    courseId: input.courseId,
    title: input.title.trim(),
    description: input.description?.trim(),
    videoProvider: 'youtube',
    videoId: ytResult.videoId,
    videoUrl: ytResult.normalizedUrl,
    durationSeconds,
    lessonType: 'video',
    isFreePreview: Boolean(input.isFreePreview),
    isPreview: Boolean(input.isFreePreview),
    isRequired: input.isRequired ?? true,
    isPublished: input.isPublished ?? true,
    position: input.position ?? 99,
    displayOrder: input.position ?? 99,
    createdAt: now,
    updatedAt: now,
  });

  logAuditAction(admin.id, 'LESSON_CREATED', 'Lesson', lesson.id, {
    title: lesson.title,
    videoId: ytResult.videoId,
    courseId: input.courseId,
  });

  revalidatePath(`/admin/courses/${input.courseId}/curriculum`);
  revalidatePath(`/learning/courses/${input.courseId}`);
  return { success: true, lesson };
}

export async function updateLessonAction(
  lessonId: string,
  courseId: string,
  updates: {
    title?: string;
    description?: string;
    youtubeUrl?: string;
    durationMinutes?: number;
    isFreePreview?: boolean;
    isRequired?: boolean;
    isPublished?: boolean;
    position?: number;
  }
) {
  const { user: admin } = await requireCourseOwnership(courseId);

  const lesson = await getLessonById(lessonId);
  if (!lesson || lesson.courseId !== courseId) {
    return { success: false, error: 'Target lesson not found in specified course.' };
  }

  const patch: Partial<Parameters<typeof updateLesson>[1]> = {
    updatedAt: new Date().toISOString(),
  };

  if (updates.title !== undefined) patch.title = updates.title.trim();
  if (updates.description !== undefined) patch.description = updates.description.trim();
  if (updates.durationMinutes !== undefined) {
    patch.durationSeconds = Math.max(1, updates.durationMinutes) * 60;
  }
  if (updates.isFreePreview !== undefined) {
    patch.isFreePreview = updates.isFreePreview;
    patch.isPreview = updates.isFreePreview;
  }
  if (updates.isRequired !== undefined) patch.isRequired = updates.isRequired;
  if (updates.isPublished !== undefined) patch.isPublished = updates.isPublished;
  if (updates.position !== undefined) {
    patch.position = updates.position;
    patch.displayOrder = updates.position;
  }

  if (updates.youtubeUrl) {
    const ytResult = parseAndValidateYouTubeUrl(updates.youtubeUrl);
    if (!ytResult.valid || !ytResult.videoId) {
      return { success: false, error: ytResult.error || 'Invalid YouTube URL.' };
    }
    patch.videoProvider = 'youtube';
    patch.videoId = ytResult.videoId;
    patch.videoUrl = ytResult.normalizedUrl;
  }

  const updated = await updateLesson(lessonId, patch);
  logAuditAction(admin.id, 'LESSON_UPDATED', 'Lesson', lessonId, updates);

  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  revalidatePath(`/learning/courses/${courseId}`);
  return { success: true, lesson: updated };
}

export async function deleteLessonAction(lessonId: string, courseId: string) {
  const { user: admin } = await requireCourseOwnership(courseId);

  const lesson = await getLessonById(lessonId);
  if (!lesson || lesson.courseId !== courseId) {
    return { success: false, error: 'Target lesson not found in specified course.' };
  }

  await deleteLesson(lessonId);
  logAuditAction(admin.id, 'LESSON_DELETED', 'Lesson', lessonId);
  revalidatePath(`/admin/courses/${courseId}/curriculum`);
  return { success: true };
}

export async function toggleCouponStatusAction(couponId: string) {
  const admin = await requireRole(['admin']);
  const updated = await toggleCouponActive(couponId);
  if (!updated) {
    return { success: false, error: 'Coupon code not found.' };
  }
  logAuditAction(admin.id, 'COUPON_STATUS_TOGGLED', 'Coupon', couponId, {
    code: updated.code,
    isActive: updated.isActive,
  });
  revalidatePath('/admin/coupons');
  return { success: true, coupon: updated };
}

export async function refundOrderAction(orderId: string, reason?: string) {
  const admin = await requireRole(['admin']);
  try {
    const refunded = await refundOrder(orderId, admin.id, reason);
    revalidatePath('/admin/orders');
    revalidatePath('/admin/students');
    revalidatePath('/learning');
    return { success: true, order: refunded };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Refund processing failed.',
    };
  }
}

// -------------------------------------------------------------
// LIVE BATCHES & SCHEDULE MANAGEMENT ACTIONS
// -------------------------------------------------------------

export async function createLiveBatchAction(
  courseId: string,
  input: {
    title: string;
    batchCode?: string;
    startDate: string;
    endDate: string;
    scheduleDescription: string;
    timeZone?: string;
    meetingPlatform?: 'zoom' | 'google_meet' | 'microsoft_teams' | 'custom';
    meetingLink?: string;
    meetingId?: string;
    meetingPasscode?: string;
    instructorId?: string;
    maxCapacity?: number;
    status?: BatchStatus;
    isPublished?: boolean;
    notes?: string;
  }
) {
  const admin = await requireRole(['admin']);
  const course = await getCourseById(courseId);
  if (!course) {
    return { success: false, error: 'Course not found.' };
  }

  if (!input.title || !input.title.trim()) {
    return { success: false, error: 'Batch title is required.' };
  }
  if (!input.startDate || !input.endDate) {
    return { success: false, error: 'Start date and end date are required.' };
  }
  if (!input.scheduleDescription || !input.scheduleDescription.trim()) {
    return { success: false, error: 'Schedule and timing description is required.' };
  }

  const instructors = await getAllInstructors();
  const instructor =
    instructors.find((i) => i.id === input.instructorId) ||
    instructors.find((i) => i.id === course.instructorId) ||
    instructors[0];

  const batchCode =
    input.batchCode?.trim() ||
    `BAT-${course.slug.slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-4)}`;

  const created = await createLiveBatch({
    courseId,
    courseTitle: course.title,
    batchCode,
    title: input.title.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    scheduleDescription: input.scheduleDescription.trim(),
    timeZone: input.timeZone || 'Asia/Kolkata (IST)',
    meetingPlatform: input.meetingPlatform || 'google_meet',
    meetingLink: input.meetingLink?.trim() || undefined,
    meetingId: input.meetingId?.trim() || undefined,
    meetingPasscode: input.meetingPasscode?.trim() || undefined,
    instructorId: instructor.id,
    instructorName: instructor.name,
    maxCapacity: Number(input.maxCapacity) || 30,
    status: input.status || 'upcoming',
    isPublished: input.isPublished ?? true,
    notes: input.notes?.trim() || undefined,
  });

  logAuditAction(admin.id, 'BATCH_CREATED', 'LiveBatch', created.id, {
    courseId,
    courseTitle: course.title,
    batchCode: created.batchCode,
    title: created.title,
  });

  revalidatePath(`/admin/courses/${courseId}/batches`);
  revalidatePath('/admin/courses');
  revalidatePath('/learning');
  return { success: true, batch: created };
}

export async function updateLiveBatchAction(batchId: string, updates: Partial<LiveBatch>) {
  const admin = await requireRole(['admin']);
  const existing = await getLiveBatchById(batchId);
  if (!existing) {
    return { success: false, error: 'Live batch not found.' };
  }

  const updated = await updateLiveBatch(batchId, updates);
  if (!updated) {
    return { success: false, error: 'Failed to update live batch.' };
  }

  logAuditAction(admin.id, 'BATCH_UPDATED', 'LiveBatch', batchId, {
    courseId: updated.courseId,
    batchCode: updated.batchCode,
  });

  revalidatePath(`/admin/courses/${updated.courseId}/batches`);
  revalidatePath('/admin/courses');
  revalidatePath('/learning');
  return { success: true, batch: updated };
}

export async function deleteLiveBatchAction(batchId: string, force = false) {
  const admin = await requireRole(['admin']);
  const existing = await getLiveBatchById(batchId);
  if (!existing) {
    return { success: false, error: 'Live batch not found.' };
  }

  const res = await deleteLiveBatch(batchId, force);
  if (!res.success) {
    return res;
  }

  logAuditAction(admin.id, 'BATCH_DELETED', 'LiveBatch', batchId, {
    courseId: existing.courseId,
    batchCode: existing.batchCode,
  });

  revalidatePath(`/admin/courses/${existing.courseId}/batches`);
  revalidatePath('/admin/courses');
  revalidatePath('/learning');
  return { success: true };
}

export async function toggleBatchPublishAction(batchId: string) {
  await requireRole(['admin']);
  const batch = await getLiveBatchById(batchId);
  if (!batch) {
    return { success: false, error: 'Batch not found.' };
  }

  const updated = await updateLiveBatch(batchId, { isPublished: !batch.isPublished });
  revalidatePath(`/admin/courses/${batch.courseId}/batches`);
  revalidatePath('/admin/courses');
  return { success: true, isPublished: updated?.isPublished };
}

export async function recordBatchAttendanceAction(
  batchId: string,
  records: Array<{
    studentId: string;
    sessionDate: string;
    sessionTopic: string;
    status: 'present' | 'absent' | 'excused';
  }>
) {
  const user = await requireInstructorOrAdmin();
  const batch = await getLiveBatchById(batchId);
  if (!batch) {
    return { success: false, error: 'Batch not found.' };
  }

  // Instructors can only record attendance for batches they teach:
  if (user.role === 'instructor' && batch.instructorId !== user.id) {
    return {
      success: false,
      error: 'FORBIDDEN: You are not the assigned instructor for this live cohort batch.',
    };
  }

  // Verify that all students being marked are actively enrolled in this batch:
  const enrolledStudents = await getBatchEnrollments(batchId);
  const enrolledStudentIds = new Set(enrolledStudents.map((be) => be.studentId));
  for (const r of records) {
    if (!enrolledStudentIds.has(r.studentId)) {
      return {
        success: false,
        error: `FORBIDDEN: Student ${r.studentId} is not enrolled in this batch.`,
      };
    }
  }

  const payload = records.map((r) => ({
    ...r,
    markedByInstructorId: user.id,
  }));

  const res = await recordAttendance(batchId, payload);
  revalidatePath(`/admin/courses/${batch.courseId}/batches`);
  revalidatePath('/learning');
  return res;
}

export async function createLiveSessionAction(
  batchId: string,
  input: {
    sessionNumber: number;
    title: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    meetingPlatform: 'zoom' | 'google_meet' | 'microsoft_teams' | 'custom';
    meetingLink?: string;
    meetingId?: string;
    meetingPasscode?: string;
    status?: 'scheduled' | 'live' | 'completed' | 'cancelled';
    notes?: string;
  }
) {
  const user = await requireInstructorOrAdmin();
  const batch = await getLiveBatchById(batchId);
  if (!batch) return { success: false, error: 'Live cohort batch not found.' };

  if (user.role === 'instructor' && batch.instructorId !== user.id) {
    return { success: false, error: 'FORBIDDEN: You are not assigned to instruct this batch.' };
  }

  const session = await createLiveSession({
    batchId,
    sessionNumber: input.sessionNumber,
    title: input.title.trim(),
    sessionDate: input.sessionDate,
    startTime: input.startTime,
    endTime: input.endTime,
    meetingPlatform: input.meetingPlatform,
    meetingLink: input.meetingLink?.trim() || batch.meetingLink,
    meetingId: input.meetingId?.trim() || batch.meetingId,
    meetingPasscode: input.meetingPasscode?.trim(),
    status: input.status || 'scheduled',
    notes: input.notes?.trim(),
  });

  logAuditAction(user.id, 'LIVE_SESSION_CREATED', 'LiveSession', session.id, { batchId, title: session.title });
  revalidatePath(`/admin/courses/${batch.courseId}/batches`);
  revalidatePath('/learning');
  return { success: true, session };
}

export async function updateLiveSessionAction(
  sessionId: string,
  updates: Partial<LiveSession>
) {
  const user = await requireInstructorOrAdmin();
  const session = await getLiveSessionById(sessionId);
  if (!session) return { success: false, error: 'Session not found.' };

  const batch = await getLiveBatchById(session.batchId);
  if (user.role === 'instructor' && batch?.instructorId !== user.id) {
    return { success: false, error: 'FORBIDDEN: You are not assigned to instruct this batch.' };
  }

  const updated = await updateLiveSession(sessionId, updates);
  logAuditAction(user.id, 'LIVE_SESSION_UPDATED', 'LiveSession', sessionId);
  if (batch) {
    revalidatePath(`/admin/courses/${batch.courseId}/batches`);
    revalidatePath('/learning');
  }
  return { success: true, session: updated };
}

export async function deleteLiveSessionAction(sessionId: string) {
  const user = await requireInstructorOrAdmin();
  const session = await getLiveSessionById(sessionId);
  if (!session) return { success: false, error: 'Session not found.' };

  const batch = await getLiveBatchById(session.batchId);
  if (user.role === 'instructor' && batch?.instructorId !== user.id) {
    return { success: false, error: 'FORBIDDEN: You are not assigned to instruct this batch.' };
  }

  await deleteLiveSession(sessionId);
  logAuditAction(user.id, 'LIVE_SESSION_DELETED', 'LiveSession', sessionId);
  if (batch) {
    revalidatePath(`/admin/courses/${batch.courseId}/batches`);
    revalidatePath('/learning');
  }
  return { success: true };
}

export interface CouponInput {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderValue?: number;
  maxDiscountAmount?: number;
  maxUses?: number;
  startDate?: string;
  expiresAt?: string;
  isActive: boolean;
}

export async function createCouponAction(input: CouponInput) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const code = (input.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return { success: false, error: 'Coupon code must be 3–32 alphanumeric characters (A-Z, 0-9, -, _).' };
  }
  if (input.discountType !== 'percentage' && input.discountType !== 'fixed') {
    return { success: false, error: 'Invalid discount type.' };
  }
  const discountValue = Number(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { success: false, error: 'Discount value must be greater than zero.' };
  }
  if (input.discountType === 'percentage' && discountValue > 100) {
    return { success: false, error: 'Percentage discount cannot exceed 100%.' };
  }
  const minOrder = input.minOrderValue !== undefined ? Number(input.minOrderValue) : 0;
  if (!Number.isFinite(minOrder) || minOrder < 0) {
    return { success: false, error: 'Minimum order amount must be 0 or greater.' };
  }
  const maxDiscount =
    input.maxDiscountAmount !== undefined && input.maxDiscountAmount > 0
      ? Number(input.maxDiscountAmount)
      : null;
  const maxUses =
    input.maxUses !== undefined && input.maxUses > 0 ? Math.floor(Number(input.maxUses)) : null;

  if (input.startDate && input.expiresAt && new Date(input.startDate) > new Date(input.expiresAt)) {
    return { success: false, error: 'Expiry date must be on or after the start date.' };
  }

  const dup = await pool.query('SELECT id FROM public.coupons WHERE UPPER(code) = $1 LIMIT 1', [code]);
  if (dup.rows.length > 0) {
    return { success: false, error: `Coupon code "${code}" already exists.` };
  }

  const id = `cpn_${crypto.randomBytes(8).toString('hex')}`;
  const expiresAtIso = input.expiresAt ? new Date(input.expiresAt).toISOString() : null;

  await pool.query(
    `INSERT INTO public.coupons
      (id, code, discount_type, discount_value, max_discount_amount, min_order_amount, is_active, expires_at, usage_count, max_uses)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9)`,
    [id, code, input.discountType, discountValue, maxDiscount, minOrder, Boolean(input.isActive), expiresAtIso, maxUses]
  );

  logAuditAction(admin.id, 'COUPON_CREATED', 'Coupon', id, { code, discountType: input.discountType, discountValue });
  revalidatePath('/admin/coupons');
  return {
    success: true,
    coupon: {
      id,
      code,
      discountType: input.discountType,
      discountValue,
      minOrderValue: minOrder,
      maxDiscountAmount: maxDiscount ?? undefined,
      maxUses: maxUses ?? undefined,
      timesUsed: 0,
      isActive: Boolean(input.isActive),
      expiresAt: expiresAtIso ?? undefined,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function updateCouponAction(couponId: string, input: Omit<CouponInput, 'code'>) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const discountValue = Number(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { success: false, error: 'Discount value must be greater than zero.' };
  }
  if (input.discountType === 'percentage' && discountValue > 100) {
    return { success: false, error: 'Percentage discount cannot exceed 100%.' };
  }
  const minOrder = input.minOrderValue !== undefined ? Number(input.minOrderValue) : 0;
  const maxDiscount =
    input.maxDiscountAmount !== undefined && input.maxDiscountAmount > 0
      ? Number(input.maxDiscountAmount)
      : null;
  const maxUses =
    input.maxUses !== undefined && input.maxUses > 0 ? Math.floor(Number(input.maxUses)) : null;
  const expiresAtIso = input.expiresAt ? new Date(input.expiresAt).toISOString() : null;

  const res = await pool.query(
    `UPDATE public.coupons
     SET discount_type = $2,
         discount_value = $3,
         max_discount_amount = $4,
         min_order_amount = $5,
         is_active = $6,
         expires_at = $7,
         max_uses = $8,
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, code`,
    [couponId, input.discountType, discountValue, maxDiscount, minOrder, Boolean(input.isActive), expiresAtIso, maxUses]
  );

  if (res.rows.length === 0) {
    return { success: false, error: 'Coupon not found.' };
  }

  logAuditAction(admin.id, 'COUPON_UPDATED', 'Coupon', couponId, { code: res.rows[0].code });
  revalidatePath('/admin/coupons');
  return { success: true };
}

export async function deleteCouponAction(couponId: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const existing = await pool.query<{ id: string; code: string; usage_count: number }>(
    'SELECT id, code, usage_count FROM public.coupons WHERE id = $1',
    [couponId]
  );
  if (existing.rows.length === 0) {
    return { success: false, error: 'Coupon not found.' };
  }
  if (Number(existing.rows[0].usage_count) > 0) {
    return { success: false, error: 'Cannot delete a coupon with existing redemptions. Deactivate it instead.' };
  }

  await pool.query('DELETE FROM public.coupons WHERE id = $1', [couponId]);
  logAuditAction(admin.id, 'COUPON_DELETED', 'Coupon', couponId, { code: existing.rows[0].code });
  revalidatePath('/admin/coupons');
  return { success: true };
}

export async function generateCertificateAction(
  studentId: string,
  courseId: string,
  options?: { manualOverrideReason?: string; accreditationBadge?: string }
) {
  const admin = await requireAdmin();
  const { issueCertificateService } = await import('@/lib/certificates/service');

  const res = await issueCertificateService({
    studentId,
    courseId,
    issuanceMode: 'MANUAL',
    actorUserId: admin.id,
    manualOverrideReason: options?.manualOverrideReason,
    accreditationBadge: options?.accreditationBadge,
  });

  if (!res.success) {
    return { success: false, error: res.error || 'Could not generate certificate.' };
  }

  revalidatePath('/admin/certificates');
  revalidatePath('/learning/certificates');
  revalidatePath('/learning');
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true, certificateNumber: res.certificate?.certificateNumber };
}

export async function reissueCertificateAction(certificateId: string, reason?: string) {
  const admin = await requireAdmin();
  const { reissueCertificateService } = await import('@/lib/certificates/service');

  const res = await reissueCertificateService({
    certificateId,
    adminUserId: admin.id,
    reason,
  });

  if (!res.success) {
    return { success: false, error: res.error || 'Could not reissue certificate.' };
  }

  revalidatePath('/admin/certificates');
  revalidatePath('/learning/certificates');
  revalidatePath('/learning');
  if (res.certificate?.studentId) {
    revalidatePath(`/admin/students/${res.certificate.studentId}`);
  }
  return { success: true, certificateNumber: res.certificate?.certificateNumber };
}

export async function revokeCertificateAction(certificateId: string, reason: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    return { success: false, error: 'Please provide a revocation reason (at least 3 characters).' };
  }

  try {
    const res = await pool.query<{ certificate_number: string; student_id: string }>(
      `UPDATE public.certificates
       SET status = 'revoked', revoked_at = NOW(), revocation_reason = $2, revoked_by = $3
       WHERE id = $1 AND status = 'issued'
       RETURNING certificate_number, student_id`,
      [certificateId, cleanReason, admin.id]
    );
    if (res.rows.length === 0) {
      return { success: false, error: 'Active certificate not found or already revoked.' };
    }
    logAuditAction(admin.id, 'CERTIFICATE_REVOKED', 'Certificate', certificateId, {
      certificateNumber: res.rows[0].certificate_number,
      reason: cleanReason,
    });
    revalidatePath('/admin/certificates');
    revalidatePath('/learning/certificates');
    revalidatePath('/learning');
    revalidatePath(`/admin/students/${res.rows[0].student_id}`);
    return { success: true };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: certificates table is not yet applied.' };
    }
    throw err;
  }
}

export async function verifyCertificateAction(query: string) {
  await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const code = query.trim().toUpperCase();
  if (!code) return { success: false, error: 'Enter a certificate number or verification code.' };

  try {
    const res = await pool.query(
      `SELECT certificate_number, verification_code, student_name, course_title, status, issued_at, revocation_reason
       FROM public.certificates
       WHERE UPPER(certificate_number) = $1 OR UPPER(verification_code) = $1
       LIMIT 1`,
      [code]
    );
    if (res.rows.length === 0) {
      return { success: false, error: 'No matching certificate found in registry.' };
    }
    return { success: true, record: res.rows[0] };
  } catch (err: unknown) {
    const pgCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (pgCode === '42P01') {
      return { success: false, error: 'Pending migration: certificates table is not yet applied.' };
    }
    throw err;
  }
}

export interface AnnouncementInput {
  title: string;
  message: string;
  targetAudience: 'all_students' | 'specific_course' | 'instructors' | 'administrators';
  courseId?: string;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledFor?: string;
}

export async function createAnnouncementAction(input: AnnouncementInput) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const title = (input.title || '').trim();
  const message = (input.message || '').trim();
  if (title.length < 3) return { success: false, error: 'Title must be at least 3 characters.' };
  if (message.length < 5) return { success: false, error: 'Message must be at least 5 characters.' };
  if (input.targetAudience === 'specific_course' && !input.courseId) {
    return { success: false, error: 'Please select a target course.' };
  }

  const id = `ann_${crypto.randomBytes(8).toString('hex')}`;
  const scheduledIso = input.scheduledFor ? new Date(input.scheduledFor).toISOString() : null;
  const publishedIso = input.status === 'published' ? new Date().toISOString() : null;

  try {
    await pool.query(
      `INSERT INTO public.announcements
        (id, title, message, target_audience, course_id, status, scheduled_for, published_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        title,
        message,
        input.targetAudience,
        input.targetAudience === 'specific_course' ? input.courseId : null,
        input.status,
        scheduledIso,
        publishedIso,
        admin.id,
      ]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: apply 20261224000000_admin_certificates_and_announcements.sql first.' };
    }
    throw err;
  }

  logAuditAction(admin.id, 'ANNOUNCEMENT_CREATED', 'Announcement', id, { title, status: input.status });
  revalidatePath('/admin/announcements');
  return { success: true, id };
}

export async function updateAnnouncementStatusAction(
  announcementId: string,
  status: 'draft' | 'scheduled' | 'published' | 'archived'
) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  try {
    await pool.query(
      `UPDATE public.announcements
       SET status = $2,
           published_at = CASE WHEN $2 = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END,
           updated_at = NOW()
       WHERE id = $1`,
      [announcementId, status]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: announcements table is not yet applied.' };
    }
    throw err;
  }

  logAuditAction(admin.id, 'ANNOUNCEMENT_STATUS_UPDATED', 'Announcement', announcementId, { status });
  revalidatePath('/admin/announcements');
  return { success: true };
}

export async function sendAnnouncementEmailAction(announcementId: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  try {
    const annRes = await pool.query<{
      id: string;
      title: string;
      message: string;
      target_audience: string;
      course_id: string | null;
      course_title: string | null;
      status: string;
    }>(
      `SELECT a.id, a.title, a.message, a.target_audience, a.course_id, c.title AS course_title, a.status
       FROM public.announcements a
       LEFT JOIN public.courses c ON c.id = a.course_id
       WHERE a.id = $1`,
      [announcementId]
    );
    if (annRes.rows.length === 0) {
      return { success: false, error: 'Announcement not found.' };
    }
    const ann = annRes.rows[0];
    if (ann.status !== 'published') {
      return { success: false, error: 'Only published announcements can be emailed.' };
    }

    let recipientsRes;
    if (ann.target_audience === 'specific_course' && ann.course_id) {
      recipientsRes = await pool.query<{ name: string; email: string }>(
        `SELECT DISTINCT u.name, u.email
         FROM public.enrollments e
         JOIN public.users u ON u.id = e.student_id
         WHERE e.course_id = $1 AND e.status = 'active' AND u.is_active = true`,
        [ann.course_id]
      );
    } else {
      const roleMap: Record<string, string> = {
        all_students: 'student',
        instructors: 'instructor',
        administrators: 'admin',
      };
      const targetRole = roleMap[ann.target_audience] || 'student';
      recipientsRes = await pool.query<{ name: string; email: string }>(
        `SELECT name, email FROM public.users WHERE role = $1 AND is_active = true`,
        [targetRole]
      );
    }

    let sentCount = 0;
    for (const r of recipientsRes.rows) {
      if (ann.course_title) {
        const res = await sendCourseNotificationEmail({
          toEmail: r.email,
          recipientName: r.name,
          courseTitle: ann.course_title,
          headline: ann.title,
          message: ann.message,
          actionPath: '/learning',
        });
        if (res.sent) sentCount++;
      } else {
        const tpl = buildCourseNotificationTemplate({
          recipientName: r.name,
          courseTitle: 'YSM Infotech LMS Announcement',
          headline: ann.title,
          message: ann.message,
        });
        const res = await sendTransactionalEmail({
          category: 'course_notification',
          toEmail: r.email,
          ...tpl,
        });
        if (res.sent) sentCount++;
      }
    }

    await pool.query('UPDATE public.announcements SET email_sent_at = NOW() WHERE id = $1', [announcementId]);
    logAuditAction(admin.id, 'ANNOUNCEMENT_EMAILED', 'Announcement', announcementId, { sentCount });
    revalidatePath('/admin/announcements');
    return { success: true, sentCount };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: announcements table is not yet applied.' };
    }
    throw err;
  }
}
