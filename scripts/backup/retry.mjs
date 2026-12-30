/**
 * Determines whether an error is transient and eligible for retry.
 * Deterministic 4xx (400, 401, 403, 404, 422) errors are NOT retried.
 * HTTP 429, 5xx, timeouts, and network errors ARE retried.
 */
export function isTransientError(err) {
  if (!err) return true;
  if (typeof err.status === 'number') {
    if (err.status === 429) return true;
    if (err.status >= 500 && err.status < 600) return true;
    if (err.status >= 400 && err.status < 500) return false;
  }
  return true;
}

export function parseRetryAfterMs(headerVal, maxDelayMs = 10_000) {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxDelayMs, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.min(maxDelayMs, Math.max(0, dateMs - Date.now()));
  }
  return null;
}

/**
 * Executes an async operation with bounded retries, exponential backoff, Retry-After support,
 * and per-attempt timeout.
 */
export async function withRetry(
  fn,
  {
    maxAttempts = 3,
    baseDelayMs = 100,
    timeoutMs = 30_000,
    label = 'operation',
    shouldRetry = isTransientError,
  } = {}
) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer =
      timeoutMs > 0
        ? setTimeout(() => controller.abort(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
        : null;
    try {
      const result = await fn({ attempt, signal: controller.signal });
      if (timer) clearTimeout(timer);
      return result;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (attempt >= maxAttempts || !shouldRetry(err, attempt)) {
        throw err;
      }
      const backoffMs = baseDelayMs * Math.pow(2, attempt - 1);
      const delayMs =
        typeof err?.retryAfterMs === 'number' && err.retryAfterMs > 0
          ? Math.max(backoffMs, err.retryAfterMs)
          : backoffMs;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}
