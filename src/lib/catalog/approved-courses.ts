import type { Course, CourseSkillLevel } from '@/lib/db/schema';

export interface ApprovedCourseSpec {
  order: number;
  id: string;
  slug: string;
  title: string;
  aliases?: readonly string[];
}

/**
 * Authoritative 13-course master catalog for YSM Infotech.
 * Order and titles are strictly enforced across all public, student,
 * and manual-enrollment catalog surfaces.
 */
export const APPROVED_COURSES: readonly ApprovedCourseSpec[] = [
  {
    order: 1,
    id: 'crs_advanced_excel_with_ai',
    slug: 'advanced-excel-with-ai',
    title: 'Advanced Excel with AI',
  },
  {
    order: 2,
    id: 'crs_sql',
    slug: 'sql',
    title: 'SQL',
  },
  {
    order: 3,
    id: 'crs_power_bi_with_ai',
    slug: 'power-bi-with-ai',
    title: 'Power BI with AI',
  },
  {
    order: 4,
    id: 'crs_tableau',
    slug: 'tableau',
    title: 'Tableau',
  },
  {
    order: 5,
    id: 'crs_data_analytics_gen_ai',
    slug: 'data-analytics-gen-ai',
    title: 'Data Analytics with Gen AI',
  },
  {
    order: 6,
    id: 'crs_python_for_ai',
    slug: 'python-for-ai',
    title: 'Python for AI',
  },
  {
    order: 7,
    id: 'crs_ai_ml',
    slug: 'ai-ml',
    title: 'AI & Machine Learning',
  },
  {
    order: 8,
    id: 'crs_data_science_with_gen_ai',
    slug: 'data-science-with-gen-ai',
    title: 'Data Science with Gen AI',
  },
  {
    order: 9,
    id: 'crs_ai_engineer',
    slug: 'ai-engineer',
    title: 'AI Engineer',
    aliases: ['data-engineer-ai'],
  },
  {
    order: 10,
    id: 'crs_gen_ai_agentic_ai',
    slug: 'gen-ai-agentic-ai',
    title: 'Gen AI with Agentic AI',
  },
  {
    order: 11,
    id: 'crs_azure_devops',
    slug: 'azure-devops',
    title: 'Azure DevOps',
  },
  {
    order: 12,
    id: 'crs_microsoft_fabric_data_engineer',
    slug: 'microsoft-fabric-data-engineer',
    title: 'Microsoft Fabric Data Engineer',
  },
  {
    order: 13,
    id: 'crs_databricks',
    slug: 'databricks',
    title: 'Databricks',
  },
] as const;

const BY_ID = new Map<string, ApprovedCourseSpec>(
  APPROVED_COURSES.map((spec) => [spec.id.toLowerCase(), spec])
);

const BY_SLUG = new Map<string, ApprovedCourseSpec>();
for (const spec of APPROVED_COURSES) {
  BY_SLUG.set(spec.slug.toLowerCase(), spec);
  if (spec.aliases) {
    for (const alias of spec.aliases) {
      BY_SLUG.set(alias.toLowerCase(), spec);
    }
  }
}

export function getApprovedCourseSpec(course: {
  id?: string | null;
  slug?: string | null;
}): ApprovedCourseSpec | undefined {
  if (course.id) {
    const byId = BY_ID.get(course.id.toLowerCase().trim());
    if (byId) return byId;
  }
  if (course.slug) {
    const bySlug = BY_SLUG.get(course.slug.toLowerCase().trim());
    if (bySlug) return bySlug;
  }
  return undefined;
}

export function isApprovedCourse(course: {
  id?: string | null;
  slug?: string | null;
}): boolean {
  return Boolean(getApprovedCourseSpec(course));
}

/**
 * Filters a list of courses to only the 13 approved courses,
 * normalizes their title and displayOrder to match the master catalog,
 * deduplicates by canonical approved order, and sorts 1..13.
 */
export function filterAndOrderApprovedCourses<
  T extends { id?: string; slug?: string; title: string; displayOrder?: number }
>(courses: T[]): T[] {
  const seenOrders = new Set<number>();
  const matched: Array<{ order: number; item: T }> = [];

  for (const course of courses) {
    const spec = getApprovedCourseSpec(course);
    if (!spec) continue;
    if (seenOrders.has(spec.order)) continue;
    seenOrders.add(spec.order);

    matched.push({
      order: spec.order,
      item: {
        ...course,
        title: spec.title,
        ...(typeof course.displayOrder === 'number' ? { displayOrder: spec.order } : {}),
      },
    });
  }

  matched.sort((a, b) => a.order - b.order);
  return matched.map((m) => m.item);
}

/**
 * Builds a fallback Course object for an approved course that is not yet
 * seeded in the database, so public catalog pages still show all 13 courses.
 */
export function buildApprovedCatalogFallbackCourse(
  spec: ApprovedCourseSpec,
  details?: {
    subtitle?: string;
    description?: string;
    duration?: string;
    skillLevel?: string;
    toolsCovered?: string[];
    learningOutcomes?: string[];
    overviewParagraphs?: string[];
  }
): Course {
  const now = new Date().toISOString();
  const isCloudOrData =
    spec.slug === 'microsoft-fabric-data-engineer' || spec.slug === 'databricks';
  const categoryId = isCloudOrData ? 'cat_cloud_devops' : 'cat_data_analytics';
  const categorySlug =
    spec.slug === 'databricks' ? 'data-analytics' : 'cloud-devops';
  const categoryName =
    spec.slug === 'databricks' ? 'Data Analytics' : 'Cloud & DevOps';

  const normalizedLevel: CourseSkillLevel =
    details?.skillLevel === 'Beginner' ||
    details?.skillLevel === 'Intermediate' ||
    details?.skillLevel === 'Advanced' ||
    details?.skillLevel === 'All Levels'
      ? details.skillLevel
      : 'Intermediate';

  return {
    id: spec.id,
    slug: spec.slug,
    title: spec.title,
    subtitle: details?.subtitle || `${spec.title} Professional Program`,
    description:
      details?.description ||
      `${spec.title} industry-aligned training program at YSM Infotech.`,
    overviewParagraphs: details?.overviewParagraphs || [],
    categoryId,
    categorySlug,
    categoryName,
    deliveryType: 'LIVE_INSTRUCTOR_LED',
    duration: details?.duration || '8 Weeks',
    durationValue: 8,
    durationUnit: 'Weeks',
    skillLevel: normalizedLevel,
    trainingMode: 'Live Online & LMS',
    price: 14999,
    regularPrice: 14999,
    discountPrice: 9999,
    sellingPrice: 9999,
    discountPercentage: 33,
    discountEnabled: true,
    validityType: 'lifetime',
    validityDuration: 365,
    validityDurationUnit: 'Days',
    thumbnailUrl: '/images/hero/ysm-hero-bg.jpg',
    bannerUrl: '/images/hero/ysm-hero-bg.jpg',
    rating: 4.9,
    reviewsCount: 45,
    studentsCount: 120,
    isPublished: true,
    status: 'published',
    isFeatured: false,
    instructorId: 'usr_admin_ysm',
    instructorName: 'YSM Senior Faculty',
    instructorTitle: 'Principal Architect & Mentor',
    featureBadges: [
      'Expert-led Training',
      'Hands-on Practical Labs',
      'Career Transformation & Guidance',
      '24/7 Support',
    ],
    language: 'English',
    toolsCovered: details?.toolsCovered || [spec.title],
    learningOutcomes: details?.learningOutcomes || [],
    prerequisites: ['Basic computer proficiency'],
    certificateEligible: true,
    displayOrder: spec.order,
    createdAt: now,
    updatedAt: now,
  };
}
