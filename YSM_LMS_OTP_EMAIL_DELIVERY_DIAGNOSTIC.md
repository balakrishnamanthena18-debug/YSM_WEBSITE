# YSM LMS — OTP Password Recovery Email Delivery Diagnostic

**Date:** December 19–20, 2026  
**Test Account:** `demo73313@gmail.com` (`usr_admin_001`)  
**Status:** **ROOT CAUSE IDENTIFIED, FIXED, AND LIVE OTP SMTP DELIVERY VERIFIED**

---

## 1. Root Causes Identified

1. **Primary Root Cause — Live Schema Mismatch (`password_reset_tokens`):**
   - `pgCreatePasswordResetToken` and `pgVerifyAndResetPasswordWithOtp` in `src/lib/db/postgres.ts` previously referenced `failed_attempts` and `max_attempts` columns from the unapplied `20261219000002_otp_password_recovery.sql` migration.
   - Live `public.password_reset_tokens` in Supabase `zktbvxkgupuqgunryvqg` had only 6 columns (`id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`), causing `INSERT INTO password_reset_tokens` to throw before `sendPasswordResetEmail()` was ever reached.
2. **Secondary Bug — Swallowed Error & False-Positive Step 2 Transition (`src/app/actions/password-reset.ts`):**
   - `requestPasswordResetAction` caught the database exception inside `try { ... } catch` and still returned `{ success: true, message: GENERIC_OTP_REQUEST_MESSAGE }`.
   - As a result, `ForgotPasswordView` transitioned to Step 2 and started the 10-minute countdown even though no OTP was persisted and no email was sent.
3. **Stale Local Dev Process (`http://localhost:3000`):**
   - A `next dev --webpack` process (`PID 2512` / `2513`, started at `6:50PM`) was still running on port `3000` with pre-update `.env.local` and pre-fix code.

---

## 2. Files Changed (Smallest Safe Correction)

1. **`src/lib/db/postgres.ts`:**
   - Updated `pgCreatePasswordResetToken` to insert the 6 live columns `(id, user_id, token_hash, expires_at, created_at)` without requiring an unapplied migration.
   - Updated `pgVerifyAndResetPasswordWithOtp` to track per-OTP failed attempts atomically in the existing `auth_rate_limits` table (`otplock:${row.id}`, locking `used_at = NOW()` at `5` failed attempts) inside `withTransaction` (`SELECT ... FOR UPDATE`).
2. **`src/app/actions/password-reset.ts`:**
   - Returned `{ success: false, error: '...' }` on database exceptions, unconfigured SMTP, or failed SMTP delivery (`!mailRes.sent`), preventing `ForgotPasswordView` from advancing to Step 2 on operational failures while keeping unregistered-email responses generic (`success: true`).
3. **`src/lib/email/mailer.ts`:**
   - Added `messageId` to `SendMailResult` and logged `[EMAIL:<category>] Accepted by SMTP (messageId=...)` without logging OTPs, bodies, or credentials.

---

## 3. Controlled End-to-End Verification (`demo73313@gmail.com`)

| Check | Status | Evidence |
| :--- | :---: | :--- |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors |
| `npm run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | **29 / 29 (100%)** security tests passed |
| `npm run build` (`next build --webpack`) | **PASS** | Compiled cleanly; **36 / 36** static pages |
| Single controlled OTP request (`demo73313@gmail.com` on `next start -p 3007`) | **PASS** | UI transitioned to `Verify your identity` (Step 2) |
| PostgreSQL persistence | **PASS** | `password_reset_tokens` row `prt_315da23ae7184f3f2156e914` created for `usr_admin_001` (`expires_at` = `+10 minutes`, `used_at = NULL`) |
| Gmail SMTP acceptance | **PASS** | Server log: `[EMAIL:password_reset] Accepted by SMTP (messageId=<ec463188-b734-4524-7583-17a6ce4c15c9@gmail.com>).` |
| Inbox receipt, OTP entry & password reset | **PENDING USER CHECK** | Check `demo73313@gmail.com` inbox for the 6-digit code and complete Step 2 after restarting the stale `next dev` server on port `3000`. |

---

## 4. Action Required for `http://localhost:3000`

Restart the stale `next dev` server (`PID 2512` / `2513`) on port `3000` so it loads the updated `.env.local` and fixed code:
```bash
kill 2512 2513 && npm run dev
```
