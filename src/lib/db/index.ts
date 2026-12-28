import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  APPROVED_COURSES,
  buildApprovedCatalogFallbackCourse,
  filterAndOrderApprovedCourses,
  getApprovedCourseSpec,
} from '@/lib/catalog/approved-courses';
import { ALL_DETAILED_COURSES } from '@/data/courses';
import {
  LMSDatabase,
  User,
  Course,
  CourseDeliveryType,
  CourseStatus,
  CourseCategory,
  CourseSection,
  Lesson,
  Enrollment,
  LessonProgress,
  CourseProgress,
  Order,
  OrderItem,
  Payment,
  Quiz,
  QuizAttempt,
  Assignment,
  AssignmentSubmission,
  Announcement,
  Review,
  Certificate,
  Coupon,
  LiveBatch,
  LiveSession,
  BatchEnrollment,
  AttendanceRecord,
  PasswordResetToken,
} from './schema';
import { createInitialSeed } from './seed';
import {
  isStrictPostgresRuntime,
  assertDatabaseConfigured,
  isPostgresConfigured,
  loadDatabaseFromPostgres,
  PaginationOptions,
  PaginatedResult,
  OrdersSummary,
  EligibleOrderForRefund,
  pgGetUsersPage,
  pgGetUserRoleCounts,
  pgGetOrdersPage,
  pgGetOrdersSummary,
  pgGetEligibleOrdersForRefundPage,
  pgGetEnrollmentsPage,
  pgUpsertCourse,
  pgDeleteCourse,
  pgUpsertSection,
  pgDeleteSection,
  pgUpsertLesson,
  pgDeleteLesson,
  pgUpsertLiveBatch,
  pgDeleteLiveBatch,
  pgUpsertLiveSession,
  pgDeleteLiveSession,
  pgUpsertBatchEnrollment,
  pgUpsertAttendanceRecord,
  pgUpsertEnrollment,
  pgCreateEnrollmentAtomic,
  pgUpsertCourseProgress,
  pgUpsertLessonProgress,
  pgUpsertOrder,
  pgRecordPaymentAndFulfill as pgRecordPayment,
  pgUpsertUser,
  getCleanDatabaseUrl,
  pgFindUserByEmail,
  pgFindUserById,
  pgGetAllUsers,
  pgGetCourseById,
  pgGetCourseBySlug,
  pgGetAllCourses,
  pgGetPublishedCourses,
  pgGetCategories,
  pgGetAllInstructors,
  pgGetSectionsByCourseId,
  pgGetLessonsByCourseId,
  pgGetLessonById,
  pgHasCourseAccess,
  pgGetAuthorizedLessonsForCourse,
  pgGetEnrollment,
  pgGetEnrollmentsByStudentId,
  pgGetAllEnrollments,
  pgGetCourseProgress,
  pgGetLessonProgress,
  pgGetLessonProgressByCourse,
  pgMarkLessonCompleteTransactional,
  pgGetOrderById,
  pgGetOrdersByStudentId,
  pgGetAllOrders,
  pgGetAllCoupons,
  pgGetCouponByCode,
  pgToggleCouponActive,
  pgGetLiveBatches,
  pgGetLiveBatchById,
  pgGetLiveSessions,
  pgGetLiveSessionById,
  pgGetBatchEnrollments,
  pgGetAttendanceRecords,
  pgGetStudentLiveTraining,
  pgGetStudentELearning,
  pgGetAdminDashboardStats,
  pgGetCertificatesByStudentId,
  pgRefundOrder,
  pgCanDeleteCourse,
  pgLogAuditAction,
  pgCreatePasswordResetToken,
  pgFindValidPasswordResetToken,
  pgResetUserPasswordWithToken,
  getPool,
  pgVerifyAndResetPasswordWithOtp,
  pgConsumeRateLimitBucket,
} from './postgres';

export {
  isStrictPostgresRuntime,
  isPostgresConfigured,
  assertDatabaseConfigured,
  loadDatabaseFromPostgres,
  getCleanDatabaseUrl,
};

function shouldUsePostgres(): boolean {
  if (isStrictPostgresRuntime()) {
    assertDatabaseConfigured();
    return true;
  }
  return isPostgresConfigured();
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'ysm_lms_database.json');
const BAK_FILE = path.join(DATA_DIR, 'ysm_lms_database.json.bak');

// In-memory cache for local development JSON mode only
let cachedDb: LMSDatabase | null = null;
let lastLoadedMtime = 0;

function ensureDataDirectory() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * @deprecated Legacy bounded snapshot loader. Do not use for analytics or full-table reads.
 * Synchronize in-memory cache and local file with the authoritative PostgreSQL state.
 * In Vercel Preview and Production, never caches or writes to local filesystem.
 */
export async function syncDatabaseWithPostgres(): Promise<LMSDatabase> {
  if (!shouldUsePostgres()) {
    return getDatabase();
  }
  const pgDb = await loadDatabaseFromPostgres();
  if (!isStrictPostgresRuntime()) {
    cachedDb = pgDb;
    saveDatabase(pgDb);
  }
  return pgDb;
}

/**
 * @deprecated Legacy bounded snapshot loader. Use targeted SQL queries instead.
 */
export async function getDatabaseAsync(): Promise<LMSDatabase> {
  if (isStrictPostgresRuntime()) {
    // Fail closed in Preview/Production: propagate missing DATABASE_URL or PG connection failures
    return await syncDatabaseWithPostgres();
  }
  if (shouldUsePostgres()) {
    try {
      return await syncDatabaseWithPostgres();
    } catch (err) {
      console.warn('[PostgreSQL Read Notice] Fallback to verified local replica cache (dev only):', err);
    }
  }
  return getDatabase();
}

/**
 * Load database from disk or initialize with seed data.
 * Strictly disabled in Vercel Preview and Production.
 */
export function getDatabase(): LMSDatabase {
  if (isStrictPostgresRuntime()) {
    throw new Error(
      'DATABASE CONFIGURATION ERROR: Synchronous local JSON database access (getDatabase) is disabled in Vercel Preview and Production environments.'
    );
  }
  if (!isStrictPostgresRuntime() && cachedDb) return cachedDb;
  ensureDataDirectory();

  if (!fs.existsSync(DB_FILE)) {
    if (fs.existsSync(BAK_FILE)) {
      try {
        const bakRaw = fs.readFileSync(BAK_FILE, 'utf-8');
        cachedDb = JSON.parse(bakRaw) as LMSDatabase;
        saveDatabase(cachedDb);
        return cachedDb;
      } catch (e) {
        console.error('Backup recovery failed:', e);
      }
    }
    const initialData = createInitialSeed();
    saveDatabase(initialData);
    cachedDb = initialData;
    return cachedDb;
  }

  try {
    const stat = fs.statSync(DB_FILE);
    if (cachedDb && stat.mtimeMs <= lastLoadedMtime) {
      return cachedDb;
    }

    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    cachedDb = JSON.parse(raw) as LMSDatabase;
    if (!cachedDb.liveBatches) cachedDb.liveBatches = [];
    if (!cachedDb.batchEnrollments) cachedDb.batchEnrollments = [];
    if (!cachedDb.attendanceRecords) cachedDb.attendanceRecords = [];
    lastLoadedMtime = stat.mtimeMs;
    return cachedDb;
  } catch (err) {
    console.error('Failed to read LMS database file, attempting backup recovery:', err);
    if (fs.existsSync(BAK_FILE)) {
      try {
        const bakRaw = fs.readFileSync(BAK_FILE, 'utf-8');
        cachedDb = JSON.parse(bakRaw) as LMSDatabase;
        if (!cachedDb.liveBatches) cachedDb.liveBatches = [];
        if (!cachedDb.batchEnrollments) cachedDb.batchEnrollments = [];
        if (!cachedDb.attendanceRecords) cachedDb.attendanceRecords = [];
        return cachedDb;
      } catch (bakErr) {
        console.error('Backup read also failed:', bakErr);
      }
    }
    if (!isStrictPostgresRuntime() && cachedDb) return cachedDb;
    throw new Error(`LMS database file is corrupted and unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Persist database to disk using atomic rename and rolling backup to prevent corruption.
 * Strictly disabled in Vercel Preview and Production.
 */
export function saveDatabase(db: LMSDatabase): void {
  if (isStrictPostgresRuntime()) {
    throw new Error(
      'DATABASE CONFIGURATION ERROR: Local JSON file persistence (saveDatabase) is disabled in Vercel Preview and Production environments.'
    );
  }

  cachedDb = db;

  // When PostgreSQL is active in local dev, never write to local JSON disk files
  if (shouldUsePostgres()) {
    return;
  }

  ensureDataDirectory();

  if (fs.existsSync(DB_FILE)) {
    try {
      fs.copyFileSync(DB_FILE, BAK_FILE);
    } catch {
      // Non-fatal if backup copy fails
    }
  }

  const tempFile = `${DB_FILE}.${Date.now()}.${Math.random().toString(36).substring(2, 6)}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tempFile, DB_FILE);

  try {
    lastLoadedMtime = fs.statSync(DB_FILE).mtimeMs;
  } catch {
    lastLoadedMtime = Date.now();
  }
}

// -------------------------------------------------------------
// USER OPERATIONS
// -------------------------------------------------------------

export async function findUserByEmail(email: string): Promise<User | undefined> {
  if (shouldUsePostgres()) {
    return await pgFindUserByEmail(email);
  }
  const db = getDatabase();
  const normalized = email.toLowerCase().trim();
  return db.users.find((u) => u.email.toLowerCase() === normalized);
}

export async function findUserById(id: string): Promise<User | undefined> {
  if (shouldUsePostgres()) {
    return await pgFindUserById(id);
  }
  const db = getDatabase();
  return db.users.find((u) => u.id === id);
}

export async function createUser(user: User): Promise<User> {
  if (shouldUsePostgres()) {
    await pgUpsertUser(user);
    if (!isStrictPostgresRuntime() && cachedDb) {
      cachedDb.users.push(user);
    }
    return user;
  }
  const db = getDatabase();
  db.users.push(user);
  if (user.role === 'student') {
    db.studentProfiles.push({
      id: `prof_${user.id}`,
      userId: user.id,
      completedCoursesCount: 0,
      certificatesCount: 0,
      updatedAt: new Date().toISOString(),
    });
  }
  saveDatabase(db);
  return user;
}

export async function updateUser(id: string, updates: Partial<User>): Promise<User | undefined> {
  if (shouldUsePostgres()) {
    const existing = await pgFindUserById(id);
    if (!existing) return undefined;
    const merged: User = { ...existing, ...updates, updatedAt: new Date().toISOString() };
    await pgUpsertUser(merged);
    return merged;
  }
  const db = getDatabase();
  const idx = db.users.findIndex((u) => u.id === id);
  if (idx === -1) return undefined;
  db.users[idx] = { ...db.users[idx], ...updates, updatedAt: new Date().toISOString() };
  saveDatabase(db);
  return db.users[idx];
}

export { pgGetUsersPage, pgGetOrdersPage, pgGetEnrollmentsPage };

export async function getUsersPage(opts?: PaginationOptions): Promise<PaginatedResult<User>> {
  if (shouldUsePostgres()) {
    return await pgGetUsersPage(opts);
  }
  const db = getDatabase();
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts?.pageSize || 50)));
  const sorted = [...db.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const offset = (page - 1) * pageSize;
  return {
    items: sorted.slice(offset, offset + pageSize),
    total: sorted.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(sorted.length / pageSize)),
  };
}

export async function getUserRoleCounts(): Promise<{
  admin: number;
  instructor: number;
  student: number;
  total: number;
}> {
  if (shouldUsePostgres()) {
    return await pgGetUserRoleCounts();
  }
  const db = getDatabase();
  return {
    admin: db.users.filter((u) => u.role === 'admin').length,
    instructor: db.users.filter((u) => u.role === 'instructor').length,
    student: db.users.filter((u) => u.role === 'student').length,
    total: db.users.length,
  };
}

export async function getAllUsers(opts?: PaginationOptions): Promise<User[]> {
  if (shouldUsePostgres()) {
    return await pgGetAllUsers(opts);
  }
  const db = getDatabase();
  if (!opts) return db.users.slice(0, 200);
  const page = Math.max(1, opts.page || 1);
  const size = Math.min(200, Math.max(1, opts.pageSize || 50));
  return db.users.slice((page - 1) * size, page * size);
}

// -------------------------------------------------------------
// COURSE & CATEGORY OPERATIONS
// -------------------------------------------------------------

/**
 * Normalizes course fields for complete backward and forward compatibility.
 * Keeps regularPrice & price, sellingPrice & discountPrice, and status & isPublished synchronized.
 */
export function normalizeCourse(c: Course): Course {
  const regularPrice = c.regularPrice ?? c.price ?? 9999;
  const sellingPrice = c.sellingPrice ?? c.discountPrice ?? Math.round(regularPrice * 0.5);
  const discountPercentage =
    c.discountPercentage ??
    (regularPrice > 0 ? Math.round(((regularPrice - sellingPrice) / regularPrice) * 100) : 0);
  const status: CourseStatus = c.status ?? (c.isPublished ? 'published' : 'draft');
  const isPublished = status === 'published';
  const approvedSpec = getApprovedCourseSpec(c);
  const normalizedTitle = approvedSpec ? approvedSpec.title : c.title;

  return {
    ...c,
    title: normalizedTitle,
    deliveryType: c.deliveryType || 'LIVE_INSTRUCTOR_LED',
    supportsELearning:
      typeof c.supportsELearning === 'boolean'
        ? c.supportsELearning
        : (c.deliveryType || 'LIVE_INSTRUCTOR_LED') === 'RECORDED_SELF_PACED',
    supportsLiveTraining:
      typeof c.supportsLiveTraining === 'boolean'
        ? c.supportsLiveTraining
        : (c.deliveryType || 'LIVE_INSTRUCTOR_LED') === 'LIVE_INSTRUCTOR_LED',
    regularPrice,
    sellingPrice,
    price: regularPrice,
    discountPrice: sellingPrice,
    discountPercentage,
    discountEnabled: c.discountEnabled ?? true,
    status,
    isPublished,
    validityType: c.validityType ?? 'lifetime',
    validityDuration: c.validityDuration ?? 365,
    validityDurationUnit: c.validityDurationUnit ?? 'Days',
    language: c.language ?? 'English',
    promotionalVideoUrl: c.promotionalVideoUrl || c.promoVideoUrl,
    promoVideoUrl: c.promoVideoUrl || c.promotionalVideoUrl,
    seoTitle: c.seoTitle || `${c.title} Training & Certification | YSM Infotech`,
    seoDescription: c.seoDescription || c.description.slice(0, 160),
    tags: c.tags || c.toolsCovered || [],
  };
}

export async function getAllCourses(): Promise<Course[]> {
  if (shouldUsePostgres()) {
    const list = await pgGetAllCourses();
    return list.map(normalizeCourse).sort((a, b) => a.displayOrder - b.displayOrder);
  }
  const db = getDatabase();
  return db.courses.map(normalizeCourse).sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getPublishedCourses(): Promise<Course[]> {
  const rawPublished = shouldUsePostgres()
    ? (await pgGetPublishedCourses())
        .map(normalizeCourse)
        .filter((c) => c.isPublished && c.status !== 'archived')
    : getDatabase()
        .courses.map(normalizeCourse)
        .filter((c) => c.isPublished && c.status !== 'archived');

  const approved = filterAndOrderApprovedCourses(rawPublished);
  const existingSlugs = new Set(approved.map((c) => c.slug.toLowerCase()));
  const existingIds = new Set(approved.map((c) => c.id.toLowerCase()));

  for (const spec of APPROVED_COURSES) {
    const hasMatch =
      existingIds.has(spec.id.toLowerCase()) ||
      existingSlugs.has(spec.slug.toLowerCase()) ||
      Boolean(spec.aliases?.some((a) => existingSlugs.has(a.toLowerCase())));
    if (!hasMatch) {
      const detailed = ALL_DETAILED_COURSES.find(
        (d) => d.slug.toLowerCase() === spec.slug.toLowerCase()
      );
      approved.push(
        buildApprovedCatalogFallbackCourse(spec, detailed ? {
          subtitle: `${spec.title} • ${detailed.level}`,
          description: detailed.overviewParagraphs?.[0],
          duration: detailed.duration,
          skillLevel: detailed.level,
          toolsCovered: detailed.tools?.map((t) => t.name),
          learningOutcomes: detailed.highlights,
          overviewParagraphs: detailed.overviewParagraphs,
        } : undefined)
      );
    }
  }

  return filterAndOrderApprovedCourses(approved);
}

export async function getCourseBySlug(slug: string): Promise<Course | undefined> {
  if (shouldUsePostgres()) {
    const course = await pgGetCourseBySlug(slug);
    return course ? normalizeCourse(course) : undefined;
  }
  const db = getDatabase();
  const normalized = slug.toLowerCase().trim();
  const course = db.courses.find((c) => c.slug.toLowerCase() === normalized);
  return course ? normalizeCourse(course) : undefined;
}

export async function getCourseById(id: string): Promise<Course | undefined> {
  if (shouldUsePostgres()) {
    const course = await pgGetCourseById(id);
    return course ? normalizeCourse(course) : undefined;
  }
  const db = getDatabase();
  const course = db.courses.find((c) => c.id === id);
  return course ? normalizeCourse(course) : undefined;
}

export async function getCategories(): Promise<CourseCategory[]> {
  if (shouldUsePostgres()) {
    return await pgGetCategories();
  }
  const db = getDatabase();
  return db.categories.sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function createCourse(course: Course): Promise<Course> {
  const normalized = normalizeCourse(course);
  if (shouldUsePostgres()) {
    await pgUpsertCourse(normalized);
    if (!isStrictPostgresRuntime() && cachedDb) {
      cachedDb.courses.push(normalized);
    }
    return normalized;
  }
  const db = getDatabase();
  db.courses.push(normalized);
  saveDatabase(db);
  return normalized;
}

export async function updateCourse(id: string, updates: Partial<Course>): Promise<Course | undefined> {
  if (shouldUsePostgres()) {
    const current = await pgGetCourseById(id);
    if (!current) return undefined;

    const regularPrice =
      updates.regularPrice !== undefined
        ? updates.regularPrice
        : updates.price !== undefined
        ? updates.price
        : current.regularPrice ?? current.price;

    const sellingPrice =
      updates.sellingPrice !== undefined
        ? updates.sellingPrice
        : updates.discountPrice !== undefined
        ? updates.discountPrice
        : current.sellingPrice ?? current.discountPrice;

    const discountPercentage =
      updates.discountPercentage !== undefined
        ? updates.discountPercentage
        : regularPrice > 0
        ? Math.round(((regularPrice - sellingPrice) / regularPrice) * 100)
        : 0;

    const status: CourseStatus =
      updates.status !== undefined
        ? updates.status
        : updates.isPublished !== undefined
        ? updates.isPublished
          ? 'published'
          : 'draft'
        : current.status ?? (current.isPublished ? 'published' : 'draft');
    const isPublished = status === 'published';

    const merged: Course = {
      ...current,
      ...updates,
      regularPrice,
      sellingPrice,
      price: regularPrice,
      discountPrice: sellingPrice,
      discountPercentage,
      status,
      isPublished,
      updatedAt: new Date().toISOString(),
    };

    await pgUpsertCourse(merged);
    if (!isStrictPostgresRuntime() && cachedDb) {
      const idx = cachedDb.courses.findIndex((c) => c.id === id);
      if (idx !== -1) cachedDb.courses[idx] = merged;
    }
    return normalizeCourse(merged);
  }

  const db = getDatabase();
  const idx = db.courses.findIndex((c) => c.id === id);
  if (idx === -1) return undefined;

  const current = db.courses[idx];
  const regularPrice =
    updates.regularPrice !== undefined
      ? updates.regularPrice
      : updates.price !== undefined
      ? updates.price
      : current.regularPrice ?? current.price;

  const sellingPrice =
    updates.sellingPrice !== undefined
      ? updates.sellingPrice
      : updates.discountPrice !== undefined
      ? updates.discountPrice
      : current.sellingPrice ?? current.discountPrice;

  const discountPercentage =
    updates.discountPercentage !== undefined
      ? updates.discountPercentage
      : regularPrice > 0
      ? Math.round(((regularPrice - sellingPrice) / regularPrice) * 100)
      : 0;

  const status: CourseStatus =
    updates.status !== undefined
      ? updates.status
      : updates.isPublished !== undefined
      ? updates.isPublished
        ? 'published'
        : 'draft'
      : current.status ?? (current.isPublished ? 'published' : 'draft');
  const isPublished = status === 'published';

  const merged: Course = {
    ...current,
    ...updates,
    regularPrice,
    sellingPrice,
    price: regularPrice,
    discountPrice: sellingPrice,
    discountPercentage,
    status,
    isPublished,
    updatedAt: new Date().toISOString(),
  };

  db.courses[idx] = merged;
  saveDatabase(db);
  return normalizeCourse(merged);
}

export async function duplicateCourse(courseId: string): Promise<Course | undefined> {
  const source = await getCourseById(courseId);
  if (!source) return undefined;

  const now = new Date().toISOString();
  const baseSlug = source.slug.replace(/-copy(-\d+)?$/, '');
  const timestamp = Date.now().toString().slice(-4);
  const newSlug = `${baseSlug}-copy-${timestamp}`;
  const newId = `crs_${newSlug.replace(/[^a-z0-9]/g, '_')}`;

  const allCourses = await getAllCourses();
  const duplicatedCourse: Course = normalizeCourse({
    ...source,
    id: newId,
    slug: newSlug,
    title: `${source.title} (Copy)`,
    isPublished: false,
    status: 'draft',
    studentsCount: 0,
    reviewsCount: 0,
    rating: 5.0,
    displayOrder: allCourses.length + 1,
    createdAt: now,
    updatedAt: now,
  });

  if (shouldUsePostgres()) {
    await pgUpsertCourse(duplicatedCourse);
    const sourceSections = await getSectionsByCourseId(courseId);
    for (const sec of sourceSections) {
      const newSectionId = `sec_${newId}_${Math.random().toString(36).substring(2, 7)}`;
      const clonedSection: CourseSection = {
        ...sec,
        id: newSectionId,
        courseId: newId,
        createdAt: now,
      };
      await pgUpsertSection(clonedSection);

      const sourceLessons = await getLessonsByCourseId(courseId);
      const sectionLessons = sourceLessons.filter((l) => l.sectionId === sec.id);
      for (const les of sectionLessons) {
        const clonedLesson: Lesson = {
          ...les,
          id: `les_${newSectionId}_${Math.random().toString(36).substring(2, 7)}`,
          sectionId: newSectionId,
          courseId: newId,
          createdAt: now,
          updatedAt: now,
        };
        await pgUpsertLesson(clonedLesson);
      }
    }
    return duplicatedCourse;
  }

  const db = getDatabase();
  db.courses.push(duplicatedCourse);

  const sourceSections = db.sections.filter((s) => s.courseId === courseId);
  for (const sec of sourceSections) {
    const newSectionId = `sec_${newId}_${Math.random().toString(36).substring(2, 7)}`;
    const clonedSection: CourseSection = {
      ...sec,
      id: newSectionId,
      courseId: newId,
      createdAt: now,
    };
    db.sections.push(clonedSection);

    const sourceLessons = db.lessons.filter((l) => l.sectionId === sec.id);
    for (const les of sourceLessons) {
      const clonedLesson: Lesson = {
        ...les,
        id: `les_${newSectionId}_${Math.random().toString(36).substring(2, 7)}`,
        sectionId: newSectionId,
        courseId: newId,
        createdAt: now,
        updatedAt: now,
      };
      db.lessons.push(clonedLesson);
    }
  }

  saveDatabase(db);
  return duplicatedCourse;
}

export async function canDeleteCourse(
  courseId: string
): Promise<{ canDelete: boolean; enrolledCount: number; message?: string }> {
  if (shouldUsePostgres()) {
    return await pgCanDeleteCourse(courseId);
  }
  const db = getDatabase();
  const enrollments = db.enrollments.filter((e) => e.courseId === courseId);
  if (enrollments.length > 0) {
    return {
      canDelete: false,
      enrolledCount: enrollments.length,
      message: `Course has ${enrollments.length} active or historical student enrollments. For data integrity, archive the course instead of deleting.`,
    };
  }
  return { canDelete: true, enrolledCount: 0 };
}

export async function deleteCourse(
  courseId: string,
  force = false
): Promise<{ success: boolean; error?: string }> {
  const check = await canDeleteCourse(courseId);
  if (!check.canDelete && !force) {
    return { success: false, error: check.message };
  }

  if (shouldUsePostgres()) {
    await pgDeleteCourse(courseId);
    if (!isStrictPostgresRuntime() && cachedDb) {
      cachedDb.courses = cachedDb.courses.filter((c) => c.id !== courseId);
      cachedDb.sections = cachedDb.sections.filter((s) => s.courseId !== courseId);
      cachedDb.lessons = cachedDb.lessons.filter((l) => l.courseId !== courseId);
    }
    return { success: true };
  }

  const db = getDatabase();
  const initialCount = db.courses.length;
  db.courses = db.courses.filter((c) => c.id !== courseId);
  db.sections = db.sections.filter((s) => s.courseId !== courseId);
  db.lessons = db.lessons.filter((l) => l.courseId !== courseId);
  db.quizzes = db.quizzes.filter((q) => q.courseId !== courseId);
  db.assignments = db.assignments.filter((a) => a.courseId !== courseId);

  if (db.courses.length !== initialCount) {
    saveDatabase(db);
    return { success: true };
  }
  return { success: false, error: 'Course not found.' };
}

export interface InstructorViewRecord {
  id: string; // User ID
  name: string;
  email: string;
  title: string;
  bio: string;
  expertise: string[];
  avatarUrl?: string;
  assignedCourseIds: string[];
}

export async function getAllInstructors(): Promise<InstructorViewRecord[]> {
  if (shouldUsePostgres()) {
    return await pgGetAllInstructors();
  }
  const db = getDatabase();
  const instructorUsers = db.users.filter((u) => u.role === 'instructor' || u.role === 'admin');

  return instructorUsers.map((u) => {
    const profile = db.instructorProfiles.find((p) => p.userId === u.id);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      title:
        profile?.title ||
        (u.role === 'admin' ? 'Master Academic Director & Enterprise Architect' : 'Senior Corporate Faculty'),
      bio:
        profile?.bio ||
        'Senior technology professional with deep industry expertise in enterprise deployments.',
      expertise: profile?.expertise || ['Artificial Intelligence', 'Data Engineering', 'Cloud DevOps'],
      avatarUrl: u.avatarUrl,
      assignedCourseIds:
        profile?.assignedCourseIds ||
        db.courses.filter((c) => c.instructorId === u.id).map((c) => c.id),
    };
  });
}

// -------------------------------------------------------------
// SECTIONS & LESSONS OPERATIONS
// -------------------------------------------------------------

export async function getSectionsByCourseId(courseId: string): Promise<CourseSection[]> {
  if (shouldUsePostgres()) {
    return await pgGetSectionsByCourseId(courseId);
  }
  const db = getDatabase();
  return db.sections.filter((s) => s.courseId === courseId).sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getLessonsByCourseId(courseId: string): Promise<Lesson[]> {
  if (shouldUsePostgres()) {
    return await pgGetLessonsByCourseId(courseId);
  }
  const db = getDatabase();
  return db.lessons.filter((l) => l.courseId === courseId).sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getLessonsBySectionId(sectionId: string): Promise<Lesson[]> {
  if (shouldUsePostgres()) {
    const lessons = await pgGetLessonsByCourseId('');
    return lessons.filter((l) => l.sectionId === sectionId).sort((a, b) => a.displayOrder - b.displayOrder);
  }
  const db = getDatabase();
  return db.lessons.filter((l) => l.sectionId === sectionId).sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getLessonById(id: string): Promise<Lesson | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetLessonById(id);
  }
  const db = getDatabase();
  return db.lessons.find((l) => l.id === id);
}

export async function createSection(section: CourseSection): Promise<CourseSection> {
  if (shouldUsePostgres()) {
    await pgUpsertSection(section);
    if (!isStrictPostgresRuntime() && cachedDb) cachedDb.sections.push(section);
    return section;
  }
  const db = getDatabase();
  db.sections.push(section);
  saveDatabase(db);
  return section;
}

export async function updateSection(id: string, updates: Partial<CourseSection>): Promise<CourseSection | undefined> {
  if (shouldUsePostgres()) {
    const sections = await pgGetSectionsByCourseId(updates.courseId || '');
    const current = sections.find((s) => s.id === id);
    if (!current) {
      const merged: CourseSection = {
        id,
        courseId: updates.courseId || '',
        title: updates.title || 'Untitled Section',
        displayOrder: updates.displayOrder || 1,
        isPublished: updates.isPublished ?? true,
        createdAt: new Date().toISOString(),
        ...updates,
      };
      await pgUpsertSection(merged);
      return merged;
    }
    const merged: CourseSection = { ...current, ...updates };
    await pgUpsertSection(merged);
    return merged;
  }
  const db = getDatabase();
  const idx = db.sections.findIndex((s) => s.id === id);
  if (idx === -1) return undefined;
  db.sections[idx] = { ...db.sections[idx], ...updates };
  saveDatabase(db);
  return db.sections[idx];
}

export async function deleteSection(id: string): Promise<boolean> {
  if (shouldUsePostgres()) {
    await pgDeleteSection(id);
    if (!isStrictPostgresRuntime() && cachedDb) {
      cachedDb.sections = cachedDb.sections.filter((s) => s.id !== id);
      cachedDb.lessons = cachedDb.lessons.filter((l) => l.sectionId !== id);
    }
    return true;
  }
  const db = getDatabase();
  db.sections = db.sections.filter((s) => s.id !== id);
  db.lessons = db.lessons.filter((l) => l.sectionId !== id);
  saveDatabase(db);
  return true;
}

export async function reorderSections(courseId: string, sectionIds: string[]): Promise<CourseSection[]> {
  const courseSections = await getSectionsByCourseId(courseId);
  const updated: CourseSection[] = [];
  for (let index = 0; index < sectionIds.length; index++) {
    const sec = courseSections.find((s) => s.id === sectionIds[index]);
    if (sec) {
      sec.displayOrder = index + 1;
      if (shouldUsePostgres()) {
        await pgUpsertSection(sec);
      }
      updated.push(sec);
    }
  }
  if (!shouldUsePostgres()) {
    const db = getDatabase();
    saveDatabase(db);
  }
  return updated.sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function createLesson(lesson: Lesson): Promise<Lesson> {
  if (shouldUsePostgres()) {
    await pgUpsertLesson(lesson);
    if (!isStrictPostgresRuntime() && cachedDb) cachedDb.lessons.push(lesson);
    return lesson;
  }
  const db = getDatabase();
  db.lessons.push(lesson);
  saveDatabase(db);
  return lesson;
}

export async function updateLesson(id: string, updates: Partial<Lesson>): Promise<Lesson | undefined> {
  if (shouldUsePostgres()) {
    const current = await pgGetLessonById(id);
    if (!current) return undefined;
    const merged: Lesson = { ...current, ...updates, updatedAt: new Date().toISOString() };
    await pgUpsertLesson(merged);
    return merged;
  }
  const db = getDatabase();
  const idx = db.lessons.findIndex((l) => l.id === id);
  if (idx === -1) return undefined;
  db.lessons[idx] = { ...db.lessons[idx], ...updates };
  saveDatabase(db);
  return db.lessons[idx];
}

export async function deleteLesson(id: string): Promise<boolean> {
  if (shouldUsePostgres()) {
    await pgDeleteLesson(id);
    if (!isStrictPostgresRuntime() && cachedDb) {
      cachedDb.lessons = cachedDb.lessons.filter((l) => l.id !== id);
    }
    return true;
  }
  const db = getDatabase();
  db.lessons = db.lessons.filter((l) => l.id !== id);
  saveDatabase(db);
  return true;
}

// -------------------------------------------------------------
// ENROLLMENT & ACCESS PERMISSIONS
// -------------------------------------------------------------

export async function hasCourseAccess(studentId: string, courseId: string): Promise<boolean> {
  if (shouldUsePostgres()) {
    return await pgHasCourseAccess(studentId, courseId);
  }
  const db = getDatabase();
  const user = db.users.find((u) => u.id === studentId);
  if (user && (user.role === 'admin' || user.role === 'instructor')) {
    return true;
  }
  let needsSave = false;
  const hasValid = db.enrollments.some((e) => {
    if (e.studentId !== studentId || e.courseId !== courseId) return false;
    if (e.status !== 'active') return false;
    if (e.expiresAt && new Date(e.expiresAt).getTime() <= Date.now()) {
      e.status = 'expired';
      needsSave = true;
      return false;
    }
    return true;
  });
  if (needsSave) {
    saveDatabase(db);
  }
  return hasValid;
}

export async function getAuthorizedLessonsForCourse(
  courseId: string,
  studentId?: string | null
): Promise<Lesson[]> {
  if (shouldUsePostgres()) {
    return await pgGetAuthorizedLessonsForCourse(courseId, studentId || undefined);
  }
  const db = getDatabase();
  const isEnrolled = studentId ? await hasCourseAccess(studentId, courseId) : false;

  return db.lessons
    .filter((l) => l.courseId === courseId && l.isPublished !== false)
    .sort((a, b) => (a.position ?? a.displayOrder) - (b.position ?? b.displayOrder))
    .map((lesson) => {
      const isFree = Boolean(lesson.isFreePreview || lesson.isPreview);
      if (isEnrolled || isFree) {
        return {
          ...lesson,
          isFreePreview: isFree,
          isPreview: isFree,
          isRequired: lesson.isRequired ?? true,
          position: lesson.position ?? lesson.displayOrder,
          videoProvider: lesson.videoProvider || 'youtube',
        };
      }
      return {
        ...lesson,
        isFreePreview: false,
        isPreview: false,
        isRequired: lesson.isRequired ?? true,
        position: lesson.position ?? lesson.displayOrder,
        videoProvider: lesson.videoProvider || 'youtube',
        videoId: undefined,
        videoUrl: undefined,
      };
    });
}

export async function getEnrollment(studentId: string, courseId: string): Promise<Enrollment | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetEnrollment(studentId, courseId);
  }
  const db = getDatabase();
  return db.enrollments.find((e) => e.studentId === studentId && e.courseId === courseId);
}

export async function getEnrollmentsByStudentId(studentId: string): Promise<Enrollment[]> {
  if (shouldUsePostgres()) {
    return await pgGetEnrollmentsByStudentId(studentId);
  }
  const db = getDatabase();
  return db.enrollments.filter((e) => e.studentId === studentId && e.status === 'active');
}

export async function getAllEnrollments(opts?: PaginationOptions): Promise<Enrollment[]> {
  if (shouldUsePostgres()) {
    return await pgGetAllEnrollments(opts);
  }
  const db = getDatabase();
  if (!opts) return db.enrollments.slice(0, 200);
  const page = Math.max(1, opts.page || 1);
  const size = Math.min(200, Math.max(1, opts.pageSize || 50));
  return db.enrollments.slice((page - 1) * size, page * size);
}

export async function createEnrollment(
  studentId: string,
  courseId: string,
  source: Enrollment['source'] = 'purchase',
  options?: {
    deliveryType?: CourseDeliveryType;
    batchId?: string;
    rejectDuplicateActive?: boolean;
  }
): Promise<Enrollment> {
  if (shouldUsePostgres() && options?.rejectDuplicateActive) {
    const course = await getCourseById(courseId);
    const deliveryType: CourseDeliveryType =
      options?.deliveryType || course?.deliveryType || 'LIVE_INSTRUCTOR_LED';
    let expiresAt: string | undefined = undefined;
    if (course && course.validityType === 'fixed_duration' && course.validityDuration) {
      const durationDays =
        course.validityDurationUnit === 'Years'
          ? course.validityDuration * 365
          : course.validityDurationUnit === 'Months'
          ? course.validityDuration * 30
          : course.validityDuration;
      expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
    }
    const { enrollment } = await pgCreateEnrollmentAtomic({
      studentId,
      courseId,
      deliveryType,
      batchId: options.batchId,
      source,
      expiresAt,
    });
    return enrollment;
  }

  const existing = await getEnrollment(studentId, courseId);
  if (existing) {
    if (existing.status === 'active' && options?.rejectDuplicateActive) {
      throw new Error('DUPLICATE_ENROLLMENT: Student already has an active enrollment for this course.');
    }
    if (existing.status !== 'active') {
      existing.status = 'active';
      existing.source = source;
      existing.enrolledAt = new Date().toISOString();
      if (options?.deliveryType) existing.deliveryType = options.deliveryType;
      if (options?.batchId) existing.batchId = options.batchId;
      if (shouldUsePostgres()) {
        await pgUpsertEnrollment(existing);
        if (existing.deliveryType === 'LIVE_INSTRUCTOR_LED' && existing.batchId) {
          await pgUpsertBatchEnrollment({
            id: `benr_${existing.batchId}_${studentId}`,
            batchId: existing.batchId,
            studentId,
            courseId,
            enrolledAt: existing.enrolledAt,
            status: 'active',
            attendanceRate: 100,
          });
        }
      } else {
        const db = getDatabase();
        saveDatabase(db);
      }
    }
    return existing;
  }

  const course = await getCourseById(courseId);
  const deliveryType: CourseDeliveryType =
    options?.deliveryType || course?.deliveryType || 'LIVE_INSTRUCTOR_LED';
  const enrollmentId = `enr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  let expiresAt: string | undefined = undefined;
  if (course && course.validityType === 'fixed_duration' && course.validityDuration) {
    const durationDays =
      course.validityDurationUnit === 'Years'
        ? course.validityDuration * 365
        : course.validityDurationUnit === 'Months'
        ? course.validityDuration * 30
        : course.validityDuration;
    const expDate = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
    expiresAt = expDate.toISOString();
  }

  let batchId: string | undefined = options?.batchId;
  if (deliveryType === 'LIVE_INSTRUCTOR_LED') {
    const batches = await getLiveBatches(courseId);
    const chosenBatch = batchId
      ? batches.find((b) => b.id === batchId)
      : batches.find((b) => b.isPublished && (b.status === 'upcoming' || b.status === 'ongoing'));
    if (chosenBatch) {
      batchId = chosenBatch.id;
      if (shouldUsePostgres()) {
        await pgUpsertBatchEnrollment({
          id: `benr_${chosenBatch.id}_${studentId}`,
          batchId: chosenBatch.id,
          studentId,
          courseId,
          enrolledAt: new Date().toISOString(),
          status: 'active',
          attendanceRate: 100,
        });
      }
    }
  } else {
    batchId = undefined;
  }

  const newEnrollment: Enrollment = {
    id: enrollmentId,
    studentId,
    courseId,
    deliveryType,
    batchId,
    source,
    status: 'active',
    enrolledAt: new Date().toISOString(),
    expiresAt,
    completionPercentage: 0,
    lastAccessedAt: new Date().toISOString(),
  };

  if (shouldUsePostgres()) {
    await pgUpsertEnrollment(newEnrollment);
    const lessons = await getLessonsByCourseId(courseId);
    await pgUpsertCourseProgress({
      id: `cp_${enrollmentId}`,
      enrollmentId,
      studentId,
      courseId,
      completedLessonsCount: 0,
      totalLessonsCount: lessons.length,
      progressPercentage: 0,
      lastLessonId: lessons[0]?.id,
      isCompleted: false,
      updatedAt: new Date().toISOString(),
    });
    return newEnrollment;
  }

  const db = getDatabase();
  db.enrollments.push(newEnrollment);
  const courseLessons = db.lessons.filter((l) => l.courseId === courseId);
  db.courseProgress.push({
    id: `cp_${enrollmentId}`,
    enrollmentId,
    studentId,
    courseId,
    completedLessonsCount: 0,
    totalLessonsCount: courseLessons.length,
    progressPercentage: 0,
    lastLessonId: courseLessons[0]?.id,
    isCompleted: false,
    updatedAt: new Date().toISOString(),
  });
  if (course) {
    course.studentsCount += 1;
  }
  saveDatabase(db);
  return newEnrollment;
}

export async function revokeEnrollment(studentId: string, courseId: string, adminUserId?: string): Promise<boolean> {
  if (shouldUsePostgres()) {
    const enrollment = await pgGetEnrollment(studentId, courseId);
    if (!enrollment) return false;
    enrollment.status = 'suspended';
    await pgUpsertEnrollment(enrollment);
    if (enrollment.batchId) {
      await pgUpsertBatchEnrollment({
        id: `benr_${enrollment.batchId}_${studentId}`,
        batchId: enrollment.batchId,
        studentId,
        courseId,
        enrolledAt: enrollment.enrolledAt,
        status: 'dropped',
        attendanceRate: 100,
      });
    }
    if (adminUserId) {
      await logAuditAction(adminUserId, 'REVOKE_ENROLLMENT', 'Enrollment', enrollment.id, {
        studentId,
        courseId,
        batchId: enrollment.batchId,
      });
    }
    return true;
  }
  const db = getDatabase();
  const enrollment = db.enrollments.find((e) => e.studentId === studentId && e.courseId === courseId);
  if (!enrollment) return false;
  enrollment.status = 'suspended';
  if (adminUserId) {
    logAuditAction(adminUserId, 'REVOKE_ENROLLMENT', 'Enrollment', enrollment.id, {
      studentId,
      courseId,
    });
  }
  saveDatabase(db);
  return true;
}

// -------------------------------------------------------------
// PROGRESS & COMPLETION TRACKING
// -------------------------------------------------------------

export async function getCourseProgress(studentId: string, courseId: string): Promise<CourseProgress | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetCourseProgress(studentId, courseId);
  }
  const db = getDatabase();
  return db.courseProgress.find((cp) => cp.studentId === studentId && cp.courseId === courseId);
}

export async function getLessonProgress(studentId: string, lessonId: string): Promise<LessonProgress | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetLessonProgress(studentId, lessonId);
  }
  const db = getDatabase();
  return db.lessonProgress.find((lp) => lp.studentId === studentId && lp.lessonId === lessonId);
}

export async function getLessonProgressByCourse(studentId: string, courseId: string): Promise<LessonProgress[]> {
  if (shouldUsePostgres()) {
    return await pgGetLessonProgressByCourse(studentId, courseId);
  }
  const db = getDatabase();
  return db.lessonProgress.filter((lp) => lp.studentId === studentId && lp.courseId === courseId);
}

export async function markLessonComplete(studentId: string, courseId: string, lessonId: string): Promise<CourseProgress> {
  const now = new Date().toISOString();

  if (shouldUsePostgres()) {
    return await pgMarkLessonCompleteTransactional(studentId, courseId, lessonId);
  }

  const db = getDatabase();
  let lp = db.lessonProgress.find((p) => p.studentId === studentId && p.lessonId === lessonId);
  if (!lp) {
    lp = {
      id: `lp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      enrollmentId: `enr_${studentId}_${courseId}`,
      studentId,
      courseId,
      lessonId,
      isCompleted: true,
      videoProgressSeconds: 0,
      completedAt: now,
      lastWatchedAt: now,
    };
    db.lessonProgress.push(lp);
  } else {
    lp.isCompleted = true;
    lp.completedAt = now;
    lp.lastWatchedAt = now;
  }

  const allCourseLessons = db.lessons.filter((l) => l.courseId === courseId);
  const requiredCourseLessons = allCourseLessons.filter((l) => l.isRequired !== false);
  const courseLessons = requiredCourseLessons.length > 0 ? requiredCourseLessons : allCourseLessons;
  const requiredLessonIds = new Set(courseLessons.map((l) => l.id));
  const completedLessons = db.lessonProgress.filter(
    (p) => p.studentId === studentId && p.courseId === courseId && p.isCompleted && requiredLessonIds.has(p.lessonId)
  );

  let cp = db.courseProgress.find((p) => p.studentId === studentId && p.courseId === courseId);
  const progressPct = Math.round((completedLessons.length / Math.max(courseLessons.length, 1)) * 100);
  const isAllCompleted = completedLessons.length >= courseLessons.length && courseLessons.length > 0;

  if (!cp) {
    cp = {
      id: `cp_${studentId}_${courseId}`,
      enrollmentId: `enr_${studentId}_${courseId}`,
      studentId,
      courseId,
      completedLessonsCount: completedLessons.length,
      totalLessonsCount: courseLessons.length,
      progressPercentage: progressPct,
      lastLessonId: lessonId,
      isCompleted: isAllCompleted,
      completedAt: isAllCompleted ? now : undefined,
      updatedAt: now,
    };
    db.courseProgress.push(cp);
  } else {
    cp.completedLessonsCount = completedLessons.length;
    cp.totalLessonsCount = courseLessons.length;
    cp.progressPercentage = progressPct;
    cp.lastLessonId = lessonId;
    cp.isCompleted = isAllCompleted;
    if (isAllCompleted && !cp.completedAt) {
      cp.completedAt = now;
    }
    cp.updatedAt = now;
  }

  saveDatabase(db);
  return cp;
}

export async function saveVideoProgress(
  studentId: string,
  courseId: string,
  lessonId: string,
  seconds: number
): Promise<void> {
  const now = new Date().toISOString();

  if (shouldUsePostgres()) {
    const existingLp = await pgGetLessonProgress(studentId, lessonId);
    let enrollmentId = existingLp?.enrollmentId;

    if (!enrollmentId) {
      const enrollment = await getEnrollment(studentId, courseId);
      const isExpired = enrollment?.expiresAt ? new Date(enrollment.expiresAt).getTime() <= Date.now() : false;
      if (enrollment && (enrollment.status === 'active' || enrollment.status === 'completed') && !isExpired) {
        enrollmentId = enrollment.id;
      } else {
        const user = await findUserById(studentId);
        if (user && (user.role === 'admin' || user.role === 'instructor')) {
          const newEnr = await createEnrollment(studentId, courseId, 'manual_admin');
          enrollmentId = newEnr.id;
        } else {
          return;
        }
      }
    }

    const lp: LessonProgress = {
      id: existingLp?.id || `lp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      enrollmentId,
      studentId,
      courseId,
      lessonId,
      isCompleted: existingLp?.isCompleted || false,
      videoProgressSeconds: Math.max(existingLp?.videoProgressSeconds || 0, seconds),
      lastWatchedAt: now,
      completedAt: existingLp?.completedAt,
    };
    await pgUpsertLessonProgress(lp);
    return;
  }

  const db = getDatabase();
  let lp = db.lessonProgress.find((p) => p.studentId === studentId && p.lessonId === lessonId);
  if (!lp) {
    lp = {
      id: `lp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      enrollmentId: `enr_${studentId}_${courseId}`,
      studentId,
      courseId,
      lessonId,
      isCompleted: false,
      videoProgressSeconds: seconds,
      lastWatchedAt: now,
    };
    db.lessonProgress.push(lp);
  } else {
    lp.videoProgressSeconds = Math.max(lp.videoProgressSeconds || 0, seconds);
    lp.lastWatchedAt = now;
  }

  const cp = db.courseProgress.find((p) => p.studentId === studentId && p.courseId === courseId);
  if (cp) {
    cp.lastLessonId = lessonId;
    cp.updatedAt = now;
  }

  saveDatabase(db);
}

// -------------------------------------------------------------
// ORDERS & PAYMENTS (E-COMMERCE)
// -------------------------------------------------------------

export async function createOrder(
  studentId: string,
  items: Array<{ courseId: string; price?: number; discountPrice?: number }>,
  couponCode?: string
): Promise<Order> {
  const user = await findUserById(studentId);
  if (!user) throw new Error('Student user not found.');

  if (!items || items.length === 0) {
    throw new Error('Cannot create an order with an empty cart.');
  }

  const orderId = `ord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const orderNumber = `YSM-ORD-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

  let subtotal = 0;
  let total = 0;

  const orderItems: OrderItem[] = [];
  let firstCourse: Course | undefined = undefined;

  for (const it of items) {
    const course = await getCourseById(it.courseId);
    if (!course) {
      throw new Error(`Course with ID "${it.courseId}" not found in catalog.`);
    }
    if (!firstCourse) firstCourse = course;

    const itemPrice = course.regularPrice ?? course.price;
    const itemDiscount = course.sellingPrice ?? course.discountPrice ?? itemPrice;
    subtotal += itemPrice;
    total += itemDiscount;

    orderItems.push({
      id: `oit_${Math.random().toString(36).substring(2, 9)}`,
      orderId,
      courseId: it.courseId,
      courseTitle: course.title,
      courseSlug: course.slug || '',
      price: itemPrice,
      discountPrice: itemDiscount,
    });
  }

  let discountFromCoupon = 0;
  let validatedCouponCode: string | undefined = undefined;

  if (couponCode && couponCode.trim()) {
    const code = couponCode.trim().toUpperCase();
    const coupon = await getCouponByCode(code);
    if (!coupon) {
      throw new Error(`Invalid coupon code "${code}".`);
    }
    if (!coupon.isActive) {
      throw new Error(`Coupon "${code}" is no longer active.`);
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
      throw new Error(`Coupon "${code}" has expired.`);
    }
    if (coupon.usageLimit && (coupon.timesUsed || 0) >= coupon.usageLimit) {
      throw new Error(`Coupon "${code}" usage limit has been reached.`);
    }
    if (coupon.minOrderValue && total < coupon.minOrderValue) {
      throw new Error(`Coupon "${code}" requires a minimum order total of ₹${coupon.minOrderValue.toLocaleString('en-IN')}.`);
    }
    if (coupon.discountType === 'percentage') {
      discountFromCoupon = Math.round((total * coupon.discountValue) / 100);
      if (coupon.maxDiscount && discountFromCoupon > coupon.maxDiscount) {
        discountFromCoupon = coupon.maxDiscount;
      }
    } else {
      discountFromCoupon = coupon.discountValue;
    }
    validatedCouponCode = code;
  }

  const finalPayable = Math.max(0, total - discountFromCoupon);

  const order: Order = {
    id: orderId,
    orderNumber,
    studentId: user.id,
    studentName: user.name,
    studentEmail: user.email,
    studentPhone: user.phone,
    items: orderItems,
    subtotalAmount: subtotal,
    discountAmount: subtotal - finalPayable,
    totalAmount: finalPayable,
    status: 'pending',
    paymentMethod: 'razorpay',
    couponCode: validatedCouponCode,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (shouldUsePostgres()) {
    await pgUpsertOrder(order, {
      courseId: orderItems[0]?.courseId || '',
      courseTitle: orderItems[0]?.courseTitle || '',
      courseSlug: orderItems[0]?.courseSlug || '',
      deliveryType: firstCourse?.deliveryType || 'LIVE_INSTRUCTOR_LED',
    });
    if (!isStrictPostgresRuntime() && cachedDb) cachedDb.orders.push(order);
    return order;
  }

  const db = getDatabase();
  db.orders.push(order);
  saveDatabase(db);
  return order;
}

export async function refundOrder(
  orderId: string,
  adminUserId?: string,
  reason?: string,
  refundAmountInr?: number
): Promise<Order> {
  if (shouldUsePostgres()) {
    return await pgRefundOrder(orderId, adminUserId, reason, refundAmountInr);
  }
  const db = getDatabase();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'refunded') return order;

  order.status = 'refunded';
  order.updatedAt = new Date().toISOString();

  const payment = db.payments.find((p) => p.orderId === order.id);
  if (payment) {
    payment.status = 'refunded';
    payment.updatedAt = new Date().toISOString();
  }

  for (const item of order.items) {
    await revokeEnrollment(order.studentId, item.courseId, adminUserId);
  }

  if (adminUserId) {
    logAuditAction(adminUserId, 'ORDER_REFUNDED', 'Order', order.id, {
      orderNumber: order.orderNumber,
      amount: order.totalAmount,
      reason: reason || 'Customer refund requested',
    });
  }

  saveDatabase(db);
  return order;
}

export async function recordPaymentAndFulfill(
  orderId: string,
  razorpayPaymentId: string,
  razorpayOrderId?: string,
  razorpaySignature?: string
): Promise<Order> {
  if (shouldUsePostgres()) {
    await pgRecordPayment(orderId, razorpayPaymentId, razorpayOrderId, razorpaySignature);
    const order = await pgGetOrderById(orderId);
    if (!order) throw new Error('Order not found after payment fulfillment.');
    return order;
  }

  const db = getDatabase();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error('Order not found.');

  if (order.status === 'completed') {
    return order;
  }

  const now = new Date().toISOString();

  const payment: Payment = {
    id: `pay_${razorpayPaymentId}`,
    orderId: order.id,
    studentId: order.studentId,
    amount: order.totalAmount,
    currency: 'INR',
    provider: 'razorpay',
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    status: 'captured',
    createdAt: now,
    updatedAt: now,
  };
  db.payments.push(payment);

  order.status = 'completed';
  order.paymentId = payment.id;
  order.updatedAt = now;

  for (const item of order.items) {
    await createEnrollment(order.studentId, item.courseId, 'purchase');
  }

  logAuditAction(order.studentId, 'ORDER_COMPLETED', 'Order', order.id, {
    orderNumber: order.orderNumber,
    amount: order.totalAmount,
    paymentId: payment.id,
  });

  saveDatabase(db);
  return order;
}

export async function getOrderById(orderId: string): Promise<Order | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetOrderById(orderId);
  }
  const db = getDatabase();
  return db.orders.find((o) => o.id === orderId);
}

export async function getOrdersByStudentId(studentId: string): Promise<Order[]> {
  if (shouldUsePostgres()) {
    return await pgGetOrdersByStudentId(studentId);
  }
  const db = getDatabase();
  return db.orders.filter((o) => o.studentId === studentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getOrdersPage(opts?: PaginationOptions): Promise<PaginatedResult<Order>> {
  if (shouldUsePostgres()) {
    return await pgGetOrdersPage(opts);
  }
  const db = getDatabase();
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts?.pageSize || 50)));
  const sorted = [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const offset = (page - 1) * pageSize;
  return {
    items: sorted.slice(offset, offset + pageSize),
    total: sorted.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(sorted.length / pageSize)),
  };
}

export async function getOrdersSummary(): Promise<OrdersSummary> {
  if (shouldUsePostgres()) {
    return await pgGetOrdersSummary();
  }
  const db = getDatabase();
  const completed = db.orders.filter((o) => o.status === 'completed');
  const couponOrders = db.orders.filter((o) => Boolean(o.couponCode));
  return {
    totalOrders: db.orders.length,
    completedOrders: completed.length,
    totalRevenue: completed.reduce((sum, o) => sum + o.totalAmount, 0),
    totalCouponDiscount: couponOrders.reduce((sum, o) => sum + (o.discountAmount || 0), 0),
    couponOrdersCount: couponOrders.length,
  };
}

export async function getEligibleOrdersForRefundPage(
  opts?: PaginationOptions
): Promise<PaginatedResult<EligibleOrderForRefund>> {
  if (shouldUsePostgres()) {
    return await pgGetEligibleOrdersForRefundPage(opts);
  }
  const db = getDatabase();
  const userMap = new Map(db.users.map((u) => [u.id, u.email]));
  const eligible = db.orders
    .filter((o) => o.status === 'completed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts?.pageSize || 50)));
  const offset = (page - 1) * pageSize;
  return {
    items: eligible.slice(offset, offset + pageSize).map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      studentEmail: userMap.get(o.studentId) || o.studentId,
      finalAmount: o.totalAmount,
    })),
    total: eligible.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(eligible.length / pageSize)),
  };
}

export async function getAllOrders(opts?: PaginationOptions): Promise<Order[]> {
  if (shouldUsePostgres()) {
    return await pgGetAllOrders(opts);
  }
  const db = getDatabase();
  const sorted = db.orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!opts) return sorted.slice(0, 200);
  const page = Math.max(1, opts.page || 1);
  const size = Math.min(200, Math.max(1, opts.pageSize || 50));
  return sorted.slice((page - 1) * size, page * size);
}

// -------------------------------------------------------------
// COUPON & DISCOUNT OPERATIONS
// -------------------------------------------------------------

export async function getAllCoupons(): Promise<Coupon[]> {
  if (shouldUsePostgres()) {
    return await pgGetAllCoupons();
  }
  const db = getDatabase();
  return db.coupons || [];
}

export async function getCouponByCode(code: string): Promise<Coupon | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetCouponByCode(code);
  }
  const db = getDatabase();
  return db.coupons?.find((c) => c.code.toUpperCase() === code.toUpperCase());
}

export async function toggleCouponActive(couponId: string): Promise<Coupon | undefined> {
  if (shouldUsePostgres()) {
    return await pgToggleCouponActive(couponId);
  }
  const db = getDatabase();
  const coupon = db.coupons?.find((c) => c.id === couponId);
  if (!coupon) return undefined;
  coupon.isActive = !coupon.isActive;
  saveDatabase(db);
  return coupon;
}

// -------------------------------------------------------------
// CERTIFICATES
// -------------------------------------------------------------

export async function getCertificate(studentId: string, courseId: string): Promise<Certificate | undefined> {
  const certs = await getCertificatesByStudentId(studentId);
  return certs.find((c) => c.courseId === courseId);
}

export async function getCertificatesByStudentId(studentId: string): Promise<Certificate[]> {
  if (shouldUsePostgres()) {
    return await pgGetCertificatesByStudentId(studentId);
  }
  const db = getDatabase();
  return db.certificates.filter((c) => c.studentId === studentId);
}

export async function issueCertificate(studentId: string, courseId: string): Promise<Certificate> {
  if (shouldUsePostgres()) {
    const existing = await getCertificate(studentId, courseId);
    if (existing) return existing;

    const enrollment = await getEnrollment(studentId, courseId);
    if (!enrollment || (enrollment.status !== 'active' && enrollment.status !== 'completed')) {
      throw new Error('FORBIDDEN: Active or completed enrollment is required for certificate issuance.');
    }

    throw new Error(
      'FEATURE_UNAVAILABLE: Standalone certificate issuance table (certificates) is not provisioned in PostgreSQL. Certificates are derived read-only from completed enrollments via getCertificatesByStudentId().'
    );
  }

  const existing = await getCertificate(studentId, courseId);
  if (existing) return existing;

  const user = await findUserById(studentId);
  const course = await getCourseById(courseId);
  if (!user || !course) throw new Error('Student or Course not found for certificate issuance.');

  const certYear = new Date().getFullYear();
  const certNumber = `YSM-CERT-${certYear}-${Math.floor(100000 + Math.random() * 900000)}`;
  const verificationCode = `V-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const cert: Certificate = {
    id: `cert_${Date.now()}`,
    certificateNumber: certNumber,
    studentId: user.id,
    studentName: user.name,
    courseId: course.id,
    courseTitle: course.title,
    issuedAt: new Date().toISOString(),
    verificationCode,
    accreditationBadge: 'ISO 9001:2015 Accredited',
  };

  const db = getDatabase();
  db.certificates.push(cert);
  saveDatabase(db);
  return cert;
}

// -------------------------------------------------------------
// ANNOUNCEMENTS, QUIZZES & ASSIGNMENTS
// -------------------------------------------------------------

export async function getAnnouncementsForLearningDashboard(limit = 3): Promise<{
  items: Announcement[];
  available: boolean;
  reason?: string;
}> {
  if (shouldUsePostgres()) {
    try {
      const pool = getPool();
      if (!pool) return { items: [], available: false, reason: 'PostgreSQL pool unavailable.' };
      const res = await pool.query<{
        id: string;
        title: string;
        message: string;
        course_id: string | null;
        instructor_id: string | null;
        author_name: string | null;
        published_at: Date;
      }>(
        `SELECT a.id, a.title, a.message, a.course_id, a.created_by AS instructor_id, u.name AS author_name,
                COALESCE(a.published_at, a.created_at) AS published_at
         FROM public.announcements a
         LEFT JOIN public.users u ON u.id = a.created_by
         WHERE a.status = 'published' AND a.target_audience = 'all_students'
         ORDER BY COALESCE(a.published_at, a.created_at) DESC
         LIMIT $1`,
        [limit]
      );
      return {
        items: res.rows.map((r: {
          id: string;
          title: string;
          message: string;
          course_id: string | null;
          instructor_id: string | null;
          author_name: string | null;
          published_at: Date;
        }) => ({
          id: r.id,
          courseId: r.course_id || '',
          title: r.title,
          content: r.message,
          instructorId: r.instructor_id || 'system',
          instructorName: r.author_name || 'YSM Faculty',
          createdAt: new Date(r.published_at).toISOString(),
        })),
        available: true,
      };
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        return {
          items: [],
          available: false,
          reason: 'Faculty announcements storage (announcements table) is not yet provisioned in PostgreSQL.',
        };
      }
      throw err;
    }
  }
  const db = getDatabase();
  return {
    items: db.announcements.slice(0, limit),
    available: true,
  };
}

export async function getCourseQuizzesStatus(courseId: string, studentId?: string): Promise<{
  items: Quiz[];
  available: boolean;
  reason?: string;
}> {
  if (studentId) {
    const authorized = await hasCourseAccess(studentId, courseId);
    if (!authorized) {
      const lessons = await getLessonsByCourseId(courseId);
      const hasPreview = lessons.some((l) => Boolean(l.isFreePreview || l.isPreview));
      if (!hasPreview) {
        throw new Error('FORBIDDEN: Active course enrollment required to view course quizzes.');
      }
    }
  }
  if (shouldUsePostgres()) {
    return {
      items: [],
      available: false,
      reason: 'Quiz assessment tables (quizzes, quiz_attempts) are not yet provisioned in PostgreSQL.',
    };
  }
  const db = getDatabase();
  return {
    items: db.quizzes.filter((q) => q.courseId === courseId),
    available: true,
  };
}

export async function getCourseAssignmentsStatus(courseId: string, studentId?: string): Promise<{
  items: Assignment[];
  available: boolean;
  reason?: string;
}> {
  if (studentId) {
    const authorized = await hasCourseAccess(studentId, courseId);
    if (!authorized) {
      const lessons = await getLessonsByCourseId(courseId);
      const hasPreview = lessons.some((l) => Boolean(l.isFreePreview || l.isPreview));
      if (!hasPreview) {
        throw new Error('FORBIDDEN: Active course enrollment required to view course assignments.');
      }
    }
  }
  if (shouldUsePostgres()) {
    return {
      items: [],
      available: false,
      reason: 'Assignment tables (assignments, assignment_submissions) are not yet provisioned in PostgreSQL.',
    };
  }
  const db = getDatabase();
  return {
    items: db.assignments.filter((a) => a.courseId === courseId),
    available: true,
  };
}

export function getQuizByLessonId(lessonId: string): Quiz | undefined {
  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Quiz retrieval requires PostgreSQL tables (quizzes) which are not provisioned in the current schema.'
    );
  }
  const db = getDatabase();
  return db.quizzes.find((q) => q.lessonId === lessonId);
}

export async function submitQuizAttempt(
  quizId: string,
  studentId: string,
  courseId: string,
  answers: Record<string, number[]>
): Promise<QuizAttempt> {
  const authorized = await hasCourseAccess(studentId, courseId);
  if (!authorized) {
    throw new Error('FORBIDDEN: Active course enrollment required to submit quiz attempts.');
  }

  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Quiz attempt submission requires PostgreSQL tables (quizzes, quiz_attempts) which are not provisioned in the current schema.'
    );
  }

  const db = getDatabase();
  const quiz = db.quizzes.find((q) => q.id === quizId);
  if (!quiz) throw new Error('Quiz not found.');

  let totalPoints = 0;
  let earnedPoints = 0;

  for (const question of quiz.questions) {
    totalPoints += question.points;
    const selected = answers[question.id] || [];
    const isCorrect =
      selected.length === question.correctAnswers.length &&
      selected.every((val) => question.correctAnswers.includes(val));

    if (isCorrect) {
      earnedPoints += question.points;
    }
  }

  const percentage = Math.round((earnedPoints / Math.max(totalPoints, 1)) * 100);
  const passed = percentage >= quiz.passPercentage;

  const attempt: QuizAttempt = {
    id: `att_${Date.now()}`,
    quizId,
    studentId,
    courseId,
    score: earnedPoints,
    totalPoints,
    percentage,
    passed,
    answers,
    submittedAt: new Date().toISOString(),
  };

  db.quizAttempts.push(attempt);
  saveDatabase(db);
  return attempt;
}

export function getAssignmentByLessonId(lessonId: string): Assignment | undefined {
  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Assignment retrieval requires PostgreSQL tables (assignments) which are not provisioned in the current schema.'
    );
  }
  const db = getDatabase();
  return db.assignments.find((a) => a.lessonId === lessonId);
}

export async function submitAssignment(
  assignmentId: string,
  lessonId: string,
  studentId: string,
  courseId: string,
  submissionText: string,
  fileUrl?: string,
  fileName?: string
): Promise<AssignmentSubmission> {
  const authorized = await hasCourseAccess(studentId, courseId);
  if (!authorized) {
    throw new Error('FORBIDDEN: Active course enrollment required to submit assignments.');
  }

  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Assignment submission requires PostgreSQL tables (assignments, assignment_submissions) which are not provisioned in the current schema.'
    );
  }

  const db = getDatabase();
  const sub: AssignmentSubmission = {
    id: `asub_${Date.now()}`,
    assignmentId,
    lessonId,
    studentId,
    courseId,
    submissionText,
    fileUrl,
    fileName,
    status: 'submitted',
    submittedAt: new Date().toISOString(),
  };

  db.assignmentSubmissions.push(sub);
  saveDatabase(db);
  return sub;
}

// -------------------------------------------------------------
// REVIEWS
// -------------------------------------------------------------

export function getReviewsByCourseId(courseId: string): Review[] {
  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Course reviews require PostgreSQL table (reviews) which is not provisioned in the current schema.'
    );
  }
  const db = getDatabase();
  return db.reviews.filter((r) => r.courseId === courseId && r.isApproved);
}

export async function createReview(
  courseId: string,
  studentId: string,
  rating: number,
  comment: string
): Promise<Review> {
  const authorized = await hasCourseAccess(studentId, courseId);
  if (!authorized) {
    throw new Error('FORBIDDEN: Active course enrollment required to submit course reviews.');
  }

  if (shouldUsePostgres()) {
    throw new Error(
      'FEATURE_UNAVAILABLE: Course review creation requires PostgreSQL table (reviews) which is not provisioned in the current schema.'
    );
  }

  const db = getDatabase();
  const user = db.users.find((u) => u.id === studentId);
  if (!user) throw new Error('Student not found.');

  const review: Review = {
    id: `rev_${Date.now()}`,
    courseId,
    studentId,
    studentName: user.name,
    rating: Math.max(1, Math.min(5, rating)),
    comment,
    isApproved: true,
    createdAt: new Date().toISOString(),
  };

  db.reviews.push(review);

  const courseReviews = db.reviews.filter((r) => r.courseId === courseId && r.isApproved);
  const avg = courseReviews.reduce((acc, r) => acc + r.rating, 0) / courseReviews.length;
  const course = db.courses.find((c) => c.id === courseId);
  if (course) {
    course.rating = parseFloat(avg.toFixed(1));
    course.reviewsCount = courseReviews.length;
  }

  saveDatabase(db);
  return review;
}

// -------------------------------------------------------------
// AUDIT & ADMIN DASHBOARD STATS
// -------------------------------------------------------------

export function logAuditAction(
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  details?: Record<string, unknown>
): void {
  if (shouldUsePostgres()) {
    pgLogAuditAction(userId, action, entityType, entityId, details).catch((err) => {
      console.warn('[Audit Log Async Notice]:', err);
    });
    return;
  }
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);

  db.auditLogs.unshift({
    id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    userEmail: user?.email || 'system@ysminfotech.com',
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date().toISOString(),
  });

  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }

  saveDatabase(db);
}

export async function getAdminDashboardStats() {
  if (shouldUsePostgres()) {
    return await pgGetAdminDashboardStats();
  }
  const db = getDatabase();

  const totalStudents = db.users.filter((u) => u.role === 'student').length;
  const totalInstructors = db.users.filter((u) => u.role === 'instructor').length;
  const totalPublishedCourses = db.courses.filter((c) => c.isPublished).length;
  const totalDraftCourses = db.courses.filter((c) => !c.isPublished).length;
  const totalEnrollments = db.enrollments.filter((e) => e.status === 'active').length;
  const completedOrders = db.orders.filter((o) => o.status === 'completed');
  const totalRevenue = completedOrders.reduce((acc, o) => acc + o.totalAmount, 0);
  const pendingOrders = db.orders.filter((o) => o.status === 'pending');

  return {
    totalStudents,
    totalInstructors,
    totalPublishedCourses,
    totalDraftCourses,
    totalEnrollments,
    totalOrders: db.orders.length,
    completedOrdersCount: completedOrders.length,
    pendingOrdersCount: pendingOrders.length,
    totalRevenue,
    recentOrders: db.orders.slice(0, 6),
    recentEnrollments: db.enrollments.slice(0, 6),
    recentAuditLogs: db.auditLogs.slice(0, 8),
  };
}

// -------------------------------------------------------------
// LIVE BATCHES & SCHEDULE MANAGEMENT
// -------------------------------------------------------------

export async function getLiveBatches(courseId?: string): Promise<LiveBatch[]> {
  if (shouldUsePostgres()) {
    return await pgGetLiveBatches(courseId);
  }
  const db = getDatabase();
  const batches = db.liveBatches || [];
  if (!courseId) return batches;
  return batches.filter((b) => b.courseId === courseId);
}

export async function getLiveBatchById(batchId: string): Promise<LiveBatch | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetLiveBatchById(batchId);
  }
  const db = getDatabase();
  return (db.liveBatches || []).find((b) => b.id === batchId);
}

export async function createLiveBatch(
  input: Omit<LiveBatch, 'id' | 'createdAt' | 'updatedAt' | 'enrolledCount'> & { id?: string }
): Promise<LiveBatch> {
  const course = await getCourseById(input.courseId);
  const now = new Date().toISOString();
  const batchId = input.id || `bat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  const newBatch: LiveBatch = {
    ...input,
    id: batchId,
    courseTitle: input.courseTitle || course?.title || 'Specialized Track',
    enrolledCount: 0,
    status: input.status || 'upcoming',
    isPublished: input.isPublished ?? true,
    timeZone: input.timeZone || 'Asia/Kolkata (IST)',
    meetingPlatform: input.meetingPlatform || 'google_meet',
    createdAt: now,
    updatedAt: now,
  };

  if (shouldUsePostgres()) {
    await pgUpsertLiveBatch(newBatch);
    if (!isStrictPostgresRuntime() && cachedDb) {
      if (!cachedDb.liveBatches) cachedDb.liveBatches = [];
      cachedDb.liveBatches.push(newBatch);
    }
    return newBatch;
  }

  const db = getDatabase();
  if (!db.liveBatches) db.liveBatches = [];
  db.liveBatches.push(newBatch);
  saveDatabase(db);
  return newBatch;
}

export async function updateLiveBatch(batchId: string, updates: Partial<LiveBatch>): Promise<LiveBatch | undefined> {
  if (shouldUsePostgres()) {
    const current = await pgGetLiveBatchById(batchId);
    if (!current) return undefined;
    const updated: LiveBatch = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    await pgUpsertLiveBatch(updated);
    if (!isStrictPostgresRuntime() && cachedDb?.liveBatches) {
      const idx = cachedDb.liveBatches.findIndex((b) => b.id === batchId);
      if (idx !== -1) cachedDb.liveBatches[idx] = updated;
    }
    return updated;
  }

  const db = getDatabase();
  if (!db.liveBatches) db.liveBatches = [];
  const idx = db.liveBatches.findIndex((b) => b.id === batchId);
  if (idx === -1) return undefined;

  const current = db.liveBatches[idx];
  const updated: LiveBatch = {
    ...current,
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  db.liveBatches[idx] = updated;
  saveDatabase(db);
  return updated;
}

export async function deleteLiveBatch(batchId: string, force = false): Promise<{ success: boolean; error?: string }> {
  if (shouldUsePostgres()) {
    const enrollments = await getBatchEnrollments(batchId);
    if (enrollments.length > 0 && !force) {
      return {
        success: false,
        error: `Cannot delete batch with ${enrollments.length} enrolled students. Transfer students or archive instead.`,
      };
    }
    await pgDeleteLiveBatch(batchId);
    if (!isStrictPostgresRuntime() && cachedDb?.liveBatches) {
      cachedDb.liveBatches = cachedDb.liveBatches.filter((b) => b.id !== batchId);
    }
    return { success: true };
  }

  const db = getDatabase();
  if (!db.liveBatches) db.liveBatches = [];
  const idx = db.liveBatches.findIndex((b) => b.id === batchId);
  if (idx === -1) return { success: false, error: 'Batch not found.' };

  const enrollmentsCount = (db.batchEnrollments || []).filter((be) => be.batchId === batchId).length;
  if (enrollmentsCount > 0 && !force) {
    return {
      success: false,
      error: `Cannot delete batch with ${enrollmentsCount} enrolled students. Transfer students or archive instead.`,
    };
  }

  db.liveBatches.splice(idx, 1);
  if (db.batchEnrollments) {
    db.batchEnrollments = db.batchEnrollments.filter((be) => be.batchId !== batchId);
  }
  if (db.attendanceRecords) {
    db.attendanceRecords = db.attendanceRecords.filter((ar) => ar.batchId !== batchId);
  }
  saveDatabase(db);
  return { success: true };
}

export async function getLiveSessions(
  batchId: string,
  options?: { studentId?: string; isAuthorized?: boolean }
): Promise<LiveSession[]> {
  if (shouldUsePostgres()) {
    return await pgGetLiveSessions(batchId, options);
  }
  const db = getDatabase();
  const sessions = (db.liveSessions || []).filter((s) => s.batchId === batchId);

  const isEnrolled =
    Boolean(options?.isAuthorized) ||
    Boolean(
      options?.studentId &&
        (db.batchEnrollments || []).some(
          (be) => be.batchId === batchId && be.studentId === options.studentId && be.status === 'active'
        )
    );

  if (isEnrolled) {
    return sessions.sort((a, b) => a.sessionNumber - b.sessionNumber);
  }

  return sessions
    .map((s) => ({
      ...s,
      meetingLink: undefined,
      meetingId: undefined,
      meetingPasscode: undefined,
    }))
    .sort((a, b) => a.sessionNumber - b.sessionNumber);
}

export async function getLiveSessionById(sessionId: string): Promise<LiveSession | undefined> {
  if (shouldUsePostgres()) {
    return await pgGetLiveSessionById(sessionId);
  }
  const db = getDatabase();
  return (db.liveSessions || []).find((s) => s.id === sessionId);
}

export async function createLiveSession(
  input: Omit<LiveSession, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<LiveSession> {
  const now = new Date().toISOString();
  const id = input.id || `ses_${input.batchId}_${Date.now()}`;
  const newSession: LiveSession = {
    ...input,
    id,
    createdAt: now,
    updatedAt: now,
  };

  if (shouldUsePostgres()) {
    await pgUpsertLiveSession(newSession);
    if (!isStrictPostgresRuntime() && cachedDb) {
      if (!cachedDb.liveSessions) cachedDb.liveSessions = [];
      cachedDb.liveSessions.push(newSession);
    }
    return newSession;
  }

  const db = getDatabase();
  if (!db.liveSessions) db.liveSessions = [];
  db.liveSessions.push(newSession);
  saveDatabase(db);
  return newSession;
}

export async function updateLiveSession(
  sessionId: string,
  updates: Partial<LiveSession>
): Promise<LiveSession | undefined> {
  if (shouldUsePostgres()) {
    const current = await pgGetLiveSessionById(sessionId);
    if (!current) return undefined;
    const updated: LiveSession = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    await pgUpsertLiveSession(updated);
    if (!isStrictPostgresRuntime() && cachedDb?.liveSessions) {
      const idx = cachedDb.liveSessions.findIndex((s) => s.id === sessionId);
      if (idx !== -1) cachedDb.liveSessions[idx] = updated;
    }
    return updated;
  }

  const db = getDatabase();
  if (!db.liveSessions) db.liveSessions = [];
  const idx = db.liveSessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) return undefined;

  const current = db.liveSessions[idx];
  const updated: LiveSession = {
    ...current,
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  db.liveSessions[idx] = updated;
  saveDatabase(db);
  return updated;
}

export async function deleteLiveSession(sessionId: string): Promise<boolean> {
  if (shouldUsePostgres()) {
    await pgDeleteLiveSession(sessionId);
    if (!isStrictPostgresRuntime() && cachedDb?.liveSessions) {
      cachedDb.liveSessions = cachedDb.liveSessions.filter((s) => s.id !== sessionId);
    }
    return true;
  }

  const db = getDatabase();
  if (!db.liveSessions) return false;
  const initialLength = db.liveSessions.length;
  db.liveSessions = db.liveSessions.filter((s) => s.id !== sessionId);
  if (db.liveSessions.length !== initialLength) {
    saveDatabase(db);
    return true;
  }
  return false;
}

export async function getBatchEnrollments(batchId?: string, studentId?: string): Promise<BatchEnrollment[]> {
  if (shouldUsePostgres()) {
    return await pgGetBatchEnrollments(batchId, studentId);
  }
  const db = getDatabase();
  let list = db.batchEnrollments || [];
  if (batchId) list = list.filter((be) => be.batchId === batchId);
  if (studentId) list = list.filter((be) => be.studentId === studentId);
  return list;
}

export async function enrollStudentInBatch(batchId: string, studentId: string, courseId: string): Promise<BatchEnrollment> {
  const existingList = await getBatchEnrollments(batchId, studentId);
  if (existingList.length > 0) return existingList[0];

  const newEnrollment: BatchEnrollment = {
    id: `benr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    batchId,
    studentId,
    courseId,
    enrolledAt: new Date().toISOString(),
    status: 'active',
    attendanceRate: 100,
  };

  if (shouldUsePostgres()) {
    await pgUpsertBatchEnrollment(newEnrollment);
    if (!isStrictPostgresRuntime() && cachedDb) {
      if (!cachedDb.batchEnrollments) cachedDb.batchEnrollments = [];
      cachedDb.batchEnrollments.push(newEnrollment);
    }
    return newEnrollment;
  }

  const db = getDatabase();
  if (!db.batchEnrollments) db.batchEnrollments = [];
  db.batchEnrollments.push(newEnrollment);

  const batch = (db.liveBatches || []).find((b) => b.id === batchId);
  if (batch) {
    batch.enrolledCount = (batch.enrolledCount || 0) + 1;
  }

  saveDatabase(db);
  return newEnrollment;
}

export async function getAttendanceRecords(batchId: string, studentId?: string): Promise<AttendanceRecord[]> {
  if (shouldUsePostgres()) {
    return await pgGetAttendanceRecords(batchId, studentId);
  }
  const db = getDatabase();
  let list = (db.attendanceRecords || []).filter((ar) => ar.batchId === batchId);
  if (studentId) list = list.filter((ar) => ar.studentId === studentId);
  return list;
}

export async function recordAttendance(
  batchId: string,
  records: Array<{
    studentId: string;
    sessionDate: string;
    sessionTopic: string;
    status: 'present' | 'absent' | 'excused';
    markedByInstructorId: string;
  }>
): Promise<{ success: boolean; count: number }> {
  const now = new Date().toISOString();

  if (shouldUsePostgres()) {
    for (const rec of records) {
      const arRecord: AttendanceRecord = {
        id: `att_${batchId}_${rec.studentId}_${rec.sessionDate.replace(/-/g, '')}`,
        batchId,
        studentId: rec.studentId,
        sessionDate: rec.sessionDate,
        sessionTopic: rec.sessionTopic,
        status: rec.status,
        markedByInstructorId: rec.markedByInstructorId,
        createdAt: now,
      };
      await pgUpsertAttendanceRecord(arRecord);
    }
    return { success: true, count: records.length };
  }

  const db = getDatabase();
  if (!db.attendanceRecords) db.attendanceRecords = [];

  let count = 0;
  for (const rec of records) {
    const existingIdx = db.attendanceRecords.findIndex(
      (ar) => ar.batchId === batchId && ar.studentId === rec.studentId && ar.sessionDate === rec.sessionDate
    );

    if (existingIdx !== -1) {
      db.attendanceRecords[existingIdx].status = rec.status;
      db.attendanceRecords[existingIdx].sessionTopic = rec.sessionTopic;
    } else {
      const newRec: AttendanceRecord = {
        id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        batchId,
        studentId: rec.studentId,
        sessionDate: rec.sessionDate,
        sessionTopic: rec.sessionTopic,
        status: rec.status,
        markedByInstructorId: rec.markedByInstructorId,
        createdAt: now,
      };
      db.attendanceRecords.push(newRec);
    }
    count++;
  }

  saveDatabase(db);
  return { success: true, count };
}

export async function getStudentLiveTraining(studentId: string) {
  if (shouldUsePostgres()) {
    return await pgGetStudentLiveTraining(studentId);
  }
  const db = getDatabase();
  const enrollments = db.enrollments.filter(
    (e) => e.studentId === studentId && e.status === 'active'
  );

  return enrollments
    .map((enr) => {
      const course = db.courses.find((c) => c.id === enr.courseId);
      const effectiveDelivery = enr.deliveryType || course?.deliveryType;
      if (!course || effectiveDelivery === 'RECORDED_SELF_PACED') return null;

      const batch =
        (db.liveBatches || []).find((b) => b.id === enr.batchId) ||
        (db.liveBatches || []).find((b) => b.courseId === course.id);

      const studentAttendance = (db.attendanceRecords || []).filter(
        (ar) => ar.batchId === batch?.id && ar.studentId === studentId
      );
      const totalSessions = studentAttendance.length;
      const presentSessions = studentAttendance.filter((ar) => ar.status === 'present').length;
      const attendanceRate = totalSessions > 0 ? Math.round((presentSessions / totalSessions) * 100) : 100;

      const sessions = batch
        ? (db.liveSessions || []).filter((s) => s.batchId === batch.id)
        : [];

      return {
        enrollment: enr,
        course,
        batch,
        sessions,
        attendanceRate,
        totalSessions,
        presentSessions,
      };
    })
    .filter(Boolean);
}

export async function getStudentELearning(studentId: string) {
  if (shouldUsePostgres()) {
    return await pgGetStudentELearning(studentId);
  }
  const db = getDatabase();
  const enrollments = db.enrollments.filter(
    (e) => e.studentId === studentId && e.status === 'active'
  );

  return enrollments
    .map((enr) => {
      const course = db.courses.find((c) => c.id === enr.courseId);
      const effectiveDelivery = enr.deliveryType || course?.deliveryType;
      if (!course || effectiveDelivery === 'LIVE_INSTRUCTOR_LED') return null;

      const progress = db.courseProgress.find(
        (cp) => cp.studentId === studentId && cp.courseId === enr.courseId
      );
      const totalLessons = db.lessons.filter((l) => l.courseId === enr.courseId).length;
      const completedLessons = db.lessonProgress.filter(
        (lp) => lp.studentId === studentId && lp.courseId === enr.courseId && lp.isCompleted
      ).length;

      return {
        enrollment: enr,
        course,
        progress,
        totalLessons,
        completedLessons,
        completionPercentage: Math.round((completedLessons / Math.max(totalLessons, 1)) * 100),
      };
    })
    .filter(Boolean);
}

/**
 * Store a hashed single-use password reset token (PostgreSQL in production,
 * local JSON replica only when PostgreSQL is not configured in local dev).
 */
export async function createPasswordResetToken(token: PasswordResetToken): Promise<void> {
  if (shouldUsePostgres()) {
    await pgCreatePasswordResetToken(token);
    return;
  }
  const db = getDatabase();
  const now = new Date().toISOString();
  const list = db.passwordResetTokens || [];
  for (const t of list) {
    if (t.userId === token.userId && !t.usedAt) {
      t.usedAt = now;
    }
  }
  list.push(token);
  db.passwordResetTokens = list;
  saveDatabase(db);
}

/**
 * Retrieve an unused, unexpired password reset token by its SHA-256 hash.
 */
export async function findValidPasswordResetToken(
  tokenHash: string
): Promise<PasswordResetToken | undefined> {
  if (shouldUsePostgres()) {
    return await pgFindValidPasswordResetToken(tokenHash);
  }
  const db = getDatabase();
  const nowMs = Date.now();
  return (db.passwordResetTokens || []).find(
    (t) =>
      t.tokenHash === tokenHash &&
      !t.usedAt &&
      new Date(t.expiresAt).getTime() > nowMs
  );
}

/**
 * Atomically mark a reset token as used and update the user's scrypt password hash & salt.
 */
export async function resetUserPasswordWithToken(
  tokenHash: string,
  passwordHash: string,
  salt: string
): Promise<{ success: boolean; userId?: string }> {
  if (shouldUsePostgres()) {
    return await pgResetUserPasswordWithToken(tokenHash, passwordHash, salt);
  }
  const db = getDatabase();
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const tokens = db.passwordResetTokens || [];
  const token = tokens.find(
    (t) =>
      t.tokenHash === tokenHash &&
      !t.usedAt &&
      new Date(t.expiresAt).getTime() > nowMs
  );
  if (!token) {
    return { success: false };
  }

  const user = db.users.find((u) => u.id === token.userId && u.isActive);
  if (!user) {
    return { success: false };
  }

  token.usedAt = now;
  for (const t of tokens) {
    if (t.userId === user.id && !t.usedAt) {
      t.usedAt = now;
    }
  }
  user.passwordHash = passwordHash;
  user.salt = salt;
  user.sessionVersion = (user.sessionVersion ?? 1) + 1;
  user.updatedAt = now;
  saveDatabase(db);
  return { success: true, userId: user.id };
}

export async function consumeDistributedRateLimit(
  bucketKey: string,
  windowMs: number,
  maxRequests: number
): Promise<{ allowed: boolean; count: number }> {
  return await pgConsumeRateLimitBucket(bucketKey, windowMs, maxRequests);
}

/**
 * Atomically verify a 6-digit OTP, enforce max attempts lockout, consume the
 * OTP, update password hash/salt, and increment session_version.
 */
export async function verifyAndResetPasswordWithOtp(
  email: string,
  otpCode: string,
  passwordHash: string,
  salt: string
): Promise<{ success: boolean; userId?: string; locked?: boolean }> {
  if (shouldUsePostgres()) {
    return await pgVerifyAndResetPasswordWithOtp(email, otpCode, passwordHash, salt);
  }
  const db = getDatabase();
  const normalized = email.trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === normalized && u.isActive);
  if (!user) return { success: false };

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tokens = (db.passwordResetTokens || [])
    .filter((t) => t.userId === user.id && !t.usedAt && new Date(t.expiresAt).getTime() > nowMs)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const token = tokens[0];
  if (!token) return { success: false };

  const failed = token.failedAttempts ?? 0;
  const max = token.maxAttempts ?? 5;
  if (failed >= max) {
    token.usedAt = nowIso;
    saveDatabase(db);
    return { success: false, locked: true };
  }

  const expectedHash = crypto.createHash('sha256').update(`${token.id}:${otpCode}`).digest('hex');
  const storedBuf = Buffer.from(token.tokenHash, 'utf8');
  const expectedBuf = Buffer.from(expectedHash, 'utf8');
  const isMatch = storedBuf.length === expectedBuf.length && crypto.timingSafeEqual(storedBuf, expectedBuf);

  if (!isMatch) {
    token.failedAttempts = failed + 1;
    const locked = token.failedAttempts >= max;
    if (locked) token.usedAt = nowIso;
    saveDatabase(db);
    return { success: false, locked };
  }

  token.usedAt = nowIso;
  for (const t of db.passwordResetTokens || []) {
    if (t.userId === user.id && !t.usedAt) t.usedAt = nowIso;
  }
  user.passwordHash = passwordHash;
  user.salt = salt;
  user.sessionVersion = (user.sessionVersion ?? 1) + 1;
  user.updatedAt = nowIso;
  saveDatabase(db);
  return { success: true, userId: user.id };
}
