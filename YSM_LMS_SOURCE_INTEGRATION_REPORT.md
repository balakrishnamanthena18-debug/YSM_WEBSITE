# YSM LMS — Controlled PostgreSQL Source Recovery Integration Report

**Date:** December 19, 2026  
**Target Repository:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`  
**Recovery Source:** `/Users/balakrishna/YSM_WEBSITE/recovered_nov27/`  
**Git Baseline:** `a6c36c8e877a8f9c70b21b5abd89c00512dbfd39`  
**Backup Location:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE_backup_20261219_161702`  
**Preserved `.env.local` Backup:** `/Users/balakrishna/YSM_WEBSITE/env.local.backup_20261219_161702`  
**Existing Supabase Project:** `zktbvxkgupuqgunryvqg`

---

## 1. Files Integrated & SHA-256 Checksums

All **42** validated files from `/Users/balakrishna/YSM_WEBSITE/recovered_nov27/` were integrated into `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/`:

| # | File | Size (bytes) | SHA-256 |
| :-: | :--- | ---: | :--- |
| 1 | `.env.example` | 1,163 | `7bc3568ac622a0af09b8e5b5c9a5f247b9e4f9213052b6a668940e8fd97d0cfc` |
| 2 | `eslint.config.mjs` | 501 | `6f40b5c52df4a77f4cacad2fde5b0ee47849259cc01c831ecde158c266126c6` |
| 3 | `next.config.ts` | 155 | `c473fbd8ec99d53f2864998ca8accf10492cf4ba645e358a62fa2261c11b6be1` |
| 4 | `package.json` (before `pg` install; updated in §3) | 554 | `1fef92e8e7f177d091ae1f42953d0da17e731a74599c48fdc72c938ec79e6b2a` |
| 5 | `scripts/gate_1_security_verification_suite.js` | 28,564 | `9b605e3fbefeac7fcb847bdcb4e4cccf4f5e4a8e90e6fad0c8ee3a63b18b4dd0` |
| 6 | `scripts/migrate_json_to_postgres.js` | 23,226 | `572a69959ca974ffdc94d3d6b22c61d1d91284d61e7f545b9ca4a2421c1d52fd` |
| 7 | `src/app/actions/admin.ts` | 35,556 | `d718359b9a085a62a23936979aa654e9a464045392d5317cd2f9ed3414ed9cc5` |
| 8 | `src/app/actions/auth.ts` | 4,490 | `11b0dd1072c3f4ba58abdbd67efcf4a7741e763a992e15741f812b1b58bce459` |
| 9 | `src/app/actions/checkout.ts` | 4,992 | `e8b64a3602d08db09437f1bb6dba68c930014ac6e8583abf9f6e8ffc49b237eb` |
| 10 | `src/app/actions/learning.ts` | 6,978 | `7a0f016e4456afdf015369794cd34b7660e092167f69a8125c7ed356dbb0c099` |
| 11 | `src/app/admin/coupons/page.tsx` | 1,648 | `e1f026f8febdd018ca8928e331d88c953c46528e545255e53b08b0b9a49233f7` |
| 12 | `src/app/admin/courses/[courseId]/batches/page.tsx` | 1,883 | `c86484d3a03d792abdd37d88afba2ddc39f22825257d258783bdbc8d27160ce4` |
| 13 | `src/app/admin/courses/[courseId]/curriculum/page.tsx` | 1,318 | `e6d738b913fb4d66aa5582d0715cb2ca619ab38194c104fb615ec7e92f373233` |
| 14 | `src/app/admin/courses/[courseId]/edit/page.tsx` | 1,548 | `4d7864827e7ddf968d893054a7507d039e9c64c08e675d3d614b5b36153053ec` |
| 15 | `src/app/admin/courses/create/page.tsx` | 600 | `ac9303af9c890908cb7694c1eb915135e82c46b8548b6221661aa28126c60858` |
| 16 | `src/app/admin/courses/page.tsx` | 2,610 | `6457f9d55c2a987ec88b59f01a1e487aa63149d6577c8734ae60d43d8a7fadd5` |
| 17 | `src/app/admin/instructors/page.tsx` | 1,460 | `346b2db80269fd80b019688fb3e3d45463c223d097fa6b687b51c17b273205b8` |
| 18 | `src/app/admin/layout.tsx` | 8,820 | `bc7fc24ddb9e730f4b0a9ecba45668956ab8ddd1cb997f0224ab2124aa66a447` |
| 19 | `src/app/admin/orders/page.tsx` | 6,269 | `5aeee73300a1ac079d537b4b48d3ca4464dd5adf4381025cc33ee92b986393dc` |
| 20 | `src/app/admin/page.tsx` | 1,202 | `e662428a9c3a07f267d9776c228e4ec9955b96f647b9a8abaad04c3a942aa60a` |
| 21 | `src/app/admin/students/page.tsx` | 954 | `da6b0eb31fe2f2091195a3fa956cd86654302eb000b5921c9960e0b1ae750692` |
| 22 | `src/app/api/admin/dashboard/stats/route.ts` | 1,516 | `13d899b560be2bcac5050788743af28fd33ac8b8f1ae754a283a8919e07e1a91` |
| 23 | `src/app/api/webhooks/razorpay/route.ts` | 2,946 | `aa2f85ab424dfe2bd72b00d6caac2519627512622f77676ca1498a0a8b266e43` |
| 24 | `src/app/checkout/success/page.tsx` | 8,071 | `56ef526b67b58e82da517179b2a756e7cc63b687df4ab32c0e92bc016956dede` |
| 25 | `src/app/courses/[slug]/page.tsx` | 4,356 | `363577c5dd0dfdcb84e83c5e758fa30c0b08d5e096a9eae19177c788b038c9e0` |
| 26 | `src/app/courses/page.tsx` | 1,496 | `5fa85268b4506635258d44878092110850f0ce2deced1244dbcd8d421846fa5c` |
| 27 | `src/app/layout.tsx` | 1,560 | `f3f8debde0948e0029b795395b5ca5c62f24fc64991f8e3672b142d694dcb21d` |
| 28 | `src/app/learning/certificates/page.tsx` | 6,308 | `24c026d6b8fb9ccc7bde6ba5252723240fbe29d3f9419485d6151124935ce7c0` |
| 29 | `src/app/learning/courses/[courseId]/page.tsx` | 4,309 | `40219ca187706f3cad771ee1967de1b05c8e8de128d432e57d85151f90c434b5` |
| 30 | `src/app/learning/my-courses/page.tsx` | 3,139 | `ab65a085c10fae11af74d4f6e9df1a290aa454ff198a2771a1b769314b3ac9d7` |
| 31 | `src/app/learning/page.tsx` | 21,495 | `e516b876637a79bc5e16d841a4e4b39dfd08edcb4ce2060577d74023df6e7f1f` |
| 32 | `src/components/admin/CurriculumBuilderView.tsx` | 45,022 | `9b26993361df7db3c1bc83585ae70bc25c858ffc77f10450664af9b54dfbe88d` |
| 33 | `src/components/admin/LiveAdminDashboard.tsx` | 21,489 | `ab31f0bb2300ded930aced1074413da7636dc900c6d1d0d30711b6ade4cafbd9` |
| 34 | `src/components/auth/LoginView.tsx` | 7,688 | `1c1d8d0aeb0043e9b40ab4a852351d38678a3547f6a5bf8faa63404f77c11ec2` |
| 35 | `src/lib/auth/authorization.ts` | 2,645 | `d2c5fde778667d03bc2713eae8a5c34a492e33cd7e3a9b7b6b969c18715b38eb` |
| 36 | `src/lib/auth/session.ts` | 3,892 | `ced09be3c0e199a2c63b5ee7b8987e090c374818d70e109c98e9eedb7f1df252` |
| 37 | `src/lib/db/index.ts` | 74,590 | `99214e5e96ad9298a4e4198c0d409ea7bc99b7e1bdea1df91d80d3315a29ec9c` |
| 38 | `src/lib/db/postgres.ts` | 75,241 | `4f5d99e2093eeec1ceb80d1e8bdd394b18c384ed7c3ef24862706fe151d5598f` |
| 39 | `src/lib/db/schema.ts` | 14,712 | `6b700224257afafab987999f3d9b95de542284d4f4b44d9ae3f9de8ff84cf86f` |
| 40 | `src/lib/db/seed.ts` | 25,594 | `63edfb10c31619c3c4440c542f98b87520f4db943b10fe0a5e03b2755ad5652d` |
| 41 | `src/lib/db/supabase-root-ca.pem` | 1,367 | `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7` |
| 42 | `supabase/migrations/20261127000000_ysm_lms_production_schema.sql` | 20,701 | `b42128622759286ffae934acb4e8c85fd76468ad8f30a59d6f62b3f1dca48f42` |

---

## 2. Files Not Integrated & Reasons

- **`YSM_LMS_RECOVERY_VALIDATION_REPORT.md`**: Validation report created in the recovery folder only; not part of the application codebase.
- **`.env`**: Intentionally excluded from recovery and integration to avoid introducing or exposing credentials.
- **`supabase/migrations/20261127000001_initial_data_seed.sql`**: Missing from transcript (originally generated by `scripts/migrate_json_to_postgres.js`); per restrictions, seed scripts were not executed. Not required for connecting to existing Supabase project `zktbvxkgupuqgunryvqg`.

---

## 3. Dependency Versions (`npm ls --depth=0`)

In the November 27 transcript (`task-6960`), `pg` and `@types/pg` were installed via `npm install pg && npm install -D @types/pg` without pinned version numbers; exact historical version numbers were not printed in the transcript. Running `npm install pg && npm install -D @types/pg` in `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/` updated `package.json` and `package-lock.json` consistently with:

- `pg@8.23.1`
- `@types/pg@8.23.1`
- `next@16.3.8`, `react@19.2.8`, `react-dom@19.2.8`, `typescript@5.9.3`, `eslint@9.39.5`, `eslint-config-next@16.3.8`, `tailwindcss@4.3.3`

---

## 4. Validation Results

- **TypeScript (`npx tsc --noEmit`):** **PASSED** (exit code 0, 0 errors).
- **ESLint (`npm run lint`):** **PASSED** (exit code 0, 0 errors, 0 warnings).
- **Secret Scan:** **0 real secrets matched** across the repository (only `.env.example` lines 12–13 placeholder URI strings matched).
- **Database Connectivity / Runtime Verification:** **Not executed** (per strict restrictions, no database connections or runtime queries were made).

---

## 5. Git Diff Summary

- **Modified tracked files (`36`):** `34` recovered/integrated files + `package-lock.json` (from `pg` install) + pre-existing `data/ysm_lms_database.json` and `data/ysm_lms_database.json.bak` (`36 files changed, 2227 insertions(+), 774 deletions(-)`).
- **Untracked new items (`6`):** `scripts/`, `src/app/api/admin/`, `src/components/admin/LiveAdminDashboard.tsx`, `src/lib/auth/authorization.ts`, `src/lib/db/postgres.ts`, `supabase/`.
- **Ignored by `.gitignore`:** `.env.local` (line 34 `.env*`), `.env.example` (line 34 `.env*`), `src/lib/db/supabase-root-ca.pem` (line 25 `*.pem`).

---

## 6. Confirmations

- **`.env.local` Preserved:** Verified via SHA-256 (`a9a19e44ccd8138266771f1873ff6fbf619f92c18b989988b35898aa87ed2443`), matching the pre-integration backup byte-for-byte, and confirmed ignored by Git (`git check-ignore -v .env.local` → `.gitignore:34:.env*`).
- **Database Not Accessed:** Confirmed zero Supabase connections, zero SQL migrations/seeds executed, zero database writes/resets, and zero Git commits/pushes/deployments performed.

---

## 7. Remaining Blockers

1. **Populate `.env.local`:** Fill in `DATABASE_URL`, `DIRECT_URL` (for Supabase project `zktbvxkgupuqgunryvqg`), `SESSION_SECRET` (32+ chars), `ENABLE_DEMO_LOGIN`, and Razorpay **TEST MODE** credentials (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
2. **`.env.example` Gitignore Rule:** `.gitignore` line 34 currently has `.env*`, which also ignores `.env.example`. If you want `.env.example` committed to GitHub, add `!.env.example` to `.gitignore` before staging.
3. **Production Schema Gaps (from `BLK-01` report):** Standalone `quizzes`, `quiz_attempts`, `assignments`, `assignment_submissions`, `reviews`, and `certificates` tables are not in `20261127000000_ysm_lms_production_schema.sql` and fail closed with `FEATURE_UNAVAILABLE` in PostgreSQL mode until provisioned.
