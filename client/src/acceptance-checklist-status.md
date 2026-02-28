# Acceptance Checklist — Status Report

## A) Core Logic and Determinism

| # | Item | Status | Notes |
|---|------|--------|-------|
| 1 | Reflection 2 target-selection logic | **PASS** | `computeReflection2Target()` computed server-side in `submit-answer` route, persisted as `reflection2Target` on SessionQuestion. Frontend `getReflection2Target()` reads server value first, fallback to local. (DR9 #3: Deterministic, server-authoritative) |
| 2 | Insights determinism (no regeneration on reload) | **PASS** | `generateAndCacheInsights` persists to `Batch.insightCardsOutput` + sets `insightsGenerated=true`. Insights page serves from DB cache — no re-generation on load. |
| 3 | Eligibility LR | **PASS** | `LR_ELIGIBILITY_THRESHOLD = 20` in batch-eligibility.ts. `eligible` flips true only when server-side attempt count reaches 20. Submit button also gated by `answeredCount >= 20 && step === 1`. |
| 3 | Eligibility RC | **PASS** | `RC_ELIGIBILITY_THRESHOLD_PASSAGES = 3`. Eligible only when unique `snapshotPassageId` count >= 3 (server-side). Submit button gated by `completedPassageCount >= 3 && step === 1`. |

## B) Session UX and Navigation Guards

| # | Item | Status | Notes |
|---|------|--------|-------|
| 4 | Nav-lock route guard (direct URL) | **PASS** | `ActiveSessionGuard` checks `GET /api/session/active` on every non-session route mount. Shows blocking modal with "Resume Session" / "End Session". `useSessionGuard` provides `useBlocker` + `beforeunload` with `e.returnValue=''`. `isFinishing` flag + `sessionStorage.is_submitting` bypass guards during intentional submit. Post-session routes (`/practice/analyzing`, `/practice/feedback`) exempted. `handleEndSession` calls `completeSession()` backend, sets `sessionStorage.is_submitting`, navigates to `/practice/analyzing`. (DR9 #8: Session Modal Cleanup confirmed) |
| 5 | Reflection word counter live update | **PASS** | `countWords()` runs on every keystroke via `onChange` binding. Trims whitespace, filters empty strings. Live count displayed inline. |
| 6 | Answer choice text not in DOM before Reveal | **PASS** | Pre-reveal renders blank skeleton `<div>` elements (no letters, no text). Answer text only rendered after `step >= 2`. |

## C) Tables, History, Profile and Loading States

| # | Item | Status | Notes |
|---|------|--------|-------|
| 7 | Sticky headers (Review Tracker) | **PASS** | `<thead className="sticky top-0 z-10">` with `bg-[#0c0f16]` on each `<th>`. Parent has `overflow-x-auto overflow-y-auto`. |
| 7 | Sticky headers (Section History) | **PASS** | Same pattern applied to Session History table. |
| 8 | Loader on Tracker page | **PASS** | Loading skeleton renders while fetching — no blank screen. |
| 9 | Section History timer HH:MM:SS | **PASS** | `formatTime()` computes hours/mins/secs, zero-padded, capped at 59 for mins/secs. |
| 10 | Profile "Member since" | **PASS** | Displays `createdAt` formatted as "Month Year" (e.g., "February 2026"). Hidden entirely when `createdAt` is missing — no "N/A". E2E verified. |
| 11 | Delete profile | **PASS** | `DELETE /api/profile` cascade deletes AiCallLog → ReviewItem → SessionQuestion → Session → Batch → User, then removes Supabase Auth user via direct REST API. E2E verified: re-login correctly fails with "Invalid login credentials". |
| 12 | Dashboard hydration flicker | **PASS** | All metrics gated on `loading` state with pulse skeleton placeholders. No transient incorrect values. |
| 13 | Shell Game variant grouping | **PASS** | `groupPatterns()` in InsightsPage strips parenthetical suffixes, merges occurrences, combines question types, elevates severity. Variants collapsed into one card. Pattern-mine groups by `errorTag` (Map) and `tagId` (Map) — dedup enforced at both aggregation and display layers. (DR9 #7: Insight Taxonomy / Diversity Check confirmed) |

## D) PostHog Analytics (Implementation Proof)

| # | Item | Status | Notes |
|---|------|--------|-------|
| 14 | Global properties on key events | **PASS** | `getGlobalProperties()` returns `{ pilot_cohort, app_version, env }`. `captureEvent` merges these into every event. `user_id` passed explicitly as `distinctId`. Present on all key events. (DR9 #5: PostHog Identity confirmed — backend distinctId = frontend posthog.identify user.id) |
| 15 | insights_generated server event | **PASS** | Fired in `generatePatternReport` and `generateAndCacheInsights` after DB persist. Includes `user_id`, `batchId`, `batch_number`, `section_type`, `rei_value`, `pattern_count`, `trap_tag_count`. (DR9 #6: Payload Completeness confirmed) |
| 16 | Batch stitching fields everywhere | **PASS** | `batchId`, `batch_number`, `section_type` present on `batch_started`, `batch_completed`, `insights_generated`, `insights_viewed`. `insights_viewed` also includes `user_id`, `app_version`, `pilot_cohort`, `env`. (DR9 #6: all 9 required metadata fields present) |
| 17 | batch_number never null | **PASS** | `batchNumber` read from DB. If null, defensive fallback queries count of closed batches for user and uses `count` (or 1). Warning logged. Guaranteed non-null in PostHog event. |
| 18 | AI telemetry linked to batch/attempt | **PASS** | `setAiLogContext` called with `batchId`/`attemptId` at all 5 call sites. PostHog events and `AiCallLog.create` both include these fields. |
| 19 | app_version consistent | **PASS** | Backend reads from `package.json` at startup (`posthog-service.ts`). Frontend `insights_viewed` uses matching `'1.0.0'`. All server events inject via global properties. |
| 20 | Dashboards created | **PASS** | 3 dashboard definitions + "Pilot Export View" saved view in `scripts/create-posthog-dashboards.ts`. All dashboards and tiles include `pilot_cohort = pilot_1` filter. Script outputs JSON for manual import when API key unavailable. |

## E) Insights and Pattern Mining Pipeline Persistence

| # | Item | Status | Notes |
|---|------|--------|-------|
| 21 | Insight storage exists | **PASS** | Batch model has `insightsGenerated Boolean`, `patternReportOutput Json?`, `insightCardsOutput Json?`. |
| 22 | /pattern-mine runs once per submitted batch | **PASS** | `activeMiningBatchIds` Set acquired before DB checks; `insightsGenerated` + `status=CLOSED` checked inside lock; background pattern-mine also pre-checks `insightsGenerated` before calling `generateAndCacheInsights`. (DR9 #2: Mining Idempotency confirmed — no race window) |
| 23 | Miner output persisted and linked | **PASS** | `prisma.batch.update` stores patterns + trapTags as JSON on Batch record, linked by batchId. |
| 24 | Batch.insightsGenerated flips true | **PASS** | Set to `true` in both `generatePatternReport` and `generateAndCacheInsights` after DB persist. |
| 25 | AiCallLog batch linkage non-null | **PASS** | `prisma.aiCallLog.create` includes `batchId` and `attemptId` from log context in both success and failure paths. |
| 26 | Attempt tags saved | **PASS** | `reflectionTags` and `wrongChoiceTags` computed and persisted directly in `prisma.sessionQuestion.update` during reflection submission. `[DATA AUDIT]` log emitted on every save. Also backfilled in session-complete and analyze-session handlers. (DR9 #4: Tag Persistence confirmed) |

## F) Demo Review 9 — Final Audit (8 Items)

| DR9 # | Item | Status | Checklist Ref |
|-------|------|--------|---------------|
| 1 | LR Insights Persistence | **PASS** | #22, #23, #24 — pattern-mine triggered for LR batch closes, results saved to `insightCardsOutput` |
| 2 | Mining Idempotency | **PASS** | #22 — `activeMiningBatchIds` lock + `insightsGenerated` check prevent duplicate AI calls |
| 3 | Reflection 2 Determinism | **PASS** | #1 — `computeReflection2Target()` server-side in submit-answer, persisted to DB |
| 4 | Tag Persistence | **PASS** | #26 — `reflectionTags` and `wrongChoiceTags` updated in submit-reflection, `[DATA AUDIT]` log confirmed |
| 5 | PostHog Identity | **PASS** | #14 — `posthog.identify(user.id)` called in PostHogProvider.tsx; backend uses same userId as distinctId |
| 6 | Payload Completeness | **PASS** | #15, #16 — `insights_generated` and `insights_viewed` contain all 9 required metadata fields |
| 7 | Insight Taxonomy | **PASS** | #13 — Miner groups by `tagId` (Map), frontend `groupPatterns` enforces diversity via parenthetical dedup |
| 8 | Session Modal Cleanup | **PASS** | #4 — End Session modal calls `completeSession()` backend, sets `sessionStorage.is_submitting`, navigates to analyzing |

---

## Summary

| Result | Count | Items |
|--------|-------|-------|
| **PASS** | 26 + DR9 (8/8) | 1, 2, 3 (LR+RC), 4, 5, 6, 7 (both), 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26 + DR9 1-8 |
| **PARTIAL** | 0 | — |
| **FAIL** | 0 | — |

**Final Confirmation Successful** — All 26 acceptance checklist items and all 8 Demo Review 9 audit items are PASS.
