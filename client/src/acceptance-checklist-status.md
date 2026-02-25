# Acceptance Checklist — Status Report

## A) Core Logic and Determinism

| # | Item | Status | Notes |
|---|------|--------|-------|
| 1 | Reflection 2 target-selection logic | **PASS** | `getReflection2Target()` in both LR/RC sessions: correct → best_trap_answer (different from selectedAnswer), incorrect → correctAnswer (different from selectedAnswer). |
| 2 | Insights determinism (no regeneration on reload) | **PASS** | `generateAndCacheInsights` persists to `Batch.insightCardsOutput` + sets `insightsGenerated=true`. Insights page serves from DB cache — no re-generation on load. |
| 3 | Eligibility LR | **PASS** | `LR_ELIGIBILITY_THRESHOLD = 20` in batch-eligibility.ts. `eligible` flips true only when server-side attempt count reaches 20. Submit button also gated by `answeredCount >= 20 && step === 1`. |
| 3 | Eligibility RC | **PASS** | `RC_ELIGIBILITY_THRESHOLD_PASSAGES = 3`. Eligible only when unique `snapshotPassageId` count >= 3 (server-side). Submit button gated by `completedPassageCount >= 3 && step === 1`. |

## B) Session UX and Navigation Guards

| # | Item | Status | Notes |
|---|------|--------|-------|
| 4 | Nav-lock route guard (direct URL) | **PASS** | `ActiveSessionGuard` checks `GET /api/session/active` on every non-session route mount. Shows blocking modal with "Resume Session" / "End Session". `useSessionGuard` provides `useBlocker` + `beforeunload` with `e.returnValue=''`. `isFinishing` flag bypasses guards during intentional exit. |
| 5 | Reflection word counter live update | **PASS** | `countWords()` runs on every keystroke via `onChange` binding. Trims whitespace, filters empty strings. Live count displayed inline. |
| 6 | Answer choice text not in DOM before Reveal | **PASS** | Pre-reveal renders blank skeleton `<div>` elements (no letters, no text). Answer text only rendered after `step >= 2`. |

## C) Tables, History, Profile and Loading States

| # | Item | Status | Notes |
|---|------|--------|-------|
| 7 | Sticky headers (Review Tracker) | **PASS** | `<thead className="sticky top-0 z-10">` with `bg-[#0c0f16]` on each `<th>`. Parent has `overflow-x-auto overflow-y-auto`. |
| 7 | Sticky headers (Section History) | **PASS** | Same pattern applied to Session History table. |
| 8 | Loader on Tracker page | **PASS** | Loading skeleton renders while fetching — no blank screen. |
| 9 | Section History timer HH:MM:SS | **PASS** | `formatTime()` computes hours/mins/secs, zero-padded, capped at 59 for mins/secs. |
| 10 | Profile "Member since" | **PASS** | Displays `createdAt` formatted as "Month Year" (e.g., "February 2026"). Hidden entirely when `createdAt` is missing — no "N/A". |
| 11 | Delete profile | **PASS** | `DELETE /api/profile` calls `prisma.user.delete`, returns success. Frontend shows confirmation dialog, redirects to landing page after deletion. |
| 12 | Dashboard hydration flicker | **PASS** | All metrics gated on `loading` state with pulse skeleton placeholders. No transient incorrect values. |
| 13 | Shell Game variant grouping | **PASS** | `groupPatterns()` in InsightsPage strips parenthetical suffixes, merges occurrences, combines question types, elevates severity. Variants collapsed into one card. |

## D) PostHog Analytics (Implementation Proof)

| # | Item | Status | Notes |
|---|------|--------|-------|
| 14 | Global properties on key events | **PASS** | `getGlobalProperties()` returns `{ pilot_cohort, app_version, env }`. `captureEvent` merges these into every event. `user_id` passed explicitly as `distinctId`. Present on all key events. |
| 15 | insights_generated server event | **PASS** | Fired in `generatePatternReport` and `generateAndCacheInsights` after DB persist. Includes `pattern_count`, `trap_tag_count`, `batchId`. |
| 16 | Batch stitching fields everywhere | **PASS** | `batchId`, `batch_number`, `section_type` present on `batch_started`, `batch_completed`, `insights_generated`, `insights_viewed`. |
| 17 | batch_number never null | **PARTIAL** | `batchNumber` read from DB via `prisma.batch.findUnique`. Warning logged if null, but value CAN technically be null if DB record is malformed. Not strictly guaranteed non-null. |
| 18 | AI telemetry linked to batch/attempt | **PASS** | `setAiLogContext` called with `batchId`/`attemptId` at all 5 call sites. PostHog events and `AiCallLog.create` both include these fields. |
| 19 | app_version consistent | **PASS** | Backend reads from `package.json` at startup. Frontend `insights_viewed` no longer sets its own version. All server events use same source of truth. |
| 20 | Dashboards created | **PARTIAL** | 3 dashboard definitions exist in `scripts/create-posthog-dashboards.ts` (Cohort Scorecard, Batch Performance, AI Reliability). Script outputs JSON for manual import. However: no "Pilot export view" saved view is created, and no default `pilot_cohort = pilot_1` filter is applied to dashboards. |

## E) Insights and Pattern Mining Pipeline Persistence

| # | Item | Status | Notes |
|---|------|--------|-------|
| 21 | Insight storage exists | **PASS** | Batch model has `insightsGenerated Boolean`, `patternReportOutput Json?`, `insightCardsOutput Json?`. |
| 22 | /pattern-mine runs once per submitted batch | **PASS** | Called once from session-complete block after REI calculation. `insightsGenerated` flag prevents re-generation. |
| 23 | Miner output persisted and linked | **PASS** | `prisma.batch.update` stores patterns + trapTags as JSON on Batch record, linked by batchId. |
| 24 | Batch.insightsGenerated flips true | **PASS** | Set to `true` in both `generatePatternReport` and `generateAndCacheInsights` after DB persist. |
| 25 | AiCallLog batch linkage non-null | **PASS** | Fixed: `prisma.aiCallLog.create` now includes `batchId` and `attemptId` from log context in both success and failure paths. |
| 26 | Attempt tags saved | **PASS** | `reflectionTags` and `wrongChoiceTags` computed and persisted directly in `prisma.sessionQuestion.update` during reflection submission. Also backfilled in session-complete and analyze-session handlers. |

---

## Summary

| Result | Count | Items |
|--------|-------|-------|
| **PASS** | 24 | 1, 2, 3 (LR+RC), 4, 5, 6, 7 (both), 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 21, 22, 23, 24, 25, 26 |
| **PARTIAL** | 2 | 17 (batch_number can be null if DB malformed), 20 (dashboards defined but no saved view or default filter) |
| **FAIL** | 0 | — |

### Remaining Work for Full PASS on #17 and #20

**#17 — batch_number never null:**
- The `batchNumber` field is set during batch creation via `getOrCreateOpenBatch`. If the DB record somehow has a null value, the event fires with `batch_number: null` and a warning is logged. To guarantee non-null, a fallback assignment (e.g., counting existing batches + 1) could be added at the event emission point.

**#20 — Dashboards + Pilot export view:**
- The 3 dashboard JSON definitions exist and the script runs. To fully pass: (a) add a `pilot_cohort = pilot_1` default filter to each dashboard definition, and (b) add a 4th "Pilot export view" saved view definition to the script.
