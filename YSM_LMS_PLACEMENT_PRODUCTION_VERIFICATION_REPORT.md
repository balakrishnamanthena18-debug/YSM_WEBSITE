# YSM LMS — Placement Production Verification Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Production Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **PRODUCTION MIGRATED & VERIFIED**

---

## 1. Pre-Migration Backup

- **Backup Path:** `/Users/balakrishna/YSM_WEBSITE/backups/ysm_lms_pre_placement_exec_20261224.sql`
- **Size:** `298,642` bytes
- **SHA-256:** `9edb65c0a0c710fe515ef42ef9112f63556e655f3d96704403d5b8b02f974e77`
- **Integrity Check:** `pg_dump --schema=public --no-owner --no-acl` (`PGSSLMODE=verify-full`); verified `PostgreSQL database dump` header and `PostgreSQL database dump complete` footer.

---

## 2. Storage Bucket Configuration (`placement-assets`)

- **Bucket ID:** `placement-assets`
- **Public Read:** `true`
- **Maximum Object Size:** `5,242,880` bytes (`5 MB`)
- **Allowed MIME Types:** `['image/jpeg', 'image/png', 'image/webp']` (SVG disabled)

---

## 3. Migration Execution & Schema Verification

- **Migration File:** [20261224000004_placement_profiles.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000004_placement_profiles.sql)
- **Verified SHA-256:** `3891b49a622a653b4c9f36fa81d17c63dba14063bd6a22ce9dd0eaa01adbb197`
- **Applied Timestamp (UTC):** `2026-12-24T16:23:19.101Z`
- **Table:** `public.placement_profiles` (`22` columns, including generated `placement_year INTEGER GENERATED ALWAYS AS ... STORED`, `consent_confirmed`, and `consent_recorded_at`)
- **Constraints Verified:**
  - Primary Key: `placement_profiles_pkey`
  - Foreign Keys: `placement_profiles_course_id_fkey` (`courses(id)`), `placement_profiles_created_by_fkey` (`users(id)`)
  - Check Constraints: `placement_profiles_publish_requires_consent`, `placement_profiles_status_check`, `placement_profiles_candidate_name_check`, `placement_profiles_candidate_image_url_check`, `placement_profiles_company_name_check`, `placement_profiles_job_title_check`, `placement_profiles_testimonial_check`
- **Indexes Verified:** `placement_profiles_pkey`, `idx_placement_profiles_public_sort`, `idx_placement_profiles_course_id`, `idx_placement_profiles_year`
- **RLS Verified:** `relrowsecurity = true`; policy `placement_profiles_public_read` (`FOR SELECT TO anon, authenticated USING (status = 'published')`); no permissive write policies.
- **Existing Table Row Counts (Unchanged):** `users: 5`, `courses: 12`, `orders: 1`, `payments: 1`, `enrollments: 2`, `placement_profiles: 0` (after temporary test cleanup).

---

## 4. Live Functional, Security & RBAC Test Results

Executed against `npx next start -p 3013`, Supabase Storage `placement-assets`, and `public.placement_profiles` using temporary test records (subsequently deleted, confirming `placement_profiles: 0`):

| Test Case | Result | Details |
|---|---|---|
| **Admin PNG Upload & Public Read** | **PASS** | Valid 1x1 PNG uploaded by admin (`200`), readable via public bucket URL (`200`), then deleted during cleanup. |
| **SVG & Magic-Byte Rejection** | **PASS** | Admin SVG upload rejected (`400`); spoofed PNG with invalid magic bytes rejected (`400`). |
| **Upload RBAC** | **PASS** | Unauthenticated (`401`), student (`403`), instructor (`403`). |
| **Consent Enforcement** | **PASS** | Publishing without `consent_confirmed = true` rejected by PostgreSQL constraint (`23514`) and server actions. |
| **PostgREST Anonymous Access** | **PASS** | Direct `anon` PostgREST `SELECT` and `POST` both denied (`401`/`403`). |
| **Homepage Latest 8 & View All** | **PASS** | With `1` draft + `9` published temporary records, `/` rendered latest `8` (`View All Placements` button visible, draft hidden), and `GET /api/placements?offset=8&limit=8` returned `{ total: 9, items: [Tmp Published 1] }`. |
| **Admin UI RBAC** | **PASS** | `/admin/placements`: unauth `307 -> /login`, student `307 -> /learning`, instructor `307 -> /admin/courses`, admin `200` (displays draft & published profiles). |

---

## 5. Quality Gates & Build

- `node scripts/test_placement_security.mjs`: **PASS**
- `npx tsc --noEmit`: **PASS** (`0` errors)
- `npm run lint`: **PASS** (`0` errors)
- `node scripts/gate_1_security_verification_suite.js`: **PASS** (`29/29`)
- `npm run build`: **PASS** (`37/37` static pages)

---

## 6. Remaining Limitations

1. `public.placement_profiles` currently contains `0` records in production until an administrator creates and publishes verified graduate placement profiles with documented candidate consent via `/admin/placements`.
2. `.env.local` was not modified, and no changes were committed, pushed, or deployed.
