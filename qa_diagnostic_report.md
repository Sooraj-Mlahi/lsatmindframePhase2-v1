# QA Diagnostic Report — 20-Point Feedback Mapping

## A) Ship-Blocking Logic and Determinism

### Issue 1: Reflection 2 target-selection logic not implemented correctly
**Problem**: Reflection 2 sometimes asks "Why didn't you select [X]?" where X = the user's own selected answer.
**Root cause**: In `LRPracticeSession.tsx` (lines 657–665), the Reflection 2 label uses `question.bestTrapAnswers[0]` when available — but there is **no guard** checking that this value differs from `selectedAnswer`. When `bestTrapAnswers[0]` happens to equal the user's selected answer, it produces a self-contradictory prompt. The fallback logic (lines 661–665) for when bestTrapAnswers is absent also has a bug: the correct-answer branch and incorrect-answer branch are **identical** — both show `answerResult.correctAnswer` regardless of correctness, which means when the user answers correctly, it asks "Why didn't you select the correct answer?" (the one they already picked).
**Files to modify**:
- `client/src/features/practice/LRPracticeSession.tsx` — lines 657–665 (Reflection 2 label rendering) and lines 360–379 (`getBestTrapAnswer()` helper)
- `client/src/features/practice/RCPracticeSession.tsx` — same Reflection 2 pattern exists here (parallel file)

---

### Issue 2: Insights regenerate on each page load (determinism break)
**Problem**: Insight card body text changes on each Insights page reload for the same closed batch.
**Root cause**: The `/api/insights/patterns` route in `server/routes.ts` (lines 1772–1834) calls `generatePatternInsight()` via AI **on every request** — it never reads from a persisted cache. The `pattern-mine.ts` service (lines 48–56) does persist `insightCardsOutput` to the Batch record, but `/api/insights/patterns` ignores this and regenerates fresh AI text every time.
**Files to modify**:
- `server/routes.ts` — `/api/insights/patterns` handler (lines 1647–1887): add read-from-DB-first logic
- `server/services/pattern-mine.ts` — ensure `generatePatternReport()` persists full insight card content (description, explanation, whyThisHappens, lsatExploitation, prescription) not just placeholder strings
- Possibly add a new DB model or extend `ErrorPattern` / `Batch` schema in `prisma/schema.prisma` to store per-pattern AI insight data

---

### Issue 3: Batch eligibility off-by-one (LR and RC)
**Problem**: LR Submit becomes available after 19 questions instead of 20. RC eligibility may also be premature.
**Root cause**: In `LRPracticeSession.tsx` (line 55), `MIN_QUESTIONS_FOR_ANALYSIS = 20`, and the Submit button appears when `questionCount >= MIN_QUESTIONS_FOR_ANALYSIS` (line 399). However, `questionCount` is incremented in `loadNextQuestion()` (line 179) when the **next** question loads, not when an answer is persisted. So after completing Q19 and loading Q20, `questionCount = 20` and Submit appears — but only 19 answers are persisted.  
In `RCPracticeSession.tsx` (line 58), `MIN_PASSAGES_FOR_ANALYSIS = 4` — but the spec says 3 passages. Separate discrepancy.  
Backend: `server/services/batch-eligibility.ts` uses persisted `attempts.length` (correct), but the frontend shows Submit based on **client-side** `questionCount` which is ahead by one.
**Files to modify**:
- `client/src/features/practice/LRPracticeSession.tsx` — line 55 (`MIN_QUESTIONS_FOR_ANALYSIS`) and line 179 (increment timing vs. persistence)
- `client/src/features/practice/RCPracticeSession.tsx` — line 58 (`MIN_PASSAGES_FOR_ANALYSIS`) and passage count increment timing
- `server/services/batch-eligibility.ts` — verify threshold constants (lines 4–5) match spec exactly

---

## B) Session UX and Navigation Integrity

### Issue 4: Nav-lock bypass via direct URL entry
**Problem**: During an active session, the user can navigate away by typing a URL in the browser bar.
**Root cause**: There is **no route guard** implementation anywhere in the codebase. Searched for `sessionInProgress`, `beforeunload`, `block.*nav`, `route.*guard` — no matches found. The `App.tsx` router uses `createBrowserRouter` with `ProtectedRoute` (auth-only), but no session-lock guard.
**Files to modify**:
- `client/src/App.tsx` — add a route guard wrapper or `useBlocker()` / `useBeforeUnload()` from react-router
- `client/src/features/practice/LRPracticeSession.tsx` — expose session-in-progress state
- `client/src/features/practice/RCPracticeSession.tsx` — same
- Possibly create a new context or hook (e.g., `client/src/contexts/SessionContext.tsx` or `client/src/hooks/useSessionGuard.ts`)

---

### Issue 5: Word counter does not update live in reflection boxes
**Problem**: After validation error, word counter shows "0 words" until the user presses Next.
**Root cause**: In both `LRPracticeSession.tsx` and `RCPracticeSession.tsx`, the `countWords()` function (line 59) exists but is **only called inside `handleNextReflection()`** (line 247) and `handleSubmitReflection()` (line 272) — i.e., on button clicks. There is no live word count display rendered in the JSX that recomputes on every keystroke.
**Files to modify**:
- `client/src/features/practice/LRPracticeSession.tsx` — add a live word count display element near the textarea, computed from current `reflection1` / `reflection2` state
- `client/src/features/practice/RCPracticeSession.tsx` — same

---

### Issue 6: Answer choices visible in DOM before "Reveal Answer Choices"
**Problem**: Answer choice text is present in the DOM before clicking Reveal, accessible via inspection.
**Root cause**: In `LRPracticeSession.tsx` (lines 473–506), the answer choices are always rendered in the DOM. When `step < 2`, they are merely **styled** with `opacity-30 pointer-events-none filter blur-[2px]` (line 476) — the text is still in the HTML and can be read via DevTools.  
Same pattern exists in `RCPracticeSession.tsx`.
**Files to modify**:
- `client/src/features/practice/LRPracticeSession.tsx` — lines 473–506: conditionally render answer choice text only when `step >= 2`; show placeholder labels before reveal
- `client/src/features/practice/RCPracticeSession.tsx` — same pattern

---

## C) Review Tracker, History and Profile UX

### Issue 7: Sticky headers missing on Review Tracker and Section History tables
**Problem**: Table headers scroll out of view.
**Root cause**: In `ReviewTrackerPage.tsx`, the Review Items table `<thead>` (line 363) already has `sticky top-0 bg-[#0c0f16] z-10` — so it may be partially implemented. However, the Section History table (starting around line 527) does **not** have sticky headers. The parent container's overflow settings may also prevent `sticky` from working correctly (the `overflow-x-auto` wrapper at line 361 can break sticky positioning).
**Files to modify**:
- `client/src/features/review/ReviewTrackerPage.tsx` — Section History table `<thead>` (add sticky), and fix parent container overflow to support sticky headers on both tables

---

### Issue 8: Tracker blank screen without loader
**Problem**: Review Tracker briefly shows blank before content loads.
**Root cause**: In `ReviewTrackerPage.tsx`, the loading state (lines 313–319) only shows a spinner when `loading === true`. However, the component initially renders the outer shell (tabs, header) before the `useEffect` fetch kicks in. There may be a brief window where `loading` is `true` but the spinner is not covering the full viewport, creating a flash.
**Files to modify**:
- `client/src/features/review/ReviewTrackerPage.tsx` — ensure the loading spinner covers the full content area immediately on mount

---

### Issue 9: Section History timer format needs hours
**Problem**: Duration display shows only MM:SS; minutes can exceed 59.
**Root cause**: In `ReviewTrackerPage.tsx`, the `formatTime()` function (lines 231–235) calculates `mins = Math.floor(seconds / 60)` and `secs = seconds % 60` — it never extracts hours. A 2-hour session would show `120:00` instead of `2:00:00`.
**Files to modify**:
- `client/src/features/review/ReviewTrackerPage.tsx` — `formatTime()` function (line 231)
- `client/src/features/dashboard/DashboardPage.tsx` — check if it also displays duration (it does reference `timeSpent` in session history but currently doesn't render it)

---

### Issue 10: Profile "Member since" shows N/A
**Problem**: "Member Since" in profile shows "N/A".
**Root cause**: In `UserProfilePage.tsx` (lines 273–276), it displays `profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : "N/A"`. The `createdAt` field **is** returned from the backend (`server/routes.ts` line 214, GET `/api/profile`). The issue is likely that when a user is auto-created (line 221–237), the `createdAt` is set by Prisma's `@default(now())` — but it may not be included in the `select` clause of the auto-create branch. Looking at lines 229–236: the `create` path does include `createdAt: true` in `select`. So the issue may be that the user was created before `createdAt` existed in the schema, or the `firstBatchInsightsViewed` select omission on line 215 doesn't include it in the create path (line 235 lacks `firstBatchInsightsViewed`). This needs debugging.
**Files to modify**:
- `client/src/features/profile/UserProfilePage.tsx` — line 274 (display logic)
- `server/routes.ts` — GET `/api/profile` handler (lines 200–245) — ensure `createdAt` is always returned, including in the `create` fallback

---

### Issue 11: Delete profile not working
**Problem**: Delete Account button does nothing.
**Root cause**: In `UserProfilePage.tsx` (line 286–288), the Delete Account button has **no `onClick` handler**. It's a static `<button>` with styling but no functionality wired up. There is also **no backend route** for profile/account deletion in `server/routes.ts`.
**Files to modify**:
- `client/src/features/profile/UserProfilePage.tsx` — add `onClick` handler with confirmation dialog
- `server/routes.ts` — add `DELETE /api/profile` route
- `client/src/lib/api.ts` — add `deleteProfile()` API function
- `client/src/contexts/AuthContext.tsx` — handle post-deletion cleanup (sign out, clear state)

---

### Issue 12: Initial hydration flicker on dashboard metrics
**Problem**: Metrics briefly show incorrect values, then correct.
**Root cause**: In `DashboardPage.tsx`, the metrics are rendered with fallback defaults. Lines 95–98 show REI with `"—"` during loading, which is fine. But lines 108–112 render `CircularMetric` components with hardcoded `?? 50` fallback values even while `loading` is `true`. This means before data arrives, the circles show 50% for all metrics, then snap to real values.
**Files to modify**:
- `client/src/features/dashboard/DashboardPage.tsx` — lines 107–113 and lines 121–148: show skeletons or suppress rendering while `loading === true`

---

### Issue 13: Duplicate "Shell Game" naming variants
**Problem**: "Shell Game" and "Shell Game (concept substitution)" appear as separate insight cards.
**Root cause**: In `server/routes.ts` (lines 1697–1752) and `server/ai-service.ts`, the error tag grouping in `/api/insights/patterns` uses exact `errorTag` string matching (`patternMap.get(q.errorTag)`). Since AI-generated error tags include variant suffixes like "(concept substitution)", these are treated as separate patterns. There is no normalization or grouping logic.
**Files to modify**:
- `server/routes.ts` — `/api/insights/patterns` handler (around lines 1697–1752): add tag normalization/grouping logic
- `client/src/features/insights/InsightsPage.tsx` — if grouping is done client-side, merge cards with shared base names

---

## D) PostHog Analytics Fixes

### Issue 14: Missing user_id on all key events
**Problem**: `user_id` is missing from batch, insights, and AI events.
**Root cause**: In `server/services/posthog-service.ts`, the `captureEvent()` function (line 40) passes `distinctId` as the first-class identifier, but never adds `user_id` as an explicit property. On the backend, `captureEvent('batch_started', userId, {...})` uses the real auth user ID as `distinctId` (good), but `user_id` is not in the properties payload. On the frontend, `PostHogProvider.tsx` (line 21) correctly calls `posthog.identify(user.id, ...)`, so frontend events get the auth ID as distinct_id. But explicit `user_id` property is still missing.
**Files to modify**:
- `server/services/posthog-service.ts` — `captureEvent()` (line 40): add `user_id: distinctId` to `mergedProperties`
- `client/src/features/insights/InsightsPage.tsx` — `posthog.capture('insights_viewed', ...)` (line 39): add `user_id` property

---

### Issue 15: `insights_generated` server event not implemented
**Problem**: No `insights_generated` event is fired from the backend.
**Root cause**: In `server/services/pattern-mine.ts`, the `generatePatternReport()` function (lines 47–56) persists insight data to the DB but never calls `captureEvent('insights_generated', ...)`. The `server/routes.ts` `/api/insights/patterns` handler also doesn't emit this event.
**Files to modify**:
- `server/services/pattern-mine.ts` — add `captureEvent('insights_generated', ...)` after line 56
- Or `server/routes.ts` — add the event capture in the batch-close / pattern-mine flow

---

### Issue 16: Batch stitching incomplete (cannot join funnels)
**Problem**: `insights_viewed` missing `batchId`, `batch_number`, `section_type`. Batch events missing `section_type`.
**Root cause**: In `InsightsPage.tsx` (lines 39–45), the `insights_viewed` event only includes `pattern_count`, `trap_tag_count`, `pilot_cohort`, `app_version`, `env` — no batch metadata. The frontend `getErrorPatterns()` API call doesn't return batch context. On the backend, `batch_started` event (routes.ts line 163) includes `batchId` and `batch_number` but not `section_type`.
**Files to modify**:
- `client/src/features/insights/InsightsPage.tsx` — `posthog.capture('insights_viewed', ...)`: add batch metadata
- `client/src/lib/api.ts` — `getErrorPatterns()`: either pass batch context or have API return it
- `server/routes.ts` — `batch_started` event (line 163): add `section_type`
- `server/routes.ts` — `batch_completed` event: add `section_type`

---

### Issue 17: `batch_number` inconsistent, sometimes null
**Problem**: Some `batch_completed` events have `batch_number = null`.
**Root cause**: In `server/routes.ts`, the `batch_completed` / `batch_submitted` events are fired at session completion (around lines 700+). The `batch_number` is resolved from the batch record, but if the batch lookup fails or returns before `batchNumber` is populated, it could be null. Need to trace the session-complete handler (line 680+) to see where `batch_number` is captured.
**Files to modify**:
- `server/routes.ts` — session complete handler (line 680+): ensure `batch.batchNumber` is always resolved before event capture

---

### Issue 18: AI telemetry not linked to batch or attempt
**Problem**: `ai_request_sent` and `ai_request_succeeded` lack `batchId` or `attemptId`.
**Root cause**: In `server/ai-service.ts`, AI telemetry events are emitted with `endpoint` context (via `setAiLogContext`) but no `batchId` or `attemptId`. The `AiLogContext` interface (lines 9–12) only has `userId` and `endpoint` — no attempt/batch fields.
**Files to modify**:
- `server/ai-service.ts` — `AiLogContext` interface (line 9): add `batchId?`, `attemptId?`
- `server/ai-service.ts` — `setAiLogContext()` calls: pass batch/attempt context
- `server/routes.ts` — all places that call `setAiLogContext()`: include batch/attempt IDs from the current request context

---

### Issue 19: `app_version` inconsistency between frontend and backend
**Problem**: Backend shows `0.2.0`, frontend shows `1.0.0`.
**Root cause**: Backend: `server/services/posthog-service.ts` line 10 hardcodes `APP_VERSION = '0.2.0'`. Frontend: `InsightsPage.tsx` line 43 uses `import.meta.env.VITE_APP_VERSION || '1.0.0'` — and `VITE_APP_VERSION` is not set, so it defaults to `1.0.0`.
**Files to modify**:
- `server/services/posthog-service.ts` — line 10: read version from a shared source (e.g., `package.json`)
- `client/src/features/insights/InsightsPage.tsx` — line 43: use the same shared source
- `package.json` — use `version` field as single source of truth
- Possibly `vite.config.ts` — inject version via `define` at build time

---

### Issue 20: Required PostHog dashboards not built
**Problem**: Three pilot dashboards and a saved view are missing from PostHog.
**Root cause**: A script exists at `scripts/create-posthog-dashboards.ts` but the dashboards have not been created in the PostHog instance.
**Files involved** (no code changes — operational task):
- `scripts/create-posthog-dashboards.ts` — existing script to create dashboards
- PostHog dashboard UI — manual creation via PostHog web interface or API
- This is a **PostHog configuration** task, not a code change

---

## Summary: Files Affected Per Category

| Category | Primary Files |
|----------|--------------|
| **A: Logic/Determinism** | `LRPracticeSession.tsx`, `RCPracticeSession.tsx`, `server/routes.ts` (`/api/insights/patterns`), `server/services/pattern-mine.ts`, `server/services/batch-eligibility.ts` |
| **B: Session UX** | `App.tsx`, `LRPracticeSession.tsx`, `RCPracticeSession.tsx` |
| **C: Review/Profile UX** | `ReviewTrackerPage.tsx`, `DashboardPage.tsx`, `UserProfilePage.tsx`, `InsightsPage.tsx`, `server/routes.ts` |
| **D: PostHog** | `server/services/posthog-service.ts`, `server/ai-service.ts`, `server/routes.ts`, `server/services/pattern-mine.ts`, `InsightsPage.tsx`, `PostHogProvider.tsx`, `scripts/create-posthog-dashboards.ts` |

### Most-Touched Files (by issue count)
1. `client/src/features/practice/LRPracticeSession.tsx` — Issues 1, 3, 4, 5, 6
2. `client/src/features/practice/RCPracticeSession.tsx` — Issues 1, 3, 4, 5, 6
3. `server/routes.ts` — Issues 2, 3, 10, 13, 16, 17
4. `server/services/posthog-service.ts` — Issues 14, 18, 19
5. `client/src/features/insights/InsightsPage.tsx` — Issues 2, 13, 16, 19
6. `client/src/features/review/ReviewTrackerPage.tsx` — Issues 7, 8, 9
7. `client/src/features/profile/UserProfilePage.tsx` — Issues 10, 11
8. `client/src/features/dashboard/DashboardPage.tsx` — Issues 9, 12
9. `server/ai-service.ts` — Issues 13, 18
10. `server/services/pattern-mine.ts` — Issues 2, 15
