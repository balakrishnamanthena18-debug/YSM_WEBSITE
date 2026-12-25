# YSM LMS — Placement Editorial Showcase Redesign Report

**Date:** December 24, 2026  
**Project:** `/Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE`  
**Status:** **IMPLEMENTED & VERIFIED**

---

## 1. Visual & Interaction Redesign Summary

Replaced the multi-card placement grid in [PlacementSection.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/PlacementSection.tsx) with an Apple-style split-screen editorial showcase:

- **Left Column (~42% / `lg:col-span-5`) — Editorial Storytelling Only:**
  - Eyebrow: `CAREERS & STUDENT SUCCESS`
  - Headline: `Where learning becomes opportunity.`
  - Supporting copy: `At YSM Infotech, practical training goes beyond the classroom. We help learners build industry-relevant skills, gain confidence and prepare for meaningful career opportunities.`
  - Editorial statement: `Skills built through practice. Careers shaped through opportunity.`
  - Subtle CTA: `Explore placement stories` + `View All Placements` button when `total > items.length`.
  - Zero fabricated statistics, hiring percentages, or candidate details on the left column.
- **Right Column (~58% / `lg:col-span-7`) — Single Candidate Image Slider:**
  - Displays **one** published placement profile at a time with a dominant `aspect-[16/11]` candidate photograph (`SlideImage` with monogram fallback, never broken image placeholders) and a clean editorial caption bar (candidate name, job designation, course completed, placement year, company logo + company name).
  - Includes Previous / Next controls, minimal pagination dots, and formatted slide counter (`01 / 08`).
  - Autoplays every `5.5s` when multiple profiles exist, pauses on mouse hover and keyboard focus/interaction (`ArrowLeft` / `ArrowRight`), respects `prefers-reduced-motion`, and supports mobile touch swipe (`>= 40px` horizontal delta).
  - Hides navigation controls automatically when only 1 profile exists; renders an editorial empty state when 0 published profiles exist.

---

## 2. Query & Admin Integration

- [placement-queries.ts](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/lib/placements/placement-queries.ts): `getPublishedPlacements()` now enforces `status = 'published' AND consent_confirmed = TRUE AND consent_recorded_at IS NOT NULL` and orders by `is_featured DESC, placement_date DESC, display_order ASC, created_at DESC`.
- Preserved `/admin/placements` ([AdminPlacementsClient.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/admin/AdminPlacementsClient.tsx)) and [PlacementCard.tsx](file:///Users/balakrishna/YSM_WEBSITE/YSM_WEBSITE/src/components/PlacementCard.tsx) for the admin Public Card Preview; admin creates/edits/publishes/reorders/features automatically reflect on `/`.

---

## 3. Verification Results

| Check | Result | Notes |
|---|---|---|
| `node scripts/test_placement_security.mjs` | **PASS** | SVG disabled, magic bytes, URL allowlists, consent enforcement, RBAC. |
| `npx tsc --noEmit` | **PASS** | `0` errors. |
| `npm run lint` | **PASS** | `0` errors. |
| `node scripts/gate_1_security_verification_suite.js` | **PASS** | `29 / 29` checks passed. |
| `npm run build` | **PASS** | `37 / 37` static pages. |
| **Live Editorial Slider QA (`npx next start -p 3014`)** | **PASS** | Verified single-profile mode (controls hidden with existing real profile `plc_62ec16763c13c519`), multi-profile mode (`Previous`/`Next`, `View All Placements (9)`, featured-first ordering, draft hidden), and `/api/placements?offset=8&limit=8`. Temporary test rows cleaned up (`placement_profiles: 1`). |
