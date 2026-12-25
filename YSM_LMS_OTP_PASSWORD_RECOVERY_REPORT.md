# YSM LMS — 6-Digit OTP Password Recovery Report

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`

---

## 1. Architecture & Implementation Summary

- **OTP Email Design (`src/lib/email/templates.ts`, `src/lib/email/mailer.ts`):**
  - Compact corporate layout (`#102B46` Deep Navy, `#1769AA` Corporate Blue, `#FFFFFF` White, `#F3F6FA` Light Background, `#475569` Slate, `#E2E8F0` Borders).
  - Prominent 6-digit verification code display, **10-minute** expiry notice, and explicit security warning (*"Never share this code with anyone"*).
  - Removed all clickable Reset Password buttons and reset links; provides both HTML and plain-text versions compatible with Gmail and Outlook.
- **OTP Security & Atomic PostgreSQL Verification (`src/lib/auth/crypto.ts`, `src/lib/auth/rate-limit.ts`, `src/lib/db/{postgres.ts,index.ts,schema.ts}`, `src/app/actions/password-reset.ts`):**
  - `generateOtpCode()` uses `crypto.randomInt(0, 1_000_000)` padded to 6 digits; `hashOtpCode(tokenId, otpCode)` stores only the SHA-256 hash.
  - **10-minute expiry**, **single-use** consumption, and **per-OTP 5-attempt lockout** (`failed_attempts >= max_attempts` marks `used_at = NOW()`).
  - `pgVerifyAndResetPasswordWithOtp` uses `SELECT ... FOR UPDATE` inside `withTransaction` so concurrent verification attempts cannot reuse the same OTP, updates `users.password_hash` / `salt` via `scrypt`, and increments `users.session_version` to invalidate prior sessions.
  - Distributed PostgreSQL rate limiting (`auth_rate_limits`) applied to both OTP requests (`5/15m` email, `10/15m` IP) and OTP verification (`10/15m` email, `20/15m` IP), failing closed if unavailable.
- **Two-Step Recovery UI (`src/components/auth/ForgotPasswordView.tsx`, `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`):**
  - **Step 1:** Registered email input with loading/error states and generic non-enumerating response.
  - **Step 2:** 6 individual numeric digit boxes with auto-advance, Backspace/Arrow navigation, full 6-digit paste support, 10-minute expiry countdown, 60-second resend cooldown, password visibility toggle, real-time strength indicator, and confirmation match feedback.
  - Legacy `/reset-password?token=...` redirects to `/forgot-password` so old reset links are rejected.
- **Pending Database Migration (`supabase/migrations/20261219000002_otp_password_recovery.sql`):**
  - Adds `failed_attempts INTEGER NOT NULL DEFAULT 0` and `max_attempts INTEGER NOT NULL DEFAULT 5` to `password_reset_tokens`, and invalidates any legacy unconsumed link tokens (`UPDATE password_reset_tokens SET used_at = NOW() WHERE used_at IS NULL`). *(Not executed against production yet—awaiting approval.)*

---

## 2. Test Results

| # | Test Scenario | Status | Details |
| :-: | :--- | :---: | :--- |
| 1 | Valid 6-digit OTP | **PASS** | CSPRNG 6-digit code hashed & verified (`test_otp_recovery.mjs`) |
| 2 | Incorrect OTP | **PASS** | Increments `failed_attempts` and rejects (`test_otp_recovery.mjs`) |
| 3 | Expired OTP | **PASS** | Past-expiry OTP rejected (`test_otp_recovery.mjs`) |
| 4 | Reused OTP | **PASS** | Second verification of consumed OTP rejected (`test_otp_recovery.mjs`) |
| 5 | Too many attempts (5-attempt lockout) | **PASS** | 5th wrong attempt locks OTP; valid code rejected on 6th (`test_otp_recovery.mjs`) |
| 6 | Resend behavior | **PASS** | New OTP invalidates prior unused OTP (`test_otp_recovery.mjs`) |
| 7 | Concurrent OTP verification | **PASS** | `5` concurrent attempts → exactly `1` succeeds (`test_otp_recovery.mjs`) |
| 8 | Password successfully changed | **PASS** | `scrypt` hash & salt updated (`test_otp_recovery.mjs`) |
| 9 | Previous sessions invalidated | **PASS** | `session_version` incremented (`1 → 2`), prior cookies rejected (`test_otp_recovery.mjs` + `test_hardening.mjs`) |
| 10 | Old password rejected & new accepted | **PASS** | Verified via `verifyPassword` (`test_otp_recovery.mjs`) |
| 11 | Email rendering & 2-step UI | **PASS** | OTP email & `/forgot-password` 6-box paste/toggle/responsive verified in Playwright (`0` console/page errors, `0` reset links); live Gmail inbox send **NOT TESTED** for OTP email (no unrequested external mail sent) |
| 12 | TypeScript, ESLint, Build & Gate 1 | **PASS** | `tsc` (`0` errors), `eslint` (`0` errors), `gate_1_security_verification_suite.js` (**29/29**), `npm run build` (**36/36** static pages) |

---

## 3. Visual Acceptance & Before/After Screenshots

- **Logo Verification:** `/images/logo/ysm-brand-logo.png` rendered cleanly (`complete: true`, `naturalWidth: 1002`, `naturalHeight: 262`) on both desktop (`1440×900`) and mobile (`390×844`).
- **Before → After Refinements (`src/components/auth/ForgotPasswordView.tsx`):**
  - *Before:* Narrow single-column card caused CTA buttons (`Send 6-Digit Verification Code`, `Verify Code & Update Password`), `6-DIGIT VERIFICATION CODE` / `Expires in 10:00`, and footer links to wrap onto 2 lines.
  - *After:* Upgraded to an enterprise split layout on desktop (`920px` container with `#102B46` security & 2-step progress panel) and a spacious single-column card on mobile (`390×844`), with `STEP 1 OF 2` / `STEP 2 OF 2` badges, single-line CTA buttons, non-wrapping `Valid 10:00` pill, and crisp 6-digit OTP boxes.
- **Screenshots (`1440×900` & `390×844`):**
  - Before Step 1 Desktop: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/before_step1_desktop.png`
  - Before Step 1 Mobile: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/before_step1_mobile.png`
  - Before Step 2 Desktop: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/before_step2_desktop.png`
  - Before Step 2 Mobile: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/before_step2_mobile.png`
  - After Step 1 Desktop: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/after_step1_desktop.png`
  - After Step 1 Mobile: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/after_step1_mobile.png`
  - After Step 2 Desktop: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/after_step2_desktop.png`
  - After Step 2 Mobile: `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/screenshots/after_step2_mobile.png`

---

## 4. Modified & Created Files

- `supabase/migrations/20261219000002_otp_password_recovery.sql` (created)
- `src/lib/auth/crypto.ts` (modified)
- `src/lib/auth/rate-limit.ts` (modified)
- `src/lib/db/schema.ts` (modified)
- `src/lib/db/postgres.ts` (modified)
- `src/lib/db/index.ts` (modified)
- `src/lib/email/templates.ts` (modified)
- `src/lib/email/mailer.ts` (modified)
- `src/app/actions/password-reset.ts` (modified)
- `src/components/auth/ForgotPasswordView.tsx` (modified)
- `src/components/auth/ResetPasswordView.tsx` (modified)
- `src/app/reset-password/page.tsx` (modified)

---

## 5. Pending Approval

- Apply `supabase/migrations/20261219000002_otp_password_recovery.sql` to `zktbvxkgupuqgunryvqg` before using live PostgreSQL OTP verification.
