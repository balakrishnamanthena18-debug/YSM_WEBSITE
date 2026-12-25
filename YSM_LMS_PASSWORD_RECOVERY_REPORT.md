# YSM LMS — Forgot Password & Reset Password Implementation Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`

---

## 1. Existing Authentication Architecture

- **Password Hashing (`src/lib/auth/crypto.ts`):** Node.js native `crypto.scryptSync(password, salt, 64)` with a 16-byte random hex salt (`hashPassword`) and constant-time comparison via `crypto.timingSafeEqual` (`verifyPassword`).
- **Session Management (`src/lib/auth/session.ts`):** HMAC-SHA256 signed `ysm_session` `httpOnly` cookie (`7`-day TTL, `secure` in production, `>= 32`-char `SESSION_SECRET` required in production). Left completely unchanged.
- **Database Users Table (`supabase/migrations/20261127000000_ysm_lms_production_schema.sql`):** `users(id, email, password_hash, salt, name, phone, role, avatar_url, is_active, created_at, updated_at)`.
- **Prior Gap:** No `password_reset_tokens` table or email provider integration existed in the repository; the login page previously linked `"Forgot?"` to `/contact`.

---

## 2. Files Created & Modified

### Created
1. `supabase/migrations/20261219000000_password_reset_tokens.sql` — `password_reset_tokens` table (`id`, `user_id` FK → `users(id) ON DELETE CASCADE`, `token_hash` unique, `expires_at`, `used_at`, `created_at`), indexes on `user_id` & `expires_at`, and RLS enabled. **(Not executed yet per DB safety rules.)**
2. `src/lib/auth/rate-limit.ts` — Sliding-window rate limiter (`5` requests / 15 min per normalized email, `10` requests / 15 min per client IP).
3. `src/lib/email/mailer.ts` — Zero-dependency Resend HTTP API mailer (`RESEND_API_KEY` + `EMAIL_FROM`) and `getAppBaseUrl()` resolver (`APP_URL || NEXT_PUBLIC_APP_URL || https://${VERCEL_URL}`).
4. `src/app/actions/password-reset.ts` — `requestPasswordResetAction` and `resetPasswordAction` Server Actions.
5. `src/components/auth/ForgotPasswordView.tsx` & `src/app/forgot-password/page.tsx` — Forgot Password UI & route.
6. `src/components/auth/ResetPasswordView.tsx` & `src/app/reset-password/page.tsx` — Server-validated Reset Password UI & dynamic route (`force-dynamic`).

### Modified
1. `src/lib/auth/crypto.ts` — Added `hashResetToken(rawToken)` (SHA-256 hex).
2. `src/lib/db/schema.ts` — Added `PasswordResetToken` interface and optional `passwordResetTokens` on `LMSDatabase`.
3. `src/lib/db/postgres.ts` — Added `pgCreatePasswordResetToken`, `pgFindValidPasswordResetToken`, and atomic transactional `pgResetUserPasswordWithToken`.
4. `src/lib/db/index.ts` — Added `createPasswordResetToken`, `findValidPasswordResetToken`, and `resetUserPasswordWithToken` routing to PostgreSQL (or local JSON only in non-strict dev mode).
5. `src/components/auth/LoginView.tsx` & `src/app/login/page.tsx` — Updated `"Forgot?"` (`/contact`) to `"Forgot Password?"` (`/forgot-password`) and added `?reset=success` confirmation banner.
6. `.env.example` — Added safe placeholders for `APP_URL`, `RESEND_API_KEY`, and `EMAIL_FROM`.

---

## 3. Database Migration Requirements

- **Pending Migration:** `supabase/migrations/20261219000000_password_reset_tokens.sql` must be applied to Supabase project `zktbvxkgupuqgunryvqg` before live PostgreSQL password reset tokens can be persisted.
- **Safety Confirmed:** Migration was **not** executed; zero existing user passwords or database records were modified.

---

## 4. Email Provider & Configuration Status

- **No pre-existing email provider** was present in `package.json` or `src/`.
- Implemented `src/lib/email/mailer.ts` using native `fetch` to Resend (`https://api.resend.com/emails`).
- **Required Environment Variables (currently unconfigured in `.env.local`):**
  - `APP_URL` (e.g. `https://your-staging-domain.vercel.app`) — used to build reset links without hardcoding `localhost`.
  - `RESEND_API_KEY` — Resend API key.
  - `EMAIL_FROM` — Verified sender address (e.g. `noreply@yourdomain.com`).
- When these variables are unset, `sendPasswordResetEmail` is skipped cleanly with a non-sensitive warning and never claims an email was sent.

---

## 5. Security Implementation Details

- **No Account Enumeration:** `requestPasswordResetAction` returns the identical generic message regardless of whether the email exists.
- **Token Security:** Generates 32-byte (`256`-bit) cryptographically random tokens; stores only the SHA-256 hash (`token_hash`); sets a 30-minute expiry (`expires_at`); invalidates prior unused tokens for the user on new request and on reset.
- **Single-Use Atomic Consumption:** `pgResetUserPasswordWithToken` runs in `withTransaction`, atomically setting `used_at = NOW()` with `WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id` before updating `users.password_hash` and `users.salt` via `scrypt`.
- **Rate Limiting:** Enforced per email (`5 / 15m`) and per IP (`10 / 15m`).
- **Zero Secret Logging:** Passwords, raw tokens, and reset URLs are never logged.

---

## 6. Test Results

| Check | Status | Details |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors |
| `npm run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | **29 / 29 (100%)** security tests passed |
| Isolated recovery test suite (`test_password_recovery.mjs`) | **PASS** | Verified registered vs. unregistered generic parity, invalid & expired token rejection, single-use token enforcement, password update, new password login, and old password rejection |
| `npm run build` (`next build --webpack`) | **PASS** | Compiled cleanly; **36 / 36** static pages generated (`/forgot-password` static, `/reset-password` dynamic) |
| Playwright UI check (`next start -p 3002`) | **PASS** | Verified `/login` → `/forgot-password` link, unregistered email submit generic message, `/reset-password?token=invalid` error state, `/login?reset=success` banner, desktop/mobile `overflow=false`, `0` console/page errors |
| Live PostgreSQL token persistence & email delivery | **BLOCKED** | Pending owner approval to apply `20261219000000_password_reset_tokens.sql` to `zktbvxkgupuqgunryvqg` and configure `RESEND_API_KEY` / `EMAIL_FROM` / `APP_URL` |

---

## 7. Blockers Requiring Owner Action

1. **Apply SQL Migration:** Review and apply `supabase/migrations/20261219000000_password_reset_tokens.sql` to Supabase project `zktbvxkgupuqgunryvqg`.
2. **Configure Email & App URL:** Set `APP_URL`, `RESEND_API_KEY`, and `EMAIL_FROM` in `.env.local` (for local testing) and in Vercel Staging/Production environment variables.
