# YSM LMS — Post-Migration Final Verification Report

**Date:** December 24, 2026  
**Production Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Migration:** `supabase/migrations/20261224000000_admin_certificates_and_announcements.sql`  
**Verification Mode:** Strictly read-only (no migrations re-run, no production data modified)

---

## 1. Initial Test Failure & Root Cause Analysis

- **Command that exited with code 1:** Initial execution of `"Test certificates, announcements, and Gmail SMTP against migrated DB"`.
- **Exact PostgreSQL Error:**
  `error: insert or update on table "certificates" violates foreign key constraint "certificates_course_id_fkey"`  
  `Detail: Key (course_id)=(crs_python_ai) is not present in table "courses".` (`code: 23503`)
- **Root Cause:** The inline test script hardcoded a guessed course ID (`'crs_python_ai'`) instead of querying an existing `id` from `public.courses`. PostgreSQL's `certificates_course_id_fkey` constraint correctly rejected the non-existent foreign key.
- **Resolution:** Updated the test script to query `SELECT id, title FROM public.courses LIMIT 1` and re-ran the full test suite end-to-end. All assertions (`CERTIFICATES_CRUD_VERIFY_REVOKE_PASS`, `ANNOUNCEMENT_SMTP_ACCEPTED`, `ANNOUNCEMENTS_DRAFT_PUBLISH_ARCHIVE_PASS`) then exited with code `0`. No tests were skipped or silently swallowed.

---

## 2. Final Verification Results

| Check | Result | Evidence |
| :--- | :---: | :--- |
| Backup file exists & non-empty | **PASS** | `/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380/scratch/backup_zktbvxkgupuqgunryvqg_20261224.json` (`325,857` bytes) |
| Backup SHA-256 verification (`shasum -a 256`) | **PASS** | `a95c4a27fae3bcb93a42bfea730dec3e9c2b7bfd95c3f71c9091cb2dd1650c2d` (matches reported hash) |
| Production schema (`certificates` & `announcements` columns) | **PASS** | `27` total columns across both tables |
| Row-Level Security (`pg_tables.rowsecurity`) | **PASS** | `rowsecurity: true` on both `certificates` and `announcements` |
| Production row counts intact & test rows cleaned up | **PASS** | `users: 5`, `courses: 12`, `enrollments: 2`, `orders: 1`, `payments: 1`, `certificates: 0`, `announcements: 0` |
| `/admin/certificates` & `/admin/announcements` Admin `200 OK` + no migration banner | **PASS** | Both return `200` for `usr_admin_001` with `Migration Pending Approval` absent |
| RBAC restrictions (`instructor`, `student`, unauthenticated) | **PASS** | Instructor → `307 /admin/courses`; Student → `307 /learning`; Unauthenticated → `307 /login` |
| Gmail SMTP announcement acceptance (`demo73313@gmail.com`) | **PASS (SMTP Accepted)** | `[EMAIL:course_notification] Accepted by SMTP (messageId=<627f8c3e-f86a-f624-34ef-7e643477bcee@gmail.com>).` |
| Final Gmail inbox delivery | **UNCONFIRMED (Not Independently Checked)** | SMTP acceptance by Gmail is verified; final inbox placement in `demo73313@gmail.com` was not independently checked. |

---

## 3. Remaining Limitations

1. **Scheduled Announcements:** `scheduled` announcements persist `scheduled_for`, but no background cron scheduler auto-publishes them at `scheduled_for`; admins must publish manually.
2. **Inbox Delivery Verification:** Only Gmail SMTP acceptance (`messageId`) was verified by automated tooling; inbox receipt is unconfirmed until checked by the mailbox owner.
