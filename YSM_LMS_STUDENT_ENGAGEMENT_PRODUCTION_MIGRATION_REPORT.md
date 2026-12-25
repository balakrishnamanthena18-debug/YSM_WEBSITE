# YSM LMS — Student Engagement & Retention Production Migration Report

**Date:** December 24, 2026  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Migration Applied:** [20261224000002_student_engagement_followups.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000002_student_engagement_followups.sql)  
**Status:** **APPLIED & VERIFIED**

---

## 1. Target & Pre-Migration Backup

- **Target Project Verified:** `zktbvxkgupuqgunryvqg` confirmed in both Supabase URL and PostgreSQL connection string (credentials not logged).
- **Backup File:** `/Users/balakrishna/YSM_WEBSITE/backups/ysm_prod_pre_student_engagement_20261224.sql`
- **Backup Size:** `562,030` bytes (non-empty)
- **Backup SHA-256:** `444ebdee03812f3d523d26857041b3a299de00680883f8def415c11b66fddf24`

---

## 2. Migration Execution & Schema Verification

Executed ONLY `supabase/migrations/20261224000002_student_engagement_followups.sql`.

| Table | RLS Enabled | Permissive Policies | Key Constraints & Indexes Verified |
| --- | --- | --- | --- |
| `public.student_followups` | `true` | `0` (`[]`) | `PRIMARY KEY (id)`, `UNIQUE (student_id)`, `student_id` FK (`ON DELETE CASCADE`), `assigned_admin_id` & `updated_by` FKs (`ON DELETE SET NULL`), `status` & `note` CHECKs, `idx_student_followups_status`, `idx_student_followups_admin` |
| `public.engagement_notification_logs` | `true` | `0` (`[]`) | `PRIMARY KEY (id)`, `student_id` FK (`ON DELETE CASCADE`), `sent_by` FK (`ON DELETE SET NULL`), `campaign_key` & `status` CHECKs, `idx_engagement_notif_student_campaign`, `idx_engagement_notif_sent_at` |
| `public.engagement_campaign_claims` | `true` | `0` (`[]`) | `PRIMARY KEY (student_id, campaign_key)`, `student_id` FK (`ON DELETE CASCADE`), `campaign_key` & `status` CHECKs, `idx_engagement_claims_status_claimed_at` |

---

## 3. Live Functional & Concurrency Verification

Executed against live production PostgreSQL using temporary test records (subsequently deleted; final row counts in all three new tables = `0`):

1. **Follow-up CRUD:** Inserted `pending` follow-up, updated to `contacted`, read back cleanly.
2. **Concurrent Duplicate-Send Prevention:** Dispatched two simultaneous `Promise.all` `INSERT ... ON CONFLICT (student_id, campaign_key) DO UPDATE ... WHERE ... RETURNING claim_token` calls — **exactly 1** succeeded, 1 was blocked.
3. **Failed SMTP Retry:** Finalized winner as `'failed'`, re-claimed successfully without duplicate accepted rows.
4. **Cooldown Enforcement:** Finalized retry as `'accepted'`, verified subsequent claim within 72h returned `null` (blocked).
5. **Stale Claim Recovery:** Backdated `'claiming'` row by 10 minutes (`> 5m` stale threshold) and verified atomic reclaim succeeded.
6. **Notification Log Creation:** Inserted `'accepted'` record into `public.engagement_notification_logs` and read back cleanly.
7. **Student 360° Scoped Query:** Verified `WHERE u.id = $1 AND u.role = 'student'` query returned the target student record.

---

## 4. Existing Production Data Integrity

Pre-migration and post-migration row counts matched identically across all existing tables:

| Table | Pre-Migration | Post-Migration |
| --- | --- | --- |
| `public.users` | 5 | 5 |
| `public.courses` | 12 | 12 |
| `public.enrollments` | 2 | 2 |
| `public.payments` | 1 | 1 |
| `public.orders` | 1 | 1 |
| `public.certificates` | 0 | 0 |
| `public.announcements` | 0 | 0 |
| `public.student_notes` | 0 | 0 |

---

## 5. Quality, Build & RBAC Checks

- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run lint`: **PASS** (0 errors)
- `node scripts/test_student_engagement.mjs`: **PASS**
- `node scripts/gate_1_security_verification_suite.js`: **PASS** (29/29)
- `npm run build`: **PASS** (37/37 static pages)
- **Live Server RBAC (`npx next start -p 3008`):**
  - `/admin/student-engagement`: Unauth `307` → `/login`, Student `307` → `/learning`, Instructor `307` → `/admin/courses`, Admin `200` (`pendingBanner: false`).
  - `/admin/students/usr_stud_001`: Unauth `307` → `/login`, Student `307` → `/learning`, Instructor `307` → `/admin/courses`, Admin `200` (`pendingBanner: false`).

---

## 6. Limitations

- Live bulk email sending was intentionally not executed against student inboxes during post-migration testing; SMTP STARTTLS transport (`transporter.verify()`) and database claim/log persistence were verified independently.
