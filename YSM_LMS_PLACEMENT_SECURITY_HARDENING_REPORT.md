# YSM LMS — Placement Security Hardening Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Target Supabase Project:** `zktbvxkgupuqgunryvqg`  
**Status:** **HARDENED — AWAITING FRESH PRODUCTION APPROVAL**

---

## 1. Changed Files

- [placement-storage.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/storage/placement-storage.ts) — Disabled SVG uploads completely; enforced JPEG/PNG/WebP magic-byte verification (`detectImageMagicBytes`), size limits (`5 MB` candidate photo, `2 MB` logo), UUID filenames (`crypto.randomUUID()`), path-traversal checks, `PLACEMENT_BUCKET_CONFIG` definition, and URL allowlist validators (`isAllowedCandidateImageUrl`, `isAllowedCompanyLogoUrl`).
- [20261224000004_placement_profiles.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000004_placement_profiles.sql) — Added `consent_confirmed BOOLEAN NOT NULL DEFAULT FALSE`, `consent_recorded_at TIMESTAMPTZ`, and `CONSTRAINT placement_profiles_publish_requires_consent CHECK (status <> 'published' OR (consent_confirmed = TRUE AND consent_recorded_at IS NOT NULL))`.
- [placement-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/placements/placement-queries.ts) — Added `consentConfirmed` and `consentRecordedAt` to `AdminPlacementProfile` (never exposed in `PublicPlacementProfile`).
- [admin-placements.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/app/actions/admin-placements.ts) — Enforced `isAllowedCandidateImageUrl`, `isAllowedCompanyLogoUrl`, and `consentConfirmed === true` before publishing in create, update, and `togglePlacementStatusAction`; recorded `consent_recorded_at` server-side only when confirmed.
- [AdminPlacementsClient.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/admin/AdminPlacementsClient.tsx) — Removed `image/svg+xml` from file input, added mandatory candidate publication consent checkbox, and displayed consent status in the admin table.
- [test_placement_security.mjs](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/scripts/test_placement_security.mjs) — Automated security verification suite for magic bytes, SVG rejection, URL allowlists, consent enforcement, and RBAC.

---

## 2. Updated Migration & Storage Preparation

- **Updated Migration File:** [20261224000004_placement_profiles.sql](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/supabase/migrations/20261224000004_placement_profiles.sql)
- **Updated SHA-256:** `3891b49a622a653b4c9f36fa81d17c63dba14063bd6a22ce9dd0eaa01adbb197`
- **Pre-Migration Backup (already verified):** `/Users/balakrishna/YSM_WEBSITE/backups/ysm_lms_pre_placement_20261224.sql` (`298,642` bytes, SHA-256 `e845a44ff23562fc59c3c4d33e860b1813e524d5cd51768f3c445716a88bf3a6`)
- **Prepared Storage Bucket Configuration (NOT created yet):**
  - `id`: `placement-assets`
  - `public`: `true`
  - `file_size_limit`: `5242880` (`5 MB`)
  - `allowed_mime_types`: `['image/jpeg', 'image/png', 'image/webp']` (no SVG)

---

## 3. Verification Results

| Check | Result | Details |
|---|---|---|
| `node scripts/test_placement_security.mjs` | **PASS** | Verified SVG rejection, JPEG/PNG/WebP magic-byte detection, URL allowlists & path traversal rejection, DB/server/UI consent enforcement, and admin-only RBAC. |
| `npx tsc --noEmit` | **PASS** | `0` errors. |
| `npm run lint` | **PASS** | `0` errors. |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | `29 / 29` checks passed. |
| `npm run build` | **PASS** | `37 / 37` static pages; `/`, `/admin/placements`, `/api/placements`, `/api/admin/placements/upload` built cleanly. |
| **Live RBAC & Upload Rejection (`npx next start -p 3012`)** | **PASS** | `/admin/placements` unauth `307 -> /login`, student `307 -> /learning`, instructor `307 -> /admin/courses`, admin `200`; `/api/admin/placements/upload` unauth `401`, student `403`, instructor `403`, admin SVG `400`, admin spoofed PNG `400`. |

---

## 4. Remaining Risks & Pending Production Operations

1. **Pending Production Storage Creation:** Create the `placement-assets` public bucket on `zktbvxkgupuqgunryvqg` with `file_size_limit: 5242880` and `allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp']`.
2. **Pending Production Migration Execution:** Apply `supabase/migrations/20261224000004_placement_profiles.sql` (`SHA-256: 3891b49a622a653b4c9f36fa81d17c63dba14063bd6a22ce9dd0eaa01adbb197`) to `zktbvxkgupuqgunryvqg`.
3. **Post-Approval Live Verification:** Once approved and applied, run Phases 6–7 controlled CRUD, image upload, View All Placements pagination, and Playwright verification using temporary test data with cleanup.
