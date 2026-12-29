export type EnrollmentEmailStatus = 'queued' | 'already_queued' | 'enqueue_failed' | 'sent';

/**
 * Format user-facing admin feedback separating enrollment state from email outbox state.
 * Never claims an email was sent/dispatched when it was only queued or failed to enqueue.
 */
export function formatEnrollmentOutcomeMessage(params: {
  emailStatus?: EnrollmentEmailStatus;
}): string {
  switch (params.emailStatus) {
    case 'sent':
      return 'Course access granted successfully. Email notification sent.';
    case 'queued':
      return 'Course access granted successfully. Email notification queued.';
    case 'already_queued':
      return 'Course access granted successfully. An email notification is already queued.';
    case 'enqueue_failed':
    default:
      return 'Course access granted successfully, but the email could not be queued. Please retry from Student Management.';
  }
}

export function formatResendActivationMessage(params: {
  emailStatus?: EnrollmentEmailStatus;
}): string {
  switch (params.emailStatus) {
    case 'sent':
      return 'Confirmation email sent.';
    case 'already_queued':
      return 'A confirmation email is already queued for delivery.';
    case 'queued':
      return 'Confirmation email queued for delivery.';
    case 'enqueue_failed':
    default:
      return 'Unable to queue confirmation email. Please retry.';
  }
}
