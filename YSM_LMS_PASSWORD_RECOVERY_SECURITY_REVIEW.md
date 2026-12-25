# YSM LMS — Password Recovery Security Review

**Date:** December 19, 2026  
**Scope:** `src/lib/auth/crypto.ts`, `src/lib/auth/rate-limit.ts`, `src/lib/auth/session.ts`, `src/lib/email/mailer.ts`, `src/app/actions/password-reset.ts`, `src/lib/db/{postgres.ts,index.ts,schema.ts}`, `supabase/migrations/20261219000000_password_reset_tokens.sql`, `src/app/{forgot-password,reset-password,login}/page.tsx`, `src/components/auth/{ForgotPasswordView,ResetPasswordView,LoginView}.tsx`  
**Regression Checks:** `npx tsc --noEmit` (**PASS**), `npm run lint` (**PASS**), `gate_1_security_verification_suite.js` (**29/29 PASS**)

---

## Executive Summary

- **Critical Findings:** `0`
- **High Findings:** `0`
- **Medium Findings:** `2` (In-memory rate limiter in serverless; existing `ysm_session` cookies not invalidated on password reset)
- **Low Findings:** `2` (Minimum password complexity; local-dev JSON non-transactional path)
- **Informational:** `2` (Pending SQL migration & email env setup; trusted `resetUrl` composition)

---

## Checklist Verification

| Security Area | Status | Evidence |
| :--- | :--- | :--- |
| Atomic token consumption under concurrency | **PASS** | `pgResetUserPasswordWithToken` (`src/lib/db/postgres.ts`) executes `UPDATE password_reset_tokens SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id` inside `withTransaction`, acquiring a PostgreSQL row lock so concurrent requests cannot both consume the same token. |
| Expiration & single-use checks inside DB transaction | **PASS** | Both `used_at IS NULL` and `expires_at > NOW()` are enforced atomically inside `withTransaction` in PostgreSQL. |
| Email normalization consistency | **PASS** | `loginAction`, `registerAction`, and `requestPasswordResetAction` all use `trim().toLowerCase()`, and `pgFindUserByEmail` uses `LOWER(email) = LOWER($1)`. |
| Previous token invalidation | **PASS** | `pgCreatePasswordResetToken` marks all prior `used_at IS NULL` tokens for `user_id` as used inside `withTransaction` before inserting the new token hash; `pgResetUserPasswordWithToken` invalidates any remaining unused tokens after reset. |
| Generic response on email failure / unknown email | **PASS** | `requestPasswordResetAction` catches errors and always returns the generic message (`If an account exists for that email address...`), even if `sendPasswordResetEmail` fails or is unconfigured. |
| Trusted base URL (no Host-header poisoning) | **PASS** | `getAppBaseUrl()` (`src/lib/email/mailer.ts`) reads only `APP_URL`, `NEXT_PUBLIC_APP_URL`, or `VERCEL_URL`—never `Host` or `X-Forwarded-Host` request headers. |
| Secret & log hygiene | **PASS** | No passwords, raw reset tokens, reset URLs, or `RESEND_API_KEY` values are logged anywhere. |
| SQL RLS & migration safety | **PASS** | `20261219000000_password_reset_tokens.sql` uses `IF NOT EXISTS`, enables RLS with no public/anon policies, and does not alter or truncate any of the 19 existing tables. |

---

## Findings

### Medium

#### `[MED-01]` Rate Limiting Is Process-Local In-Memory Only
- **Location:** `src/lib/auth/rate-limit.ts`
- **Detail:** `emailHits` and `ipHits` are stored in in-memory `Map` objects. In multi-instance serverless deployments (e.g., Vercel), each function instance has separate memory, allowing requests distributed across instances to exceed the `5 / 15m` per-email and `10 / 15m` per-IP thresholds.
- **Recommendation:** Enforce per-user rate limits in PostgreSQL (e.g., checking recent `created_at` count in `password_reset_tokens` within the last 15 minutes) and/or back IP rate limiting with Upstash Redis / Vercel WAF.

#### `[MED-02]` Password Reset Does Not Invalidate Existing Active Sessions
- **Location:** `src/lib/auth/session.ts` (`SessionPayload`, `getSession`), `src/lib/db/postgres.ts` (`pgResetUserPasswordWithToken`)
- **Detail:** `SessionPayload` contains `{ userId, email, role, name, exp }` and `getSession()` checks only `exp` and `user.isActive`. If a session cookie was compromised prior to a password reset, that cookie remains valid for up to 7 days until `exp`.
- **Recommendation:** Add `iat` to `SessionPayload` and compare against `user.updatedAt` (or a dedicated `password_changed_at` / `session_version` column on `users`) inside `getSession()` so all prior sessions are invalidated immediately on password reset.

---

### Low

#### `[LOW-01]` Password Complexity Policy Enforces Length Only (`>= 8` chars)
- **Location:** `src/app/actions/password-reset.ts`, `src/components/auth/ResetPasswordView.tsx`
- **Detail:** Enforces `password.length >= 8` and confirmation match, without complexity rules or common-password checks.
- **Recommendation:** Optionally enforce mixed character classes or zxcvbn/breach checks if required by your security policy.

#### `[LOW-02]` Local JSON Fallback Reset Is Single-Process Only
- **Location:** `src/lib/db/index.ts` (`resetUserPasswordWithToken`)
- **Detail:** Only applies when `DATABASE_URL` is unset in local development (`!isStrictPostgresRuntime()`). Production/Vercel strictly uses transactional PostgreSQL.

---

## Informational & Coverage Gaps

- **`[INFO-01]` Live PostgreSQL Token Persistence & Email Delivery Untested:** Because `20261219000000_password_reset_tokens.sql` has not been applied to `zktbvxkgupuqgunryvqg` and `RESEND_API_KEY` / `EMAIL_FROM` are not configured in `.env.local` (per safety boundaries), end-to-end live PostgreSQL token creation/consumption and email delivery remain **NOT TESTED** against Supabase.
- **`[INFO-02]` Trusted `resetUrl` Composition:** `rawToken` is 256-bit hex (`generateToken(32)`) and `encodeURIComponent`-encoded onto the env-configured `baseUrl`.

---

Awaiting your approval on whether to:
1. Address `[MED-01]` / `[MED-02]` before applying the migration, or
2. Proceed with applying `20261219000000_password_reset_tokens.sql` to `zktbvxkgupuqgunryvqg`.
