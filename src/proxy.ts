import { NextRequest, NextResponse } from 'next/server';

/**
 * Generates a cryptographically secure per-request nonce (base64-encoded UUIDv4)
 * and emits `Content-Security-Policy-Report-Only` for dynamic authenticated and
 * auth-entry routes only.
 *
 * The enforced `Content-Security-Policy` in `next.config.ts` remains unchanged
 * until Report-Only telemetry confirms zero violations across YouTube, Razorpay,
 * MFA, dashboards, and certificate print flows.
 *
 * Public ISR/SSG routes (`/`, `/courses`, `/courses/[slug]`, `/about`, `/e-learning`,
 * `/contact`) are intentionally excluded from this matcher to preserve static caching.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';

  const scriptSrc = isDev
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' https://www.youtube.com https://s.ytimg.com https://checkout.razorpay.com`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://www.youtube.com https://s.ytimg.com https://checkout.razorpay.com`;

  const reportOnlyCsp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.supabase.co https://i.ytimg.com https://img.youtube.com https://*.rzp.io",
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://api.razorpay.com https://checkout.razorpay.com",
    "connect-src 'self' https://*.supabase.co https://api.razorpay.com https://lumberjack.razorpay.com https://www.youtube.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://api.razorpay.com",
    "frame-ancestors 'none'",
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set('Content-Security-Policy-Report-Only', reportOnlyCsp);
  return response;
}

export const config = {
  matcher: [
    '/admin/:path*',
    '/instructor/:path*',
    '/learning/:path*',
    '/checkout/:path*',
    '/login',
    '/register',
  ],
};
