# YSM LMS — Pre-Migration & Security Review: Student Engagement & Retention

**Date:** December 24, 2026  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Migration Reviewed:** [20261224000002_student_engagement_followups.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000002_student_engagement_followups.sql)  
**Review Mode:** Read-Only (migration NOT applied; production data NOT modified)

---

## Verdict

> **SAFE TO APPROVE**

The Medium-severity concurrent duplicate-send race condition and the Student 360° query scoping observation have both been resolved and verified. All three tables in [20261224000002_student_engagement_followups.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000002_student_engagement_followups.sql) (`public.student_followups`, `public.engagement_notification_logs`, and `public.engagement_campaign_claims`) are additive, idempotent, schema-compatible, and protected by default-deny RLS.

---

## 1. Resolution of Previous Findings

1. **Medium — Concurrent Duplicate-Send Race Condition (RESOLVED):**
   - Added `public.engagement_campaign_claims` with `PRIMARY KEY (student_id, campaign_key)` and `ENABLE ROW LEVEL SECURITY`.
   - Implemented [engagement-claims.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/admin/engagement-claims.ts) (`tryClaimEngagementSend` + `finalizeEngagementSend`) using an atomic `INSERT ... ON CONFLICT (student_id, campaign_key) DO UPDATE ... WHERE ... RETURNING claim_token` so concurrent requests cannot both claim the same `(student_id, campaign_key)`, no DB lock is held across SMTP calls, failed SMTP attempts allow retry, and stale `'claiming'` claims (`> 5m`) are reclaimed.
2. **Low — Student 360° Query Scoping (RESOLVED):**
   - `getStudentEngagementFor360(studentId)` in [engagement-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/admin/engagement-queries.ts) now filters directly with `WHERE u.id = $1 AND u.role = 'student'` and `WHERE e.student_id = $1` instead of loading up to 500 students in memory.
3. **Low — Single Follow-Up Row per Student (`UNIQUE (student_id)`):**
   - Retained intentionally for current workflow state; historical state transitions are logged in `audit_logs` and multi-entry notes are persisted in `student_notes`.

---

## 2. Detailed 12-Point Verification

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Foreign keys & column types vs live schema | **PASS** | Live `public.users.id` is `character varying(64)` (`NOT NULL`). All `student_id`, `assigned_admin_id`, `updated_by`, and `sent_by` columns are `VARCHAR(64)`. |
| 2 | RLS enabled & no permissive policies | **PASS** | All three tables (`student_followups`, `engagement_notification_logs`, `engagement_campaign_claims`) execute `ENABLE ROW LEVEL SECURITY` with zero permissive policies. |
| 3 | Admin-only server authorization | **PASS** | `previewEngagementEmailAction`, `sendEngagementCampaignAction`, and `upsertStudentFollowUpAction` call `await requireAdmin()`. |
| 4 | Duplicate cooldown concurrency safety | **PASS** | Atomic PostgreSQL claim (`INSERT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING`) verified under simulated concurrent `Promise.all`, retry, multi-student, multi-campaign, and stale-claim scenarios. |
| 5 | SMTP accepted/failed logging | **PASS** | Records `status` (`accepted` / `failed`), `smtp_message_id`, and `error_code` in `engagement_notification_logs` and `audit_logs`. |
| 6 | Sensitive data & SMTP error hygiene | **PASS** | Only sanitized `errorCode` is returned; template inputs use `escapeHtml()` and `sanitizeUrl()`. |
| 7 | Deletion & cascade behavior | **PASS** | `student_id` uses `ON DELETE CASCADE`; admin actor columns use `ON DELETE SET NULL`. |
| 8 | Follow-up model vs history | **PASS** | `UNIQUE (student_id)` models current workflow state; `audit_logs` + `student_notes` preserve history. |
| 9 | Campaign keys match templates | **PASS** | Migration `CHECK` constraints, `VALID_CAMPAIGNS`, and `EngagementCampaignKey` match 5-for-5. |
| 10 | Idempotency & backward compatibility | **PASS** | Uses `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`. Zero destructive statements. |
| 11 | Indexes & query performance | **PASS** | Dedicated indexes cover status, admin, student+campaign+sent_at, and stale claims; `getStudentEngagementFor360` is student-scoped (`WHERE u.id = $1`). |
| 12 | Missing activity timestamps | **PASS** | `classifyInactivity()` returns `'unavailable'` (`"Activity data unavailable"`) when `lastActivityAt` is `null`. |
