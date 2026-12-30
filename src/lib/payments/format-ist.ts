/**
 * Shared Asia/Kolkata (IST) timestamp formatting utilities for:
 * - Admin Orders table & Order Details drawer
 * - Payment timeline
 * - PDF receipts
 * - CSV exports
 *
 * Always uses actual recorded timestamps; returns "Not recorded" when absent.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';
export const NOT_RECORDED_LABEL = 'Not recorded';

function toValidDate(input: Date | string | number | null | undefined): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/** e.g. "29 Dec 2026" */
export function formatIstDate(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return NOT_RECORDED_LABEL;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** e.g. "11:27 PM IST" */
export function formatIstTime(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return NOT_RECORDED_LABEL;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .toUpperCase();
  return `${formatted} IST`;
}

/** e.g. "29 Dec 2026, 11:27 PM IST" */
export function formatIstDateTime(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return NOT_RECORDED_LABEL;
  return `${formatIstDate(d)}, ${formatIstTime(d)}`;
}

/** Returns separate date and time parts for stacked table cells. */
export function formatIstParts(input: Date | string | number | null | undefined): {
  recorded: boolean;
  date: string;
  time: string;
} {
  const d = toValidDate(input);
  if (!d) {
    return { recorded: false, date: NOT_RECORDED_LABEL, time: '' };
  }
  return {
    recorded: true,
    date: formatIstDate(d),
    time: formatIstTime(d),
  };
}
