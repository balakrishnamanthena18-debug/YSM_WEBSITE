# YSM LMS — Password Recovery Security Hardening Report (MED-01 & MED-02)

**Date:** December 19, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`

---

## 1. Implementation Summary

### MED-01 — Distributed Atomic PostgreSQL Rate Limiting
- **Migration (`supabase/migrations/20261219000001_password_recovery_hardening.sql`):** Added `auth_rate_limits (bucket_key VARCHAR(128) PRIMARY KEY, hit_count INTEGER, window_expires_at TIMESTAMPTZ, updated_at TIMESTAMPTZ)` with an expiry index and RLS enabled.
- **Database Adapter (`src/lib/db/postgres.ts` & `src/lib/db/index.ts`):** Added `pgConsumeRateLimitBucket` / `consumeDistributedRateLimit` using a single atomic `INSERT ... ON CONFLICT (bucket_key) DO UPDATE ... RETURNING hit_count` that resets expired windows and opportunistically purges expired buckets.
- **Rate Limiter (`src/lib/auth/rate-limit.ts`):**
  - Uses SHA-256 hashed identifiers (`pwreset:email:<sha256>` and `pwreset:ip:<sha256>`) — no raw emails, IPs, or reset tokens stored.
  - Preserves limits: **5 requests / 15 min per normalized email** and **10 requests / 15 min per IP**.
  - **Fail-Closed in Production / PostgreSQL Mode:** When `isStrictPostgresRuntime() || isPostgresConfigured()` is true, any PostgreSQL error fails closed (`{ allowed: false, unavailable: true }`) without falling back to process-local memory.
- **Action (`src/app/actions/password-reset.ts`):** Awaits `checkPasswordResetRateLimit(email, clientIp)` and returns a generic error without creating tokens or leaking account existence.

### MED-02 — Immediate Session Invalidation on Password Reset
- **Migration (`supabase/migrations/20261219000001_password_recovery_hardening.sql`):** Added `session_version INTEGER NOT NULL DEFAULT 1` to `users`.
- **Schema & Adapters (`src/lib/db/schema.ts`, `postgres.ts`, `index.ts`):**
  - Added `sessionVersion?: number` to `User` and mapped `rowToUser` safely (`typeof r.session_version === 'number' ? r.session_version : 1`).
  - `pgUpsertUser` does **not** touch `session_version`, so unrelated user profile updates never invalidate active sessions.
  - `pgResetUserPasswordWithToken` atomically increments `session_version = COALESCE(session_version, 1) + 1` inside `withTransaction` only after consuming a valid token. Failed resets never increment `session_version`.
- **Session Layer (`src/lib/auth/session.ts`):**
  - `SessionPayload` includes `sessionVersion: number`.
  - `createSession(user)` embeds `user.sessionVersion ?? 1` (used by `loginAction`, `registerAction`, `demoLoginAction`).
  - `getSession()` rejects any cookie where `typeof payload.sessionVersion !== 'number' || payload.sessionVersion !== (user.sessionVersion ?? 1)`, immediately invalidating all prior cookies upon password reset while preserving Student, Instructor, and Admin roles.

---

## 2. Migration Requirements (Pending Approval — Not Executed)

Both migrations must be applied in order to Supabase project `zktbvxkgupuqgunryvqg` before live PostgreSQL password recovery is enabled:
1. `supabase/migrations/20261219000000_password_reset_tokens.sql`
2. `supabase/migrations/20261219000001_password_recovery_hardening.sql`

---

## 3. Validation & Test Results

| Check | Status | Details |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors |
| `npm run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | **29 / 29 (100%)** security tests passed |
| Password recovery tests (`test_password_recovery.mjs`) | **PASS** | Registered/unregistered parity, invalid/expired/reused token rejection, new vs. old password login |
| Hardening tests (`test_hardening.mjs`) | **PASS** | Multi-instance & concurrent rate limit (`5/8` allowed), DB failure fail-closed, failed reset leaves `sessionVersion` at `1`, successful reset increments `sessionVersion` to `2` and rejects old cookie while accepting new cookie |
| `npm run build` (`next build --webpack`) | **PASS** | Compiled cleanly; **36 / 36** static pages generated |
| `.env.local` & DB safety | **PASS** | `.env.local` unchanged (`aefaa858...`); zero migrations/seeds executed; zero DB records modified |

---

## 4. Outstanding Risks & Notes

- **Pending Migrations:** Until `20261219000000_password_reset_tokens.sql` and `20261219000001_password_recovery_hardening.sql` are applied to `zktbvxkgupuqgunryvqg`, `requestPasswordResetAction` will fail closed at the distributed rate limiter (`auth_rate_limits` missing) and `rowToUser` safely defaults `sessionVersion` to `1`.
- **Existing Pre-Hardening Cookies:** Any `ysm_session` cookie issued *before* this code change lacks `sessionVersion` and will be rejected once deployed, requiring users to sign in again (expected and safe).
- **Email Configuration:** `APP_URL`, `RESEND_API_KEY`, and `EMAIL_FROM` must be configured in `.env.local` / Vercel for email delivery.
