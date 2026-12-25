import { NextRequest, NextResponse } from 'next/server';
import { checkContactEnquiryRateLimit } from '@/lib/auth/rate-limit';
import { sendWebsiteEnquiryEmail } from '@/lib/email/mailer';

const CR_LF_REGEX = /[\r\n]/;
const EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const INDIAN_MOBILE_REGEX = /^(?:\+?91|0)?[6-9]\d{9}$/;

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { success: false, error: 'Invalid request payload.' },
        { status: 400 }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  // Honeypot spam trap: bots filling hidden field are rejected without sending email
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return NextResponse.json(
      { success: false, error: 'Unable to submit your enquiry right now. Please try again or contact us directly.' },
      { status: 400 }
    );
  }

  const rawName = typeof body.name === 'string' ? body.name : '';
  const rawMobile = typeof body.mobile === 'string' ? body.mobile : '';
  const rawEmail = typeof body.email === 'string' ? body.email : '';

  if (CR_LF_REGEX.test(rawName) || CR_LF_REGEX.test(rawMobile) || CR_LF_REGEX.test(rawEmail)) {
    return NextResponse.json(
      { success: false, error: 'Invalid characters detected in form fields.' },
      { status: 400 }
    );
  }

  const name = sanitizeText(rawName, 100);
  const mobileCleaned = rawMobile.replace(/[\s()-]/g, '').trim();
  const email = rawEmail.trim().toLowerCase().slice(0, 254);

  const fieldErrors: Record<string, string> = {};

  if (!name || name.length < 2) {
    fieldErrors.name = 'Please enter your name (at least 2 characters).';
  }
  if (!mobileCleaned || !INDIAN_MOBILE_REGEX.test(mobileCleaned)) {
    fieldErrors.mobile = 'Please enter a valid 10-digit Indian mobile number.';
  }
  if (!email || !EMAIL_REGEX.test(email)) {
    fieldErrors.email = 'Please enter a valid email address.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return NextResponse.json(
      {
        success: false,
        error: 'Please check the highlighted fields and try again.',
        fieldErrors,
      },
      { status: 400 }
    );
  }

  const clientIp = getClientIp(req);
  const rateLimit = await checkContactEnquiryRateLimit(email, clientIp);
  if (rateLimit.unavailable) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to submit your enquiry right now. Please try again or contact us directly.',
      },
      { status: 503 }
    );
  }
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Too many enquiries submitted recently. Please wait a few minutes or contact us directly.',
      },
      { status: 429 }
    );
  }

  const submittedAt =
    new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }) + ' IST';

  const mailRes = await sendWebsiteEnquiryEmail({
    name,
    mobile: mobileCleaned,
    email,
    submittedAt,
  });

  if (!mailRes.sent) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to submit your enquiry right now. Please try again or contact us directly.',
      },
      { status: mailRes.configured ? 502 : 503 }
    );
  }

  return NextResponse.json({
    success: true,
    message:
      'Thank you! Your enquiry has been submitted successfully. Our admissions team will contact you shortly.',
  });
}
