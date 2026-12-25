# YSM LMS — Pre-Migration Database Safety Report

**Date:** December 19, 2026  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Pending Migrations Reviewed:**
1. `supabase/migrations/20261219000000_password_reset_tokens.sql`
2. `supabase/migrations/20261219000001_password_recovery_hardening.sql`

**Mode:** Read-only inspection only (zero migrations executed, zero records modified).

---

## Pre-Migration Safety Checklist

| # | Check | Status | Evidence |
| :-: | :--- | :---: | :--- |
| 1 | Inspect both complete SQL files | **PASS** | Both files reviewed in full (`23` lines and `25` lines). |
| 2 | Compatibility with existing `users` table & schema | **PASS** | Live `public.users.id` is `character varying(64) NOT NULL` (`PK`), matching `password_reset_tokens.user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE`. |
| 3 | Constraints, indexes, FKs, RLS & permissions | **PASS** | `password_reset_tokens` has `PK (id)`, `UNIQUE (token_hash)`, `FK (user_id -> users.id ON DELETE CASCADE)`, indexes on `(user_id)` & `(expires_at)`, and `ENABLE ROW LEVEL SECURITY`. `auth_rate_limits` has `PK (bucket_key)`, index on `(window_expires_at)`, and `ENABLE ROW LEVEL SECURITY`. No `anon`/`authenticated` policies are added, blocking PostgREST access. |
| 4 | `session_version` default & existing users compatibility | **PASS** | `ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1` assigns `1` to all `4` existing `users` rows without rewriting passwords/salts or breaking `pgUpsertUser`. |
| 5 | Atomic rate-limit upsert & concurrency safety | **PASS** | `pgConsumeRateLimitBucket` uses a single atomic `INSERT INTO auth_rate_limits ... ON CONFLICT (bucket_key) DO UPDATE ... RETURNING hit_count` with `CASE WHEN window_expires_at <= NOW()`, preventing race conditions across concurrent serverless instances. |
| 6 | Migration ordering & dependencies | **PASS** | `20261219000000` depends only on `public.users`; `20261219000001` depends on `public.users` and is independent of `password_reset_tokens`, though chronological order (`00` then `01`) is clean and recommended. |
| 7 | Application code vs. unmigrated DB state | **PASS** *(with note)* | **Existing LMS routes** (`/`, `/courses`, `/login`, `/learning`, `/admin`) work safely before migration (`rowToUser` defaults `sessionVersion` to `1` when absent; `pgUpsertUser` does not reference `session_version`). **New password-recovery routes** (`/forgot-password`, `/reset-password`) require both migrations and will fail closed until applied. |
| 8 | Strictly additive & non-destructive | **PASS** | Uses `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Zero `DROP`, `TRUNCATE`, `DELETE`, `UPDATE`, or data-overwriting statements. |
| 9 | Supabase SQL execution permissions | **PASS** | Live `current_user` / `session_user` is `postgres`, and `public.users` is owned by `postgres` (`owner=postgres, rls=true`). No elevated superuser extensions or special roles are needed; execute via `DIRECT_URL` (`:5432`) or Supabase Dashboard SQL Editor as `postgres`. |

---

## Final Recommendation

**SAFE TO APPLY (APPROVAL REQUIRED)** — Both migrations are strictly additive, idempotent, concurrency-safe, and compatible with the live `public.users` schema on `zktbvxkgupuqgunryvqg`.

Awaiting your approval to apply:
1. `supabase/migrations/20261219000000_password_reset_tokens.sql`
2. `supabase/migrations/20261219000001_password_recovery_hardening.sql`
