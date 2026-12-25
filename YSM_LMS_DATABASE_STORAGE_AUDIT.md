# YSM Infotech LMS — Read-Only PostgreSQL Storage Audit

**Audit Date:** 2026-12-25  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Mode:** Strictly Read-Only (`SELECT` queries only; zero writes, migrations, `VACUUM`, or `REINDEX`)

---

## 1. Executive Summary & Database Size Breakdown

- **Actual `pg_database_size(current_database())`:** **`15,922,867` bytes (`15 MB` / `15.19 MiB`)**
- **Supabase Free Tier Ceiling:** `500 MB` (`3.04%` utilized)
- **Why Supabase Dashboard May Show ~30 MB:** Supabase's project usage widget aggregates database size with WAL/temp segments or rounded billing-window snapshots. Live PostgreSQL relation storage is `15 MB`.
- **Binary Storage Check:** **`0` `BYTEA` columns** exist in `public`. No uploaded files or binary blobs are stored in PostgreSQL; all images and learning resources are stored in Supabase Storage buckets.

### Size by Schema

| Schema | Total Size (Bytes) | Pretty Size | Share of DB |
|---|---:|---:|---:|
| `pg_catalog` | 10,813,440 | 10 MB | ~67.9% |
| `public` (39 LMS tables + indexes) | 3,350,528 | 3,272 kB | ~21.0% |
| `auth` (Supabase Auth) | 1,507,328 | 1,472 kB | ~9.5% |
| `storage` (Supabase Storage metadata) | 442,368 | 432 kB | ~2.8% |
| `information_schema` | 253,952 | 248 kB | ~1.6% |
| `realtime` | 57,344 | 56 kB | ~0.4% |
| `vault` | 24,576 | 24 kB | ~0.2% |

---

## 2. Top 20 Largest `public` Tables (of 39 Total)

> Note: `est_rows` uses `pg_stat_user_tables.n_live_tup` / `pg_class.reltuples`; exact `COUNT(*)` values for key growth tables are listed in Section 5.

| Rank | Table | Est. Rows | Total Size | Table Data | Index Size |
|---:|---|---:|---:|---:|---:|
| 1 | `lessons` | 0 *(414 exact)* | 376 kB | 152 kB | 224 kB |
| 2 | `courses` | 0 *(12 exact)* | 280 kB | 168 kB | 112 kB |
| 3 | `payment_attempts` | 0 | 144 kB | 16 kB | 128 kB |
| 4 | `certificates` | 0 | 128 kB | 16 kB | 112 kB |
| 5 | `lesson_resources` | 0 | 112 kB | 16 kB | 96 kB |
| 6 | `orders` | 2 *(3 exact)* | 112 kB | 16 kB | 96 kB |
| 7 | `course_sections` | 0 *(110 exact)* | 96 kB | 48 kB | 48 kB |
| 8 | `live_batches` | 0 | 96 kB | 16 kB | 80 kB |
| 9 | `live_sessions` | 0 | 96 kB | 48 kB | 48 kB |
| 10 | `enrollments` | 1 *(3 exact)* | 88 kB | 8,192 B | 80 kB |
| 11 | `admin_notifications` | 2 | 80 kB | 16 kB | 64 kB |
| 12 | `lesson_notes` | 0 | 80 kB | 16 kB | 64 kB |
| 13 | `payment_support_requests` | 1 | 80 kB | 16 kB | 64 kB |
| 14 | `payments` | 0 *(1 exact)* | 80 kB | 16 kB | 64 kB |
| 15 | `placement_profiles` | 2 | 80 kB | 16 kB | 64 kB |
| 16 | `storage_cleanup_queue` | 0 | 80 kB | 16 kB | 64 kB |
| 17 | `student_followups` | 0 | 80 kB | 16 kB | 64 kB |
| 18 | `users` | 2 *(6 exact)* | 80 kB | 48 kB | 32 kB |
| 19 | `password_reset_tokens` | 3 | 72 kB | 8,192 B | 64 kB |
| 20 | `announcements` | 0 | 64 kB | 16 kB | 48 kB |

Remaining 19 `public` tables (`audit_logs`, `engagement_notification_logs`, `lesson_bookmarks`, `lesson_resource_downloads`, `student_notes`, `course_progress`, `lesson_progress`, `order_items`, `attendance_records`, `course_categories`, `instructor_profiles`, `lesson_note_revisions`, `razorpay_webhook_events`, `student_profiles`, `auth_rate_limits`, `batch_enrollments`, `coupons`, `engagement_campaign_claims`, `refunds`) range from `64 kB` down to `32 kB` each.

---

## 3. Top 20 Largest Indexes (`public`)

| Rank | Table | Index Name | Size | Scans | PK / Unique |
|---:|---|---|---:|---:|---|
| 1 | `lessons` | `idx_lessons_position` | 72 kB | 18 | Non-unique |
| 2 | `lessons` | `lessons_pkey` | 72 kB | 128 | PK |
| 3 | `lessons` | `uq_lessons_id_course_id_p2a` | 48 kB | 23 | Unique |
| 4 | `admin_notifications` | `admin_notifications_dedupe_key_key` | 16 kB | 6 | Unique |
| 5 | `admin_notifications` | `admin_notifications_pkey` | 16 kB | 4 | PK |
| 6 | `announcements` | `announcements_pkey` | 16 kB | 5 | PK |
| 7 | `attendance_records` | `attendance_records_batch_id_student_id_session_date_key` | 16 kB | 23 | Unique |
| 8 | `attendance_records` | `attendance_records_pkey` | 16 kB | 0 | PK |
| 9 | `audit_logs` | `audit_logs_pkey` | 16 kB | 0 | PK |
| 10 | `auth_rate_limits` | `auth_rate_limits_pkey` | 16 kB | 32 | PK |
| 11 | `batch_enrollments` | `batch_enrollments_batch_id_student_id_key` | 16 kB | 10 | Unique |
| 12 | `batch_enrollments` | `batch_enrollments_pkey` | 16 kB | 0 | PK |
| 13 | `certificates` | `certificates_certificate_number_key` | 16 kB | 0 | Unique |
| 14 | `certificates` | `certificates_pkey` | 16 kB | 5 | PK |
| 15 | `certificates` | `certificates_student_id_course_id_key` | 16 kB | 0 | Unique |
| 16 | `certificates` | `certificates_verification_code_key` | 16 kB | 0 | Unique |
| 17 | `coupons` | `coupons_code_key` | 16 kB | 1 | Unique |
| 18 | `coupons` | `coupons_pkey` | 16 kB | 4 | PK |
| 19 | `course_categories` | `course_categories_pkey` | 16 kB | 0 | PK |
| 20 | `course_categories` | `course_categories_slug_key` | 16 kB | 0 | Unique |

---

## 4. Unused & Duplicate Indexes (Read-Only Observation — Not Removed)

- **Unused Non-PK/Non-Unique Indexes (`idx_scan = 0`):** 26 indexes (`16 kB` each, `416 kB` total). Most are on low-traffic or newly created tables (`lesson_notes`, `lesson_resources`, `lesson_resource_downloads`, `storage_cleanup_queue`, `engagement_campaign_claims`, `engagement_notification_logs`, `placement_profiles`, etc.) and should **not** be dropped prematurely before production traffic exercises those queries.
- **Exact Duplicate Index Pairs Found (6 pairs, `16 kB` each):**
  1. `certificates`: `certificates_certificate_number_key` & `idx_certificates_number`
  2. `course_progress`: `course_progress_student_id_course_id_key` & `idx_course_progress_lookup`
  3. `courses`: `courses_slug_key` & `idx_courses_slug`
  4. `lesson_progress`: `idx_lesson_progress_lookup` & `lesson_progress_student_id_lesson_id_key`
  5. `payment_attempts`: `idx_payment_attempts_order_id` & `payment_attempts_order_id_attempt_number_key`
  6. `payments`: `idx_payments_razorpay_payment_id_unique` & `payments_razorpay_payment_id_key`

---

## 5. Large Columns & Growth-Pattern Tables

- **`BYTEA` Columns:** None (`0`).
- **Top `TEXT` / `JSONB` Columns by Current Total Payload:**
  1. `lessons.description` (`text`): `21,822` bytes total (max `309` bytes)
  2. `lessons.video_url` (`text`): `17,802` bytes total (max `43` bytes)
  3. `audit_logs.metadata` (`jsonb`): `4,923` bytes total (max `634` bytes)
  4. `courses.description` (`text`): `2,690` bytes total (max `366` bytes)
- **Current Exact Row Counts for High-Growth Tables:**
  - `audit_logs`: `60` | `lesson_progress`: `5` | `orders`: `3` | `enrollments`: `3`
  - `admin_notifications`: `2` | `course_progress`: `2` | `payments`: `1` | `razorpay_webhook_events`: `1`
  - `payment_attempts`: `0` | `engagement_notification_logs`: `0`

---

## 6. Capacity & Growth Projections (20, 50, 100, 200 Students)

- **Fixed Baseline (Catalog + System Catalogs):** `~15.2 MB`
- **Measured / Projected Footprint per Active Student:**
  - *Typical workload (~250 KB/student)*: 2 enrollments, ~70 `lesson_progress` rows, 2 orders/payments/attempts, 10 `lesson_notes` + 25 `lesson_note_revisions` (~1 KB avg), 5 bookmarks, 10 download audit rows, 20 `audit_logs`, 5 notifications, plus ~1.5x B-tree index overhead.
  - *Heavy workload (~500 KB/student)*: 4+ enrollments, frequent note revisions, high audit/engagement activity.

| Active Students | Typical Total DB Size | Heavy Total DB Size | % of 500 MB Free Tier |
|---:|---:|---:|---:|
| **20** | ~20.2 MB | ~25.2 MB | 4.0% – 5.0% |
| **50** | ~27.7 MB | ~40.2 MB | 5.5% – 8.0% |
| **100** | ~40.2 MB | ~65.2 MB | 8.0% – 13.0% |
| **200** | ~65.2 MB | ~115.2 MB | 13.0% – 23.0% |

---

## 7. Recommended Retention Policies & Warning Thresholds

### Retention Policies
1. **`auth_rate_limits`**: Delete rows where `expires_at < NOW() - interval '24 hours'`.
2. **`password_reset_tokens`**: Delete expired/used tokens older than `7 days`.
3. **`storage_cleanup_queue`**: Monitor `status = 'dead_letter'`; resolved items are already auto-deleted.
4. **`razorpay_webhook_events`**: Retain full `payload` JSONB for `90–180 days`, then prune payload while preserving `event_id` deduplication keys if needed.
5. **`audit_logs` & `engagement_notification_logs`**: Retain `180–365 days` online; archive older records to cold JSON/Parquet export in object storage.
6. **`lesson_note_revisions`**: Already capped at the latest `20` revisions per note.

### Database Usage Warning Thresholds (500 MB Limit)
- **60% (`300 MB`):** Informational — review `audit_logs`, `razorpay_webhook_events`, and drop confirmed duplicate indexes.
- **70% (`350 MB`):** Actionable warning — execute retention archival for logs/tokens and inspect `dead_letter` cleanup queue.
- **80% (`400 MB`):** High-priority alert — enforce automated retention jobs and schedule Supabase Pro plan upgrade.
- **90% (`450 MB`):** Critical alert — immediate archival and storage expansion to prevent write failures.
