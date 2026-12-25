/**
 * Pure, deterministic engagement classification and explainable risk engine.
 * Rules:
 * - Never treats registration date or enrollment date as learning activity.
 * - Missing recorded activity is classified as 'unavailable', never confirmed inactivity.
 * - Every risk indicator includes a human-readable explanation backed by real timestamps/counts.
 */

export type EngagementSegment = 'active' | 'at_risk' | 'inactive' | 'dormant' | 'unavailable';

export interface EngagementThresholds {
  activeDays: number;
  atRiskDays: number;
  inactiveDays: number;
  expiryWarningDays: number;
  lowProgressThreshold: number;
  closeToCompletionThreshold: number;
}

export const DEFAULT_ENGAGEMENT_THRESHOLDS: EngagementThresholds = {
  activeDays: 7,
  atRiskDays: 14,
  inactiveDays: 30,
  expiryWarningDays: 14,
  lowProgressThreshold: 20,
  closeToCompletionThreshold: 75,
};

export function sanitizeThresholds(
  input?: Partial<EngagementThresholds>
): EngagementThresholds {
  const activeDays = Math.min(30, Math.max(1, Number(input?.activeDays || 7)));
  const atRiskDays = Math.min(60, Math.max(activeDays + 1, Number(input?.atRiskDays || 14)));
  const inactiveDays = Math.min(180, Math.max(atRiskDays + 1, Number(input?.inactiveDays || 30)));
  return {
    activeDays,
    atRiskDays,
    inactiveDays,
    expiryWarningDays: Math.min(60, Math.max(1, Number(input?.expiryWarningDays || 14))),
    lowProgressThreshold: Math.min(90, Math.max(5, Number(input?.lowProgressThreshold || 20))),
    closeToCompletionThreshold: Math.min(
      99,
      Math.max(50, Number(input?.closeToCompletionThreshold || 75))
    ),
  };
}

export interface RiskIndicator {
  code:
    | 'INACTIVE_14D'
    | 'LOW_PROGRESS'
    | 'ENROLLED_NEVER_STARTED'
    | 'EXPIRY_APPROACHING'
    | 'MULTIPLE_INCOMPLETE'
    | 'STARTED_AND_STOPPED';
  label: string;
  explanation: string;
  severity: 'high' | 'medium';
}

export interface EngagementMetricsInput {
  lastActivityAt: Date | null;
  earliestEnrolledAt: Date | null;
  activeEnrollments: number;
  completedCourses: number;
  avgProgress: number;
  zeroProgressActiveCount: number;
  incompleteActiveCount: number;
  soonestExpiryAt: Date | null;
  nowMs?: number;
  thresholds?: EngagementThresholds;
}

export interface EngagementEvaluation {
  segment: EngagementSegment;
  daysSinceActivity: number | null;
  daysUntilExpiry: number | null;
  completionBucket: 'not_started' | 'in_progress' | 'close_to_completion' | 'completed';
  risks: RiskIndicator[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function classifyInactivity(
  lastActivityAt: Date | null,
  nowMs: number,
  thresholds: EngagementThresholds
): { segment: EngagementSegment; daysSinceActivity: number | null } {
  if (!lastActivityAt || Number.isNaN(lastActivityAt.getTime())) {
    return { segment: 'unavailable', daysSinceActivity: null };
  }

  const diffMs = Math.max(0, nowMs - lastActivityAt.getTime());
  const daysSinceActivity = Math.floor(diffMs / DAY_MS);

  if (daysSinceActivity <= thresholds.activeDays) {
    return { segment: 'active', daysSinceActivity };
  }
  if (daysSinceActivity <= thresholds.atRiskDays) {
    return { segment: 'at_risk', daysSinceActivity };
  }
  if (daysSinceActivity <= thresholds.inactiveDays) {
    return { segment: 'inactive', daysSinceActivity };
  }
  return { segment: 'dormant', daysSinceActivity };
}

export function evaluateStudentEngagement(input: EngagementMetricsInput): EngagementEvaluation {
  const nowMs = input.nowMs ?? Date.now();
  const thresholds = input.thresholds ?? DEFAULT_ENGAGEMENT_THRESHOLDS;
  const { segment, daysSinceActivity } = classifyInactivity(
    input.lastActivityAt,
    nowMs,
    thresholds
  );

  let daysUntilExpiry: number | null = null;
  if (input.soonestExpiryAt && !Number.isNaN(input.soonestExpiryAt.getTime())) {
    daysUntilExpiry = Math.ceil((input.soonestExpiryAt.getTime() - nowMs) / DAY_MS);
  }

  let completionBucket: EngagementEvaluation['completionBucket'] = 'not_started';
  if (input.completedCourses > 0 && input.incompleteActiveCount === 0) {
    completionBucket = 'completed';
  } else if (input.avgProgress >= thresholds.closeToCompletionThreshold) {
    completionBucket = 'close_to_completion';
  } else if (input.avgProgress > 0) {
    completionBucket = 'in_progress';
  }

  const risks: RiskIndicator[] = [];

  if (daysSinceActivity !== null && daysSinceActivity >= thresholds.atRiskDays) {
    risks.push({
      code: 'INACTIVE_14D',
      label: `Inactive ${daysSinceActivity}d`,
      explanation: `No recorded learning activity for ${daysSinceActivity} days (threshold: ${thresholds.atRiskDays} days).`,
      severity: daysSinceActivity > thresholds.inactiveDays ? 'high' : 'medium',
    });
  }

  if (input.zeroProgressActiveCount > 0) {
    risks.push({
      code: 'ENROLLED_NEVER_STARTED',
      label: 'Never started',
      explanation: `Enrolled in ${input.zeroProgressActiveCount} active course(s) with 0% recorded progress.`,
      severity: 'medium',
    });
  }

  if (input.earliestEnrolledAt && input.avgProgress > 0 && input.avgProgress < thresholds.lowProgressThreshold) {
    const daysEnrolled = Math.floor((nowMs - input.earliestEnrolledAt.getTime()) / DAY_MS);
    if (daysEnrolled >= 7) {
      risks.push({
        code: 'LOW_PROGRESS',
        label: 'Low progress',
        explanation: `Only ${input.avgProgress}% average progress after ${daysEnrolled} days since enrollment.`,
        severity: 'medium',
      });
    }
  }

  if (
    daysUntilExpiry !== null &&
    daysUntilExpiry >= 0 &&
    daysUntilExpiry <= thresholds.expiryWarningDays &&
    input.incompleteActiveCount > 0
  ) {
    risks.push({
      code: 'EXPIRY_APPROACHING',
      label: `Expires in ${daysUntilExpiry}d`,
      explanation: `Course access expires in ${daysUntilExpiry} day(s) with ${input.incompleteActiveCount} incomplete enrollment(s).`,
      severity: 'high',
    });
  }

  if (input.incompleteActiveCount >= 2 && input.avgProgress < 50) {
    risks.push({
      code: 'MULTIPLE_INCOMPLETE',
      label: `${input.incompleteActiveCount} incomplete`,
      explanation: `${input.incompleteActiveCount} incomplete active enrollments with ${input.avgProgress}% average progress.`,
      severity: 'medium',
    });
  }

  if (
    input.avgProgress > 0 &&
    input.avgProgress < 100 &&
    daysSinceActivity !== null &&
    daysSinceActivity > thresholds.activeDays &&
    daysSinceActivity < thresholds.atRiskDays
  ) {
    risks.push({
      code: 'STARTED_AND_STOPPED',
      label: 'Paused learning',
      explanation: `Started course (${input.avgProgress}% progress) but no activity recorded in the last ${daysSinceActivity} days.`,
      severity: 'medium',
    });
  }

  return {
    segment,
    daysSinceActivity,
    daysUntilExpiry,
    completionBucket,
    risks,
  };
}
