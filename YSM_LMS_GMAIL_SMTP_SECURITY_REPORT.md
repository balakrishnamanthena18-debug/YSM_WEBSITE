# YSM LMS — Gmail SMTP Integration & Security Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg` (migrations already applied)

---

## 1. Files Created & Modified

### Created
- `src/lib/email/templates.ts` — Responsive YSM LMS HTML + plain-text email templates for all 7 categories (`password_reset`, `welcome`, `enrollment_confirmation`, `payment_confirmation`, `payment_failure`, `course_notification`, `admin_notification`) with strict `escapeHtml()` on all user-controlled fields.
- `src/lib/email/mailer.ts` — Centralized server-only Nodemailer Gmail SMTP service (`getValidatedSmtpConfig`, `createSmtpTransporter`, `sendTransactionalEmail`, `getAppBaseUrl`, and category-specific helpers).

### Modified
- `package.json` & `package-lock.json` — Installed `nodemailer` and `@types/nodemailer`.
- `src/app/actions/password-reset.ts` — Replaced Resend with Gmail SMTP (`sendPasswordResetEmail`), preserving generic responses, safe error logging, rate limiting, 30-min single-use hashed tokens, and `session_version` invalidation.
- `src/app/actions/auth.ts` — Wired `sendWelcomeEmail` on `registerAction`.
- `src/app/actions/checkout.ts` — Wired `sendPaymentConfirmationEmail` on `verifyPaymentAction`.
- `src/app/api/webhooks/razorpay/route.ts` — Wired `sendPaymentConfirmationEmail` (`payment.captured`/`order.paid`) and `sendPaymentFailureEmail` (`payment.failed`).
- `src/app/actions/admin.ts` — Wired `sendEnrollmentConfirmationEmail` on `manualEnrollStudentAction`.
- `.env.example` — Replaced `RESEND_API_KEY` with safe Gmail SMTP placeholders (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_APP_PASSWORD`, `EMAIL_FROM`, `APP_URL`). Zero `RESEND` references remain.

---

## 2. Email Architecture

- **Transport:** Nodemailer over Gmail SMTP (`smtp.gmail.com`, port `587`, `secure: false`, `requireTLS: true`) enforcing **STARTTLS** with `tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' }`.
- **Timeouts & Reliability:** `connectionTimeout: 10000` (10s), `greetingTimeout: 10000` (10s), `socketTimeout: 15000` (15s), single send attempt (no unbounded retry loops).
- **Non-Blocking Integration:** Auth, checkout, webhook, and admin flows catch mail errors cleanly so transactional email outages never corrupt orders, enrollments, or user registration; password reset preserves generic responses and logs only non-sensitive error codes.

---

## 3. Security Controls Implemented

- **Sender Alignment:** `getValidatedSmtpConfig()` enforces that the email address in `EMAIL_FROM` matches `SMTP_USER` (preventing spoofing/Gmail rejections).
- **Header Injection Prevention:** Rejects `\r` and `\n` in `to`, `subject`, `from`, `replyTo`, `host`, and `user`.
- **Trusted `APP_URL` Validation:** Reads `APP_URL` / `NEXT_PUBLIC_APP_URL` / `VERCEL_URL` (never `Host` or `X-Forwarded-Host` headers). In `NODE_ENV === 'production'`, strictly requires `https:` and rejects `localhost`, `127.0.0.1`, and `0.0.0.0`.
- **HTML XSS Escaping:** `escapeHtml()` escapes `&`, `<`, `>`, `"`, `'` on all dynamic template fields.
- **No Secret Logging:** Never logs `SMTP_APP_PASSWORD`, message bodies, raw reset tokens, or reset URLs.
- **Client Bundle Isolation:** `nodemailer` and SMTP env vars are used strictly in server-only modules/actions/routes.

---

## 4. Required Environment Variables

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-gmail-account@gmail.com
SMTP_APP_PASSWORD=your-16-char-google-app-password
EMAIL_FROM=your-gmail-account@gmail.com
APP_URL=https://your-domain.vercel.app
```
*(Optional: `EMAIL_REPLY_TO` if a Reply-To header is desired.)*

---

## 5. Verification & Test Results

| Check | Status | Details |
| :--- | :---: | :--- |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors |
| `npm run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `npm run build` (`next build --webpack`) | **PASS** | Compiled cleanly; **36 / 36** static pages generated |
| `gate_1_security_verification_suite.js` | **PASS** | **29 / 29 (100%)** security tests passed |
| Password recovery & hardening suites | **PASS** | Token hashing, expiry, single-use, enumeration protection, rate limiting, and `session_version` invalidation passed |
| Gmail SMTP security suite (`test_gmail_smtp_security.mjs`) | **PASS** | Mock SMTP verified `EAUTH` (535 invalid credentials), `ETIMEDOUT` (greeting timeout), `ESOCKET` (closed port), password reset MIME delivery, HTML XSS escaping, and CR/LF header injection detection |
| Live `smtp.gmail.com` external delivery | **NOT TESTED** | `SMTP_USER` / `SMTP_APP_PASSWORD` are not configured in `.env.local` (`.env.local` untouched, SHA-256 `aefaa858...`) |

---

## 6. Remaining Security Gaps

1. **Live Gmail SMTP Credentials Needed:** Live STARTTLS handshake and inbox delivery against `smtp.gmail.com:587` cannot run until you add your Gmail address and Google App Password to `.env.local` (locally) and Vercel.
2. **Gmail Daily Sending Limits:** Standard Gmail accounts enforce ~500 emails/day (Google Workspace ~2,000/day). If volume grows, plan to migrate to a dedicated transactional SMTP relay.
3. **Inline `EMAIL_FROM` Display Name:** Ensure `EMAIL_FROM` uses either `your@gmail.com` or `YSM Infotech LMS <your@gmail.com>` where the address exactly matches `SMTP_USER`.

---

## 7. Vercel Deployment Preparation (Production vs. Preview)

Configure these variables **separately** in Vercel (**Project Settings → Environment Variables**):

### Production Environment
- `DATABASE_URL` (Supabase Transaction Pooler `:6543`)
- `SESSION_SECRET` (`>= 32` chars)
- `ENABLE_DEMO_LOGIN=false`, `NEXT_PUBLIC_ENABLE_DEMO_LOGIN=false`
- `APP_URL=https://<your-production-domain>` (must be `https://`)
- `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`
- `SMTP_USER=<production-gmail>`, `SMTP_APP_PASSWORD=<google-app-password>`, `EMAIL_FROM=<production-gmail>`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` *(keep Test Mode until authorized)*

### Preview / Staging Environment
- `DATABASE_URL` (staging or isolated pooler)
- `SESSION_SECRET` (`>= 32` chars, distinct from Production)
- `ENABLE_DEMO_LOGIN=false`, `NEXT_PUBLIC_ENABLE_DEMO_LOGIN=false`
- `APP_URL=https://<your-preview-domain>` (or leave `APP_URL` unset in Preview so `VERCEL_URL` resolves automatically to `https://<preview-branch-url>`)
- `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`
- `SMTP_USER`, `SMTP_APP_PASSWORD`, `EMAIL_FROM` (staging/test Gmail App Password)
- `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
