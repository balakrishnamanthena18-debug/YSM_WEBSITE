/**
 * Strict same-origin post-login redirect validator.
 * Allows only explicitly approved internal route prefixes and preserves query/hash parameters.
 */
const APPROVED_REDIRECT_PREFIXES = [
  '/learning',
  '/admin',
  '/instructor',
  '/checkout',
  '/courses',
  '/verify',
] as const;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export function sanitizeRedirectPath(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject control characters, backslashes, protocol-relative URLs, and non-root paths
  if (
    CONTROL_CHAR_REGEX.test(trimmed) ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\')
  ) {
    return null;
  }

  // Extract pathname before query/fragment to prevent prefix confusion and scheme/traversal tricks
  const cutIdx = trimmed.search(/[?#]/);
  const pathname = cutIdx === -1 ? trimmed : trimmed.slice(0, cutIdx);

  // Reject URL schemes embedded in path and percent-encoded path traversal
  if (pathname.includes(':')) return null;

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (
    CONTROL_CHAR_REGEX.test(decodedPath) ||
    decodedPath.includes('\\') ||
    decodedPath.split('/').some((segment) => segment === '..')
  ) {
    return null;
  }

  // Verify exact approved route prefix match (segment boundary check)
  const isApproved = APPROVED_REDIRECT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (!isApproved) {
    return null;
  }

  return trimmed;
}
