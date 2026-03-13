# LSAT Mindframe

## Overview

LSAT Mindframe is a meta-cognitive study tool for LSAT preparation. It provides practice sessions for Logical Reasoning (LR) and Reading Comprehension (RC) sections, with AI-powered feedback, error pattern analysis, and a custom scoring metric called REI (Reflective Error Index). The app uses a "batch" system where users complete sets of questions, receive AI-generated insight cards and pattern reports, and track their progress over time.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend
- **Framework**: React with TypeScript, using Vite as the build tool
- **Routing**: React Router (createBrowserRouter) with protected routes
- **State Management**: TanStack React Query for server state; React Context for auth
- **UI Components**: shadcn/ui (new-york style) with Radix UI primitives, Tailwind CSS v4 (using `@import "tailwindcss"` syntax with `@theme` block)
- **Styling**: Dark theme with custom CSS variables defined in `client/src/index.css`. Inter font for body, JetBrains Mono for monospace elements
- **HTTP Client**: Axios (via `client/src/lib/api.ts`) with interceptors for auth token injection. There's also a `queryClient.ts` with fetch-based helpers
- **Key client paths**: `client/src/features/` contains feature-based modules (auth, dashboard, practice, review, insights, profile). `client/src/components/` has shared UI components

### Backend
- **Runtime**: Node.js with Express, using TypeScript compiled via tsx (dev) and esbuild (production)
- **API Structure**: RESTful API routes defined in `server/routes.ts`, served under `/api/*`
- **AI Service**: Uses Alibaba's DashScope API (Qwen model) via `server/ai-service.ts` for generating inline insights, error tags, and pattern insights
- **Trap Tag System**: Deterministic taxonomy-based tagging via `server/trap-tag-service.ts`. Uses Core-24 taxonomy (`LR_CORE_*` IDs) with 24 families. `CORE24_SIGNAL_MAP` defines keyword patterns per family; `LEGACY_TO_CORE24` maps old IDs. `VALID_CORE24_IDS` set enforces policy guard. `extractTrapTagsForChoice` runs a 3-stage scan: Stage 1 = selected choice explanation only; Stage 1.5 = fullExplanation alone (new); Stage 2 = ALL wrong-choice texts + selectedChoiceText + fullExplanation combined. Stage 1.5 was added to guarantee tags for incorrect answers even when choice-level explanations yield no Core-24 signals. Integer-based confidence calculation avoids floating-point threshold issues. Legacy `trap_tags_v1.json` taxonomy is fallback if Core-24 scan yields no results
- **REI Engine**: Custom scoring engine (`server/services/rei-engine.ts`) that calculates a 0-100 Reflective Error Index based on tag weights, confidence multipliers, difficulty moderators, and trap answer detection
- **Batch System**: Users complete batches of questions (20 for LR, 3 passages for RC). Batch eligibility is checked before REI calculation (`server/services/batch-eligibility.ts`). Idempotency guards: `activeMiningBatchIds` in-memory Set for session-complete sync block; `isMining` DB boolean field (atomic `updateMany` claim) in `generateAndCacheInsights` for distributed pattern-mine lock. `getOrCreateOpenBatch` no longer closes full batches (that caused reiScore=NULL bug) — batch close is exclusively owned by session:complete handler which writes all fields atomically in one `prisma.batch.update`: reiScore, reiVersion='v1.1', taxonomyVersion='1.0', status='CLOSED', closedAt, eligibleToSubmit=false. Safety guard aborts close if reiScore===null
- **Pattern Mining**: Aggregates error patterns across batches and generates AI-powered reports (`server/services/pattern-mine.ts`). Output shape is Taxonomy v1 aligned: each pattern and trapTag includes `coreTagId`, `tagName`, `severityLabel`, `count`, `sectionType`, `taxonomyVersion='1.0'`, `policyVersion='1.0'` alongside legacy `errorTag`/`severity`/`occurrences` fields for backward compat. PostHog `insights_generated` event includes `taxonomyVersion` and `policyVersion`. `batch_started` and `batch_completed` events also carry `taxonomyVersion`/`policyVersion`
- **Reflection 2 Target**: Computed server-side in `computeReflection2Target()` during answer submission. For wrong answers → correctAnswer; for correct answers → bestTrapAnswer (excluding selectedAnswer). Stored as `reflection2Target` on SessionQuestion; frontend reads from API response
- **Session Resume & Guard System**: Full session lifecycle management:
  - `GET /api/session/active` returns `completedQuestionCount` and `completedPassageCount`. `ActiveSessionGuard` (wraps all protected routes) checks once on mount; shows a loading overlay while checking, then a modal with Resume/End Session options if an active session is found
  - `POST /api/session/start` supports `forceNew?: boolean`. Without forceNew: same-type in_progress sessions are resumed (returned with `resumed: true`). With forceNew or when switching section types: the existing session is marked `abandoned` before creating a new one
  - `POST /api/session/:id/abandon` marks a session as `abandoned` (used by ActiveSessionGuard "End Session" button — does NOT trigger REI/batch close, unlike `/complete`)
  - `useActiveSession` hook (`client/src/hooks/useActiveSession.ts`): checks once on mount for an in_progress session. Used by DashboardPage to swap "Continue the Repair Cycle" → "Resume Practice" button that deep-links directly into the session
  - `useSessionGuard` hook: attaches `beforeunload` handler (triggers browser's built-in Leave Site dialog on URL-bar navigation / tab close) and React Router `useBlocker` (intercepts in-app navigations via browser back/forward while session is active)

### Database
- **Primary ORM**: Prisma (`@prisma/client`) connected to a Supabase-hosted PostgreSQL database via `DIRECT_URL`
- **Schema location**: Prisma schema is the source of truth (referenced in `server/db.ts`). The `shared/schema.ts` file re-exports Prisma types
- **Note on Drizzle**: There is a `drizzle.config.ts` file configured for PostgreSQL, but the application primarily uses Prisma for all database operations. The Drizzle config exists but is not the active ORM
- **Connection**: `server/db.ts` creates a singleton PrismaClient, validates the connection is to Supabase, and applies lightweight runtime migrations on startup
- **Runtime migrations in db.ts**: `firstBatchInsightsViewed` (User), `reflection2Target` (SessionQuestion), `taxonomyVersion` (SessionQuestion — ADD COLUMN IF NOT EXISTS + SET DEFAULT '1.0' + backfill UPDATE). `taxonomyVersion` is also defined in the `SessionQuestion` Prisma schema model. The `sessionQuestion.create()` calls do NOT pass `taxonomyVersion` explicitly — the DB default handles it (safe for older deployed bundles).
- **Key models**: User, Session, Batch, Attempt (SessionQuestion), Reflection, ErrorPattern, ReviewItem, LRQuestion, RCPassage, RCQuestion

### Authentication
- **Provider**: Supabase Auth (email/password)
- **Client-side**: Supabase JS client initialized lazily via `/api/config/supabase` endpoint to avoid exposing keys in client bundle. Auth state managed via `AuthContext`
- **Server-side**: JWT tokens validated using Supabase service role key. Express middleware extracts user from Authorization header
- **Token flow**: Client reads access token from Supabase's localStorage key (`sb-{projectId}-auth-token`) and attaches it to API requests via Axios interceptor

### Question Content
- LSAT questions stored in JSON files under `System Questions Files/` (LR and RC batches, plus metadata)
- Seeded into PostgreSQL via scripts in `server/scripts/` and `server/seed.ts`
- Questions include stimuli, answer choices, correct answers, explanations, choice-level explanations, difficulty bars, best trap answers, and question type classifications
- **Hydration script** (`scripts/hydrate-questions.ts`): Bulk-populates `explanation`, `choiceExplanations`, `bestTrapAnswers`, `percentCorrect`, `difficultyBars`, and `answerPopularity` from batch JSONs (LRbatch1/2, RCbatch1/2) and metadata JSON. Matches via PrepTest + section_number (Roman→Int) + question_number. Uses bulk SQL UPDATE with VALUES for performance. 1551/1557 questions hydrated (6 DEV questions skipped)
- **Post-hydration audit** (`scripts/full-session-audit.ts`): Runs a 20-question session (10 incorrect / 10 correct) verifying metadata connectivity (choiceExplanations, bestTrapAnswers, difficultyBars, answerPopularity NOT NULL), R2 target logic (incorrect→correctAnswer, correct→bestTrapAnswers), tag miner signal check (choice-specific vs fallback), and generates CSV + HTML evidence report with Peer Popularity bar charts and Difficulty indicator dots. CSV columns: Best_Trap_Matches_Metadata, Explanations_Present, Mapped_Core_Tags, Popularity_Loaded, Tag_Signal_Source

### Build & Deployment
- **Dev**: `tsx server/index.ts` with Vite dev server middleware (HMR)
- **Production**: Vite builds client to `dist/public/`, esbuild bundles server to `dist/index.cjs`
- **Static serving**: Production serves built client files via `server/static.ts`

## External Dependencies

### Supabase
- **Purpose**: Authentication (Supabase Auth) and PostgreSQL database hosting
- **Config**: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DIRECT_URL` (direct Postgres connection string)
- **Usage**: Client-side auth flows, server-side JWT verification, all database operations via Prisma

### DashScope (Alibaba Cloud AI)
- **Purpose**: AI-powered text generation for insight cards, error tag generation, and pattern analysis
- **Config**: `DASHSCOPE_API_KEY`
- **Endpoint**: `https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/text-generation/generation`
- **Usage**: Called from `server/ai-service.ts` for generating feedback on wrong answers and pattern reports

### PostHog
- **Purpose**: Product analytics and event tracking
- **Config**: `POSTHOG_API_KEY`, `POSTHOG_HOST`, `VITE_PUBLIC_POSTHOG_KEY`, `VITE_PUBLIC_POSTHOG_HOST`
- **Usage**: Client-side via `posthog-js` (page views, user identification), server-side via `posthog-node` (batch completion events, AI request metrics). Includes pilot cohort tagging
- **Events emitted**: `batch_started`, `batch_completed` (with user_id, batchId, batch_number, section_type), `insights_generated` (from pattern-mine after DB save), `insights_viewed` (client-side with batchContext), `ai_request_sent/succeeded/failed/retry` (with batchId/attemptId), `first_batch_insights_viewed`
- **App version**: Read from `package.json` on backend (`posthog-service.ts`); frontend reads `app_version` from `/api/insights/patterns` batchContext response (synced from backend `getAppVersion()`). Also exposed via `/api/config/supabase` `appVersion` field
- **AI telemetry context**: `AiLogContext` in `ai-service.ts` includes userId, endpoint, optional batchId and attemptId for full funnel stitching
- **Dashboard definitions**: `scripts/create-posthog-dashboards.ts` outputs JSON for 3 pilot dashboards (Cohort Scorecard, Batch Performance, AI Reliability)
- **Dev mode**: Events buffered in-memory for debugging; skips remote sending if API key not configured

### NPM Libraries (Notable)
- `zod` — Runtime schema validation
- `express-rate-limit` — API rate limiting
- `dompurify` — HTML sanitization for rendering question content
- `class-variance-authority` — Component variant styling
- `date-fns` — Date utilities