import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { prisma } from "./db";
import { z } from "zod";
import { extractTrapTags, extractTrapTagsForChoice, getDisplayName, type ChoiceExplanations, type TrapTagResult } from './trap-tag-service';
import { generateInlineInsight, generateErrorTag, generatePatternInsight, setAiLogContext, clearAiLogContext } from './ai-service';
import { calculateREI, selectAcceptedTags, getREISettingsSnapshot } from './services/rei-engine';
import { checkBatchEligibility, updateBatchEligibility, getEligibilityStatus } from './services/batch-eligibility';
import { generatePatternReport, generateAndCacheInsights } from './services/pattern-mine';
import { captureEvent, getAppVersion } from './services/posthog-service';
// Define constraints 
const TAG_WEIGHTS_CONST: Record<string, number> = {
  'LR_CORE_FIDELITY_REVERSAL': 5,
  'LR_CORE_LOGIC_CONDITIONAL_CHAIN': 5,
  'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY': 5,
  'LR_CORE_CAUSAL_CORRELATION': 5,

  'LR_CORE_SCOPE_OUT_OF_SCOPE': 4,
  'LR_CORE_FIDELITY_DISTORTION': 4,
  'LR_CORE_CAUSAL_ALTERNATIVE': 4,
  'LR_CORE_CAUSAL_REVERSE': 4,
  'LR_CORE_ROLE_GENERALIZATION_SAMPLE': 4,
  'LR_CORE_LOGIC_FALSE_CHOICE': 4,
  'LR_CORE_LOGIC_QUANTIFIERS_SCOPE': 4,
  'LR_CORE_ROLE_COMPARISON_BASELINE': 4,
  'LR_CORE_ROLE_PREMISE_CONCLUSION': 4,

  'LR_CORE_SCOPE_WRONG_FOCUS': 3,
  'LR_CORE_SCOPE_TOO_NARROW': 3,
  'LR_CORE_SCOPE_TOO_BROAD': 3,
  'LR_CORE_FIDELITY_TOO_STRONG': 3,
  'LR_CORE_FIDELITY_TOO_WEAK': 3,
  'LR_CORE_CAUSAL_MECHANISM': 3,
  'LR_CORE_ROLE_SUPPORT_MISMATCH': 3,
  'LR_CORE_TASK_IMPACT_MISFIT': 3,
  'LR_CORE_TASK_ASSUMPTION_MISFIT': 3,
  'LR_CORE_TASK_PRINCIPLE_ERROR': 3,
  'LR_CORE_TASK_METHOD_FLAW_ERROR': 3,

  'reverses_logic': 5,
  'formal_logic_backward': 5,
  'confuses_necessity_sufficiency': 5,
  'causation_vs_correlation': 5,
  'out_of_scope': 4,
  'distortion': 4,
  'too_strong': 3,
  'too_weak_vague': 3,
  'misreads_quantifier': 4,
  'normative_jump': 3,
};
import { createClient } from "@supabase/supabase-js";

// Supabase client for server-side auth verification (uses service role key)
const supabase = createClient(
  process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || ''
);

// Extend Express Request to include authenticated user
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userEmail?: string;
    }
  }
}

// Auth middleware - extracts and verifies Supabase JWT
async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const testUserHeader = req.headers['x-test-user'];

  // TEST AUTH BYPASS
  if (testUserHeader && typeof testUserHeader === 'string') {
    req.userId = testUserHeader;
    req.userEmail = `test-${testUserHeader}@example.com`;
    return next();
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // No auth header - check for userId in body for backwards compatibility
    return next();
  }

  const token = authHeader.substring(7);

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      console.warn('Invalid auth token:', error?.message);
      return next();
    }

    req.userId = user.id;
    req.userEmail = user.email;
  } catch (error) {
    console.error('Auth verification error:', error);
  }

  next();
}

// Request validation schemas - now userId is optional (derived from auth)
const startSessionSchema = z.object({
  userId: z.string().uuid().optional(),
  sessionType: z.enum(["LR", "RC"]),
  forceNew: z.boolean().optional(),
});

const submitAnswerSchema = z.object({
  sessionId: z.string().uuid(),
  questionId: z.string().uuid(),
  questionType: z.enum(["LR", "RC"]),
  prediction: z.string().optional(),
  selectedAnswer: z.string(),
  confidence: z.number().min(1).max(5),
  timeSpent: z.number().min(0),
});

const submitReflectionSchema = z.object({
  sessionQuestionId: z.string().uuid(),
  whyWrongAppealed: z.string(),
  whyRightDidntAppeal: z.string().optional(),
  actionToTake: z.string(),
});

const BATCH_SIZE = 20;

async function getOrCreateOpenBatch(userId: string, sectionType: 'LR' | 'RC'): Promise<string> {
  let batch = await prisma.batch.findFirst({
    where: {
      userId,
      status: 'OPEN',
    },
    include: {
      _count: {
        select: { attempts: true },
      },
    },
  });

  if (batch && batch._count.attempts >= BATCH_SIZE) {
    // Batch is full — do NOT close here without REI (causes reiScore=NULL bug).
    // The session:complete handler owns the authoritative close with proper REI calculation.
    // Simply discard this batch reference so a new OPEN batch is created below.
    batch = null;
  }

  if (!batch) {
    // Determine next batchNumber for this user (1-based sequence)
    const lastBatch = await prisma.batch.findFirst({ where: { userId }, orderBy: { startedAt: 'desc' }, select: { batchNumber: true } });
    const nextBatchNumber = (lastBatch?.batchNumber || 0) + 1;

    batch = await prisma.batch.create({
      data: {
        userId,
        status: 'OPEN',
        sectionType: sectionType,
        batchNumber: nextBatchNumber,
      },
      include: {
        _count: {
          select: { attempts: true },
        },
      },
    });

    // PostHog: Track batch started
    captureEvent('batch_started', userId, {
      user_id: userId,
      batchId: batch.id,
      batch_number: batch.batchNumber,
      section_type: sectionType,
      taxonomyVersion: '1.0',
      policyVersion: '1.0',
      timestamp: new Date().toISOString(),
    });
  }

  return batch.id;
}

function computeReflection2Target(
  isCorrect: boolean,
  correctAnswer: string,
  selectedAnswer: string,
  bestTrapAnswers: string[] | null | undefined
): string {
  const ALL_CHOICES = ['A', 'B', 'C', 'D', 'E'];
  if (!isCorrect) {
    return correctAnswer;
  }
  if (bestTrapAnswers && bestTrapAnswers.length > 0) {
    const trap = bestTrapAnswers.find(t => t !== selectedAnswer);
    if (trap) return trap;
  }
  return ALL_CHOICES.find(c => c !== correctAnswer && c !== selectedAnswer) || 'B';
}

const activeMiningBatchIds = new Set<string>();

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // Apply auth middleware to all API routes
  app.use('/api', authMiddleware);

  // ==================== Config APIs ====================

  /**
   * GET /api/config/supabase
   * Get Supabase configuration for client-side auth
   */
  app.get("/api/config/supabase", async (_req, res) => {
    res.json({
      url: process.env.SUPABASE_URL || '',
      anonKey: process.env.SUPABASE_ANON_KEY || '',
      appVersion: getAppVersion(),
    });
  });

  // ==================== Profile APIs ====================

  /**
   * GET /api/profile
   * Get current user's profile
   */
  app.get("/api/profile", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      let user = await prisma.user.findUnique({
        where: { id: req.userId },
        select: {
          id: true,
          email: true,
          name: true,
          displayName: true,
          targetExamDate: true,
          createdAt: true,
          firstBatchInsightsViewed: true, // expose persisted flag in profile
        }
      });

      if (!user) {
        // Create user if doesn't exist
        user = await prisma.user.create({
          data: {
            id: req.userId,
            email: req.userEmail || '',
            name: null,
            displayName: null,
            targetExamDate: null,
          },
          select: {
            id: true,
            email: true,
            name: true,
            displayName: true,
            targetExamDate: true,
            createdAt: true,
          }
        });
      }

      res.json(user);
    } catch (error) {
      console.error("Failed to get profile:", error);
      res.status(500).json({ error: "Failed to get profile" });
    }
  });

  /**
   * PUT /api/profile
   * Update current user's profile
   */
  app.put("/api/profile", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { displayName, targetExamDate } = req.body;

      const user = await prisma.user.upsert({
        where: { id: req.userId },
        update: {
          displayName,
          targetExamDate,
        },
        create: {
          id: req.userId,
          email: req.userEmail || '',
          displayName,
          targetExamDate,
        },
        select: {
          id: true,
          email: true,
          name: true,
          displayName: true,
          targetExamDate: true,
          createdAt: true,
        }
      });

      res.json(user);
    } catch (error) {
      console.error("Failed to update profile:", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  /**
   * DELETE /api/profile
   * Delete current user's account and all associated data
   */
  app.delete("/api/profile", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const userId = req.userId;

      await prisma.aiCallLog.deleteMany({ where: { userId } });
      await prisma.reviewItem.deleteMany({ where: { userId } });

      const userSessions = await prisma.session.findMany({
        where: { userId },
        select: { id: true },
      });
      const sessionIds = userSessions.map(s => s.id);
      if (sessionIds.length > 0) {
        await prisma.sessionQuestion.deleteMany({ where: { sessionId: { in: sessionIds } } });
      }

      await prisma.session.deleteMany({ where: { userId } });
      await prisma.batch.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });

      try {
        const deleteRes = await fetch(
          `${process.env.SUPABASE_URL}/auth/v1/admin/users/${userId}`,
          {
            method: 'DELETE',
            headers: {
              'Authorization': `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
              'apikey': `${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
              'Content-Type': 'application/json',
            },
          }
        );
        if (!deleteRes.ok) {
          const errBody = await deleteRes.text();
          console.error(`Failed to delete Supabase Auth user (status ${deleteRes.status}):`, errBody);
        } else {
          console.log(`Supabase Auth user ${userId} deleted successfully`);
        }
      } catch (authErr) {
        console.error("Failed to delete Supabase Auth user:", authErr);
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete account:", error);
      res.status(500).json({ error: "Failed to delete account" });
    }
  });

  // ==================== Practice Session APIs ====================

  /**
   * POST /api/session/start
   * Start a new practice session (LR or RC)
   */
  app.post("/api/session/start", async (req, res) => {
    try {
      const { userId: bodyUserId, sessionType, forceNew } = startSessionSchema.parse(req.body);

      // Prefer authenticated user ID, fall back to body userId for backwards compatibility
      const userId = req.userId || bodyUserId;

      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      // Ensure user exists (create if not)
      let user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        user = await prisma.user.create({
          data: {
            id: userId,
            email: req.userEmail || `user-${userId.slice(0, 8)}@temp.local`,
            name: "Anonymous User",
          },
        });
      }

      // Check for any existing in_progress session (regardless of sessionType)
      const existingSession = await prisma.session.findFirst({
        where: { userId, status: 'in_progress' },
        orderBy: { startedAt: 'desc' },
      });

      if (existingSession) {
        if (forceNew) {
          // Orphan cleanup: abandon the old session before creating a fresh one
          await prisma.session.update({
            where: { id: existingSession.id },
            data: { status: 'abandoned' },
          });
          console.log(`[Session Start] Abandoned orphan session ${existingSession.id} for user ${userId} (forceNew=true)`);
        } else if (existingSession.sessionType === sessionType) {
          // Same type — resume seamlessly
          console.log(`[Session Start] Resuming existing in_progress session ${existingSession.id} for user ${userId}`);
          return res.json({ ...existingSession, resumed: true });
        } else {
          // Different type — abandon old, start fresh
          await prisma.session.update({
            where: { id: existingSession.id },
            data: { status: 'abandoned' },
          });
          console.log(`[Session Start] Abandoned ${existingSession.sessionType} session ${existingSession.id} to start new ${sessionType} session`);
        }
      }

      const session = await prisma.session.create({
        data: {
          userId,
          sessionType,
          status: "in_progress",
        },
      });

      // Ensure a batch exists at session start (emit batch_started here so telemetry is immediate)
      try {
        await getOrCreateOpenBatch(userId, sessionType as 'LR' | 'RC');
      } catch (err) {
        console.warn('getOrCreateOpenBatch failed at session.start:', err);
      }

      res.json(session);
    } catch (error) {
      console.error("Failed to start session:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to start session" });
    }
  });

  /**
   * GET /api/session/active
   * Check if the current user has an in-progress session
   */
  app.get("/api/session/active", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const activeSession = await prisma.session.findFirst({
        where: { userId: req.userId, status: "in_progress" },
        orderBy: { startedAt: "desc" },
        select: { id: true, sessionType: true, startedAt: true },
      });

      if (activeSession) {
        const completedQuestionCount = await prisma.sessionQuestion.count({
          where: {
            sessionId: activeSession.id,
            isCorrect: { not: null },
          },
        });

        let completedPassageCount = 0;
        if (activeSession.sessionType === 'RC') {
          const distinctPassages = await prisma.sessionQuestion.findMany({
            where: {
              sessionId: activeSession.id,
              isCorrect: { not: null },
              snapshotPassageId: { not: null },
            },
            select: { snapshotPassageId: true },
            distinct: ['snapshotPassageId'],
          });
          completedPassageCount = distinctPassages.length;
        }

        return res.json({
          active: true,
          sessionId: activeSession.id,
          sessionType: activeSession.sessionType,
          completedQuestionCount,
          completedPassageCount,
        });
      }

      return res.json({ active: false });
    } catch (error) {
      console.error("Failed to check active session:", error);
      res.status(500).json({ error: "Failed to check active session" });
    }
  });

  /**
   * POST /api/session/:sessionId/abandon
   * Mark a session as abandoned (orphan cleanup). Used when the user explicitly
   * chooses to leave or start fresh without completing the session.
   */
  app.post("/api/session/:sessionId/abandon", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { sessionId } = req.params;

      const session = await prisma.session.findUnique({
        where: { id: sessionId },
        select: { id: true, userId: true, status: true },
      });

      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      if (session.userId !== req.userId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      if (session.status !== 'in_progress') {
        return res.json({ ok: true, status: session.status });
      }

      await prisma.session.update({
        where: { id: sessionId },
        data: { status: 'abandoned' },
      });

      console.log(`[Session Abandon] Session ${sessionId} abandoned by user ${req.userId}`);
      return res.json({ ok: true, status: 'abandoned' });
    } catch (error) {
      console.error("Failed to abandon session:", error);
      res.status(500).json({ error: "Failed to abandon session" });
    }
  });

  /**
   * GET /api/session/:sessionId/next
   * Get the next question for a session (randomly selected from pool)
   */
  app.get("/api/session/:sessionId/next", async (req, res) => {
    try {
      const { sessionId } = req.params;

      const session = await prisma.session.findUnique({
        where: { id: sessionId },
      });

      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      if (session.status !== "in_progress") {
        return res.status(400).json({ error: "Session is not in progress" });
      }

      // Get ALL previously answered question IDs across ALL sessions for this user (not just current session)
      // This prevents repeating questions/passages the user has already seen in any session
      const allUserAnsweredQuestions = await prisma.sessionQuestion.findMany({
        where: { session: { userId: session.userId } },
        select: {
          lrQuestionId: true,
          rcQuestionId: true,
        },
      });

      const answeredLRIds = allUserAnsweredQuestions
        .map((q) => q.lrQuestionId)
        .filter((id): id is string => id !== null);
      const answeredRCIds = allUserAnsweredQuestions
        .map((q) => q.rcQuestionId)
        .filter((id): id is string => id !== null);

      let nextQuestion: any;
      const skipSeeds = req.headers['x-skip-seeds'] === 'true';

      if (session.sessionType === "LR") {
        const testUserHeader = (req.headers['x-test-user'] || req.headers['x-test-user'.toUpperCase()]) as string | undefined;
        if (testUserHeader && !skipSeeds && process.env.NODE_ENV !== 'production') {
          const seeded = await prisma.lRQuestion.findFirst({
            where: {
              questionText: { startsWith: 'SEED-BEST-TRAP' },
              id: { notIn: answeredLRIds },
            },
          });

          if (process.env.NODE_ENV !== 'production') console.log(`[DEV SEED] session.next check for SEED-BEST-TRAP (user=${testUserHeader}) -> found=${!!seeded}`);

          if (seeded) {
            seeded.type = 'LR';
            return res.json(seeded);
          }
        }

        // Get a random LR question that hasn't been answered by this user in ANY session
        const availableQuestions = await prisma.lRQuestion.findMany({
          where: {
            id: { notIn: answeredLRIds },
            ...(skipSeeds ? { prepTest: { not: 'DEV' } } : {}),
          },
          take: 20,
        });

        if (availableQuestions.length === 0) {
          return res.status(200).json({ completed: true, message: "No more questions available" });
        }

        // Pick random question from the batch
        nextQuestion = availableQuestions[Math.floor(Math.random() * availableQuestions.length)];
        nextQuestion.type = "LR";
      } else {
        // Get ALL RC passage IDs already used by this user across ALL sessions
        const allUserRCQuestions = await prisma.sessionQuestion.findMany({
          where: { session: { userId: session.userId }, questionType: "RC" },
          include: {
            rcQuestion: {
              select: { passageId: true },
            },
          },
        });

        const usedPassageIds = allUserRCQuestions
          .map((sq) => sq.rcQuestion?.passageId)
          .filter((id): id is string => id !== null);

        const testUserHeader = (req.headers['x-test-user'] || req.headers['x-test-user'.toUpperCase()]) as string | undefined;
        if (testUserHeader && !skipSeeds && process.env.NODE_ENV !== 'production') {
          const seededPassage = await prisma.rCPassage.findFirst({
            where: {
              passageText: { startsWith: 'SEED-BEST-TRAP' },
              id: { notIn: usedPassageIds },
            },
            include: { questions: true },
          });

          if (process.env.NODE_ENV !== 'production') console.log(`[DEV SEED] session.next RC check for SEED-BEST-TRAP (user=${testUserHeader}) -> found=${!!seededPassage}`);
          if (seededPassage) {
            seededPassage.type = 'RC';
            return res.json(seededPassage);
          }
        }

        const availablePassages = await prisma.rCPassage.findMany({
          where: {
            id: { notIn: usedPassageIds },
            ...(skipSeeds ? { prepTest: { not: 'DEV' } } : {}),
          },
          include: {
            questions: true,
          },
          take: 5,
        });

        if (availablePassages.length === 0) {
          return res.status(200).json({ completed: true, message: "No more passages available" });
        }

        // Pick random passage
        const passage = availablePassages[Math.floor(Math.random() * availablePassages.length)];
        nextQuestion = {
          ...passage,
          type: "RC",
        };
      }

      res.json(nextQuestion);
    } catch (error) {
      console.error("Error fetching next question:", error);
      res.status(500).json({ error: "Failed to fetch next question" });
    }
  });

  /**
   * POST /api/session/submit-answer
   * Submit an answer for a question with batch assignment
   */
  app.post("/api/session/submit-answer", async (req, res) => {
    try {
      const data = submitAnswerSchema.parse(req.body);

      const session = await prisma.session.findUnique({
        where: { id: data.sessionId },
        select: { userId: true },
      });

      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      // Get session to determine section type for batch
      const fullSession = await prisma.session.findUnique({
        where: { id: data.sessionId },
        select: { userId: true, sessionType: true },
      });

      if (!fullSession) {
        return res.status(404).json({ error: "Session not found" });
      }

      const batchId = await getOrCreateOpenBatch(fullSession.userId, fullSession.sessionType as 'LR' | 'RC');

      // Issue 7: Calculate displayIndex (1-based) for deterministic UI-to-DB reconciliation.
      // This is the count of existing questions in this session + 1.
      const existingQuestionCount = await prisma.sessionQuestion.count({
        where: { sessionId: data.sessionId },
      });
      const displayIndex = existingQuestionCount + 1;

      let correctAnswer: string;
      let isCorrect: boolean;

      if (data.questionType === "LR") {
        const question = await prisma.lRQuestion.findUnique({
          where: { id: data.questionId },
        });

        if (!question) {
          return res.status(404).json({ error: "Question not found" });
        }

        correctAnswer = question.correctAnswer;
        isCorrect = data.selectedAnswer === correctAnswer;

        const reflection2Target = computeReflection2Target(isCorrect, correctAnswer, data.selectedAnswer, question.bestTrapAnswers);

        const sessionQuestion = await prisma.sessionQuestion.create({
          data: {
            sessionId: data.sessionId,
            batchId,
            lrQuestionId: data.questionId,
            rcQuestionId: null,
            questionType: "LR",
            prediction: data.prediction,
            selectedAnswer: data.selectedAnswer,
            confidence: data.confidence,
            timeSpent: data.timeSpent,
            isCorrect,
            reflection2Target,
            displayIndex,
            snapshotDifficultyBars: question.difficultyBars,
            snapshotBestTrapAnswers: question.bestTrapAnswers,
            snapshotQuestionType: question.questionType,
          },
        });

        await prisma.session.update({
          where: { id: data.sessionId },
          data: {
            totalQuestions: { increment: 1 },
            correctAnswers: { increment: isCorrect ? 1 : 0 },
            timeSpent: { increment: data.timeSpent },
          },
        });

        res.json({
          sessionQuestionId: sessionQuestion.id,
          isCorrect,
          correctAnswer,
          reflection2Target,
          batchId,
          snapshotBestTrapAnswers: sessionQuestion.snapshotBestTrapAnswers,
          snapshotDifficultyBars: sessionQuestion.snapshotDifficultyBars,
          choiceExplanationsPresent: !!question.choiceExplanations,
          answerPopularityPresent: !!question.answerPopularity,
        });
      } else { // RC question
        const question = await prisma.rCQuestion.findUnique({
          where: { id: data.questionId },
        });

        if (!question) {
          return res.status(404).json({ error: "Question not found" });
        }

        correctAnswer = question.correctAnswer;
        isCorrect = data.selectedAnswer === correctAnswer;

        const reflection2Target = computeReflection2Target(isCorrect, correctAnswer, data.selectedAnswer, question.bestTrapAnswers);

        const sessionQuestion = await prisma.sessionQuestion.create({
          data: {
            sessionId: data.sessionId,
            batchId,
            lrQuestionId: null,
            rcQuestionId: data.questionId,
            questionType: "RC",
            prediction: data.prediction,
            selectedAnswer: data.selectedAnswer,
            confidence: data.confidence,
            timeSpent: data.timeSpent,
            isCorrect,
            reflection2Target,
            displayIndex,
            snapshotQuestionType: "RC",
            snapshotPassageId: question.passageId,
            snapshotBestTrapAnswers: question.bestTrapAnswers || null,
            snapshotDifficultyBars: (question as any).difficultyBars || null,
          },
        });

        await prisma.session.update({
          where: { id: data.sessionId },
          data: {
            totalQuestions: { increment: 1 },
            correctAnswers: { increment: isCorrect ? 1 : 0 },
            timeSpent: { increment: data.timeSpent },
          },
        });

        res.json({
          sessionQuestionId: sessionQuestion.id,
          isCorrect,
          correctAnswer,
          reflection2Target,
          batchId,
          snapshotBestTrapAnswers: sessionQuestion.snapshotBestTrapAnswers,
          snapshotDifficultyBars: sessionQuestion.snapshotDifficultyBars,
          choiceExplanationsPresent: !!question.choiceExplanations,
          answerPopularityPresent: !!question.answerPopularity,
        });
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Error submitting answer:", error);
      res.status(500).json({ error: "Failed to submit answer" });
    }
  });

  /**
   * POST /api/session/submit-reflection
   * Submit reflection for an incorrect answer and generate AI insight
   */
  app.post("/api/session/submit-reflection", async (req, res) => {
    try {
      const data = submitReflectionSchema.parse(req.body);

      // Get the session question to find the related question details
      const sessionQuestion = await prisma.sessionQuestion.findUnique({
        where: { id: data.sessionQuestionId },
        include: {
          lrQuestion: true,
          rcQuestion: true,
          session: true,
        },
      });

      if (!sessionQuestion) {
        return res.status(404).json({ error: "Session question not found" });
      }

      // Extract trap tags immediately for REI calculation and persistence
      const question = sessionQuestion.lrQuestion || sessionQuestion.rcQuestion;
      let acceptedTags: TrapTagResult[] = [];
      let reflectionTags: TrapTagResult[] = [];
      let wrongChoiceTags: TrapTagResult[] = [];
      let systemExplanationExcerpt: string | undefined;

      if (question && data.whyWrongAppealed) {
        reflectionTags = extractTrapTags(data.whyWrongAppealed, question.questionType);
        acceptedTags = selectAcceptedTags(reflectionTags);

        const choiceExplanations = ('choiceExplanations' in question ? question.choiceExplanations : null) as ChoiceExplanations | null;
        const fullExplanation = ('explanation' in question ? question.explanation : null) as string | null;
        wrongChoiceTags = extractTrapTagsForChoice(
          choiceExplanations,
          sessionQuestion.selectedAnswer || "",
          question.correctAnswer,
          fullExplanation,
          question.questionType
        );

        const selectedChoice = (sessionQuestion.selectedAnswer || "").toUpperCase() as keyof ChoiceExplanations;
        const usedChoiceSpecific = !!(choiceExplanations?.[selectedChoice]);
        systemExplanationExcerpt = choiceExplanations?.[selectedChoice]?.substring(0, 500)
          || fullExplanation?.substring(0, 500)
          || undefined;
        (sessionQuestion as any)._tagSignalSource = wrongChoiceTags.length > 0
          ? (usedChoiceSpecific ? 'choice-specific' : 'fallback')
          : 'none';
      }

      // Persist reflection data, deterministic tags, and REI tag weights
      const updated = await prisma.sessionQuestion.update({
        where: { id: data.sessionQuestionId },
        data: {
          whyWrongAppealed: data.whyWrongAppealed,
          whyRightDidntAppeal: data.whyRightDidntAppeal,
          actionToTake: data.actionToTake || undefined,
          reflectionTags: reflectionTags.length > 0 ? (reflectionTags as any) : undefined,
          wrongChoiceTags: wrongChoiceTags.length > 0 ? (wrongChoiceTags as any) : undefined,
          systemExplanationExcerpt: systemExplanationExcerpt || undefined,
          // REI v1.1 tag acceptance
          acceptedTagIds: acceptedTags.map(t => t.tagId),
          tagWeightsUsed: acceptedTags.length > 0 ? (Object.fromEntries(
            acceptedTags.map(t => [t.tagId, (TAG_WEIGHTS_CONST as any)[t.tagId] || 3])
          ) as any) : undefined,
        },
      });

      console.log(`[DATA AUDIT] Saved tags for Attempt ${data.sessionQuestionId}: ${JSON.stringify({
        reflectionTags: reflectionTags.length > 0 ? reflectionTags.map(t => t.tagId) : [],
        wrongChoiceTags: wrongChoiceTags.length > 0 ? wrongChoiceTags.map(t => t.tagId) : [],
        acceptedTagIds: acceptedTags.map(t => t.tagId),
        systemExplanationExcerpt: systemExplanationExcerpt ? systemExplanationExcerpt.substring(0, 80) + '...' : null,
      })}`);

      res.json({
        ...updated,
        tagSignalSource: (sessionQuestion as any)._tagSignalSource || 'none',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Error submitting reflection:", error);
      res.status(500).json({ error: "Failed to submit reflection" });
    }
  });

  /**
   * POST /api/session/:sessionId/complete
   * Mark a session as completed and trigger AI analysis
   */
  app.post("/api/session/:sessionId/complete", async (req, res) => {
    try {
      const { sessionId } = req.params;
      console.log(`\n========================================`);
      console.log(`[Session Complete] ROUTE HIT - Session: ${sessionId}`);
      console.log(`========================================\n`);

      const existingSession = await prisma.session.findUnique({
        where: { id: sessionId },
        select: { status: true },
      });
      if (existingSession?.status === 'completed') {
        console.warn(`[Session Complete] DUPLICATE: Session ${sessionId} already completed — skipping`);
        return res.json({ id: sessionId, status: 'completed', alreadyCompleted: true });
      }

      const session = await prisma.session.update({
        where: { id: sessionId },
        data: {
          status: "completed",
          completedAt: new Date(),
        },
        include: {
          questions: true,
        },
      });

      const firstQuestion = session.questions[0];
      console.log('[Session Complete] Debug info:', {
        sessionId,
        totalQuestions: session.questions.length,
        hasFirstQuestion: !!firstQuestion,
        batchId: firstQuestion?.batchId || 'NO_BATCH_ID'
      });

      if (firstQuestion && firstQuestion.batchId) {
        const batchId = firstQuestion.batchId;

        if (activeMiningBatchIds.has(batchId)) {
          console.warn(`[Session Complete] LOCKED: Batch ${batchId} is already being processed — skipping`);
        } else {
          activeMiningBatchIds.add(batchId);
          try {
            const batchCheck = await prisma.batch.findUnique({
              where: { id: batchId },
              select: { status: true, insightsGenerated: true },
            });
            if (batchCheck?.status === 'CLOSED' || batchCheck?.insightsGenerated) {
              console.warn(`[Session Complete] DUPLICATE: Batch ${batchId} already closed/mined (status=${batchCheck.status}, insightsGenerated=${batchCheck.insightsGenerated}) — skipping batch close`);
            } else {
              console.log(`[Session Complete] Processing batch ${batchId}`);

              await updateBatchEligibility(batchId);
              const eligibility = await getEligibilityStatus(batchId);

              console.log(`[Session Complete] Batch eligibility:`, {
                batchId,
                eligible: eligibility.eligible,
                remaining: eligibility.remaining
              });

              if (eligibility.eligible) {
                console.log(`[Session Complete] Calculating REI for batch ${batchId}...`);
                const reiScore = await calculateREI(batchId);
                console.log(`[Session Complete] REI calculated: ${reiScore}`);

                // Safety guard: never CLOSE a batch if reiScore is null/undefined
                if (reiScore === null || reiScore === undefined) {
                  console.error(`[Session Complete] ABORT: calculateREI returned null/undefined for batch ${batchId} — skipping close to prevent data corruption`);
                  throw new Error(`REI null safety guard triggered for batch ${batchId}`);
                }

                const batchRec = await prisma.batch.findUnique({ where: { id: batchId }, select: { batchNumber: true, sectionType: true, userId: true } });
                let batchNumber = batchRec?.batchNumber ?? null;
                if (batchNumber === null && batchRec?.userId) {
                  const closedCount = await prisma.batch.count({
                    where: { userId: batchRec.userId, status: 'CLOSED' },
                  });
                  batchNumber = closedCount > 0 ? closedCount + 1 : 1;
                  console.warn(`[PostHog] batch_completed: batchNumber was null for batch ${batchId}, resolved to ${batchNumber} from closed batch count`);
                }

                // Atomic single-commit write of all final batch fields — wrapped in transaction
                // so batch_completed fires only after the DB write is confirmed
                await prisma.$transaction([
                  prisma.batch.update({
                    where: { id: batchId },
                    data: {
                      reiScore,
                      reiVersion: 'v1.1',
                      taxonomyVersion: '1.0',
                      reiSettingsSnapshot: getREISettingsSnapshot() as any,
                      status: 'CLOSED',
                      closedAt: new Date(),
                      eligibleToSubmit: false,
                    },
                  }),
                ]);
                console.log(`[Session Complete] Batch ${batchId} CLOSED atomically — REI=${reiScore}, reiVersion=v1.1, taxonomyVersion=1.0`);

                captureEvent('batch_completed', session.userId, {
                  user_id: session.userId,
                  batchId,
                  batch_number: batchNumber,
                  section_type: batchRec?.sectionType || session.sessionType,
                  reiScore,
                  taxonomyVersion: '1.0',
                  policyVersion: '1.0',
                  timestamp: new Date().toISOString(),
                });

                const EMA_ALPHA = 0.35;
                const user = await prisma.user.findUnique({
                  where: { id: session.userId },
                  select: { overallReiValue: true },
                });
                const previousOverallRei = user?.overallReiValue;
                let newOverallRei: number;
                if (previousOverallRei === null || previousOverallRei === undefined) {
                  newOverallRei = reiScore;
                } else {
                  newOverallRei = Math.round(EMA_ALPHA * reiScore + (1 - EMA_ALPHA) * previousOverallRei);
                }
                await prisma.user.update({
                  where: { id: session.userId },
                  data: { overallReiValue: newOverallRei },
                });
                console.log(`[Session Complete] EMA REI updated: previous=${previousOverallRei ?? 'none'}, batch=${reiScore}, new=${newOverallRei}`);
              } else {
                console.log(`[Session Complete] Batch ${batchId} not eligible yet, needs ${eligibility.remaining} more questions`);
              }
            }
          } finally {
            activeMiningBatchIds.delete(batchId);
          }
        }
      } else {
        console.error('[Session Complete] ERROR: No batchId found on first question!', {
          sessionId,
          questionCount: session.questions.length,
          firstQuestionId: firstQuestion?.id
        });
      }

      // Get incorrect questions for AI analysis
      const incorrectQuestions = await prisma.sessionQuestion.findMany({
        where: {
          sessionId,
          isCorrect: false,
        },
        include: {
          lrQuestion: true,
          rcQuestion: true,
        },
      });

      // Automatically trigger hybrid tagging pipeline for incorrect questions with reflections
      // Run in background (fire and forget) so response is fast
      (async () => {
        try {
          for (const sq of incorrectQuestions) {
            if (!sq.whyWrongAppealed) continue;

            const question = sq.lrQuestion || sq.rcQuestion;
            if (!question) continue;

            const needsAiAnalysis = !sq.aiInsight || !sq.errorTag;
            const needsTagging = !sq.reflectionTags || !sq.wrongChoiceTags || !sq.systemExplanationExcerpt;

            if (!needsAiAnalysis && !needsTagging) continue;

            try {
              let aiInsight = sq.aiInsight || "";
              let errorTag = sq.errorTag || "";

              if (needsAiAnalysis) {
                setAiLogContext(session.userId, 'sessionComplete', { batchId: firstQuestion?.batchId || undefined, attemptId: sq.id });
                try {
                  [aiInsight, errorTag] = await Promise.all([
                    generateInlineInsight({
                      questionType: question.questionType,
                      questionText: question.questionText,
                      stimulus: 'stimulus' in question ? question.stimulus : undefined,
                      correctAnswer: question.correctAnswer,
                      selectedAnswer: sq.selectedAnswer || "",
                      whyWrongAppealed: sq.whyWrongAppealed,
                      whyRightDidntAppeal: sq.whyRightDidntAppeal || undefined,
                    }),
                    generateErrorTag({
                      questionType: question.questionType,
                      questionText: question.questionText,
                      stimulus: 'stimulus' in question ? question.stimulus : undefined,
                      whyWrongAppealed: sq.whyWrongAppealed,
                    }),
                  ]);
                } finally {
                  clearAiLogContext();
                }
              }

              const reflectionTags = extractTrapTags(sq.whyWrongAppealed, question.questionType);

              const choiceExplanations = ('choiceExplanations' in question ? question.choiceExplanations : null) as ChoiceExplanations | null;
              const fullExplanation = ('explanation' in question ? question.explanation : null) as string | null;
              const wrongChoiceTags = extractTrapTagsForChoice(
                choiceExplanations,
                sq.selectedAnswer || "",
                question.correctAnswer,
                fullExplanation,
                question.questionType
              );

              const selectedChoice = (sq.selectedAnswer || "").toUpperCase() as keyof ChoiceExplanations;
              const systemExplanationExcerpt = choiceExplanations?.[selectedChoice]?.substring(0, 500) || aiInsight.substring(0, 500);

              await prisma.sessionQuestion.update({
                where: { id: sq.id },
                data: {
                  aiInsight,
                  errorTag,
                  reflectionTags: reflectionTags.length > 0 ? (reflectionTags as any) : undefined,
                  wrongChoiceTags: wrongChoiceTags.length > 0 ? (wrongChoiceTags as any) : undefined,
                  systemExplanationExcerpt,
                },
              });

              console.log(`Hybrid tagging completed for question ${sq.id}: reflection=${reflectionTags.length}, wrongChoice=${wrongChoiceTags.length} (using ${choiceExplanations?.[selectedChoice] ? 'choice-specific' : 'fallback'} explanation)`);
            } catch (aiError) {
              console.error(`Hybrid tagging failed for question ${sq.id}:`, aiError);
            }
          }

          if (firstQuestion?.batchId) {
            const miningBatchId = firstQuestion.batchId;
            const batchBeforeMine = await prisma.batch.findUnique({
              where: { id: miningBatchId },
              select: { insightsGenerated: true },
            });
            if (batchBeforeMine?.insightsGenerated) {
              console.warn(`[Session Complete] Pattern-mine SKIPPED: batch ${miningBatchId} already has insightsGenerated=true`);
            } else {
              console.log(`[Session Complete] All hybrid tagging done. Running pattern-mine for batch ${miningBatchId}...`);
              try {
                await generateAndCacheInsights(session.userId, miningBatchId);
                console.log(`[Session Complete] Pattern insights cached for batch ${miningBatchId}`);
              } catch (err) {
                console.error('[Session Complete] Pattern insight caching failed:', err);
              }
            }
          }
        } catch (bgError) {
          console.error("Background hybrid tagging error:", bgError);
        }
      })();

      res.json(session);
    } catch (error) {
      console.error("Error completing session:", error);
      res.status(500).json({ error: "Failed to complete session" });
    }
  });

  /**
   * POST /api/session/:sessionId/analyze
   * Run batch AI analysis on all incorrect questions in a completed session
   * Idempotent - skips questions already analyzed
   */
  app.post("/api/session/:sessionId/analyze", async (req, res) => {
    try {
      const { sessionId } = req.params;

      // Get session with all incorrect questions (with or without reflections)
      const session = await prisma.session.findUnique({
        where: { id: sessionId },
        include: {
          questions: {
            where: {
              isCorrect: false,
            },
            include: {
              lrQuestion: true,
              rcQuestion: {
                include: {
                  passage: true,
                },
              },
            },
          },
        },
      });

      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      const analysisResults: Array<{
        questionId: string;
        aiInsight: string;
        errorTag: string;
        actionToTake: string;
        status: 'analyzed' | 'skipped_no_reflection' | 'already_analyzed';
      }> = [];

      let skippedNoReflection = 0;
      let alreadyAnalyzed = 0;

      // Process each incorrect question
      for (const sq of session.questions) {
        const question = sq.lrQuestion || sq.rcQuestion;
        // Get prepTest and section from question (LR) or passage (RC)
        const prepTest = sq.lrQuestion?.prepTest || sq.rcQuestion?.passage?.prepTest || "";
        const section = sq.lrQuestion?.section || sq.rcQuestion?.passage?.section || 0;
        if (!question) continue;

        // Skip if no reflection provided
        if (!sq.whyWrongAppealed) {
          analysisResults.push({
            questionId: sq.id,
            aiInsight: "",
            errorTag: "",
            actionToTake: "",
            status: 'skipped_no_reflection',
          });
          skippedNoReflection++;
          continue;
        }

        // Check if needs AI analysis or just tagging backfill
        const needsAiAnalysis = !sq.aiInsight || !sq.errorTag;
        const needsTagging = !sq.reflectionTags || !sq.wrongChoiceTags || !sq.systemExplanationExcerpt;

        if (!needsAiAnalysis && !needsTagging) {
          analysisResults.push({
            questionId: sq.id,
            aiInsight: sq.aiInsight || "",
            errorTag: sq.errorTag || "",
            actionToTake: sq.actionToTake || "",
            status: 'already_analyzed',
          });
          alreadyAnalyzed++;
          continue;
        }

        let aiInsight = sq.aiInsight || "";
        let errorTag = sq.errorTag || "";

        try {
          if (needsAiAnalysis) {
            setAiLogContext(session.userId, 'analyzeSession', { batchId: sq.batchId || undefined, attemptId: sq.id });
            try {
              [aiInsight, errorTag] = await Promise.all([
                generateInlineInsight({
                  questionType: question.questionType,
                  questionText: question.questionText,
                  stimulus: 'stimulus' in question ? question.stimulus : undefined,
                  correctAnswer: question.correctAnswer,
                  selectedAnswer: sq.selectedAnswer || "",
                  whyWrongAppealed: sq.whyWrongAppealed,
                  whyRightDidntAppeal: sq.whyRightDidntAppeal || undefined,
                }),
                generateErrorTag({
                  questionType: question.questionType,
                  questionText: question.questionText,
                  stimulus: 'stimulus' in question ? question.stimulus : undefined,
                  whyWrongAppealed: sq.whyWrongAppealed,
                }),
              ]);
            } finally {
              clearAiLogContext();
            }
          }

          const reflectionTags = extractTrapTags(sq.whyWrongAppealed, question.questionType);

          const choiceExplanations = ('choiceExplanations' in question ? question.choiceExplanations : null) as ChoiceExplanations | null;
          const fullExplanation = ('explanation' in question ? question.explanation : null) as string | null;
          const wrongChoiceTags = extractTrapTagsForChoice(
            choiceExplanations,
            sq.selectedAnswer || "",
            question.correctAnswer,
            fullExplanation,
            question.questionType
          );

          const selectedChoice = (sq.selectedAnswer || "").toUpperCase() as keyof ChoiceExplanations;
          const systemExplanationExcerpt = choiceExplanations?.[selectedChoice]?.substring(0, 500) || aiInsight.substring(0, 500);

          await prisma.sessionQuestion.update({
            where: { id: sq.id },
            data: {
              aiInsight,
              errorTag,
              actionToTake: "",
              reflectionTags: reflectionTags.length > 0 ? (reflectionTags as any) : undefined,
              wrongChoiceTags: wrongChoiceTags.length > 0 ? (wrongChoiceTags as any) : undefined,
              systemExplanationExcerpt,
            },
          });

          // Create ReviewItem for tracking (check for duplicates)
          const existingReviewItem = await prisma.reviewItem.findFirst({
            where: {
              userId: session.userId,
              questionType: sq.questionType,
              prepTest,
              section,
              questionNumber: 'questionNumber' in question ? question.questionNumber : 0,
              whyWrongAppealed: sq.whyWrongAppealed,
            },
          });

          if (!existingReviewItem) {
            await prisma.reviewItem.create({
              data: {
                userId: session.userId,
                questionType: sq.questionType,
                prepTest,
                section,
                questionNumber: 'questionNumber' in question ? question.questionNumber : 0,
                whyWrongAppealed: sq.whyWrongAppealed,
                whyRightDidntAppeal: sq.whyRightDidntAppeal,
                actionToTake: "",
                aiInsight,
                errorTag,
                status: "active",
              },
            });
          } else {
            // Update existing review item: refresh AI insights but clear any legacy AI-generated actionToTake
            await prisma.reviewItem.update({
              where: { id: existingReviewItem.id },
              data: {
                aiInsight,
                errorTag,
                actionToTake: "",
              },
            });
          }

          analysisResults.push({
            questionId: sq.id,
            aiInsight,
            errorTag,
            actionToTake: "",
            status: 'analyzed',
          });
        } catch (aiError) {
          console.error(`AI analysis failed for question ${sq.id}:`, aiError);
        }
      }

      res.json({
        sessionId,
        totalIncorrect: session.questions.length,
        questionsAnalyzed: analysisResults.filter(r => r.status === 'analyzed').length,
        skippedNoReflection,
        alreadyAnalyzed,
        results: analysisResults,
      });
    } catch (error) {
      console.error("Error analyzing session:", error);
      res.status(500).json({ error: "Failed to analyze session" });
    }
  });

  // ==================== Review Tracker APIs ====================

  /**
   * GET /api/review/items
   * Get review items for a user (questions to review)
   */
  app.get("/api/review/items", async (req, res) => {
    try {
      const { userId } = req.query;

      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ error: "userId is required" });
      }

      const reviewItems = await prisma.reviewItem.findMany({
        where: {
          userId,
          status: "active",
        },
        orderBy: {
          createdAt: "desc",
        },
      });

      res.json(reviewItems);
    } catch (error) {
      console.error("Error fetching review items:", error);
      res.status(500).json({ error: "Failed to fetch review items" });
    }
  });

  /**
   * GET /api/review/history
   * Get section history for a user
   */
  app.get("/api/review/history", async (req, res) => {
    try {
      const { userId } = req.query;

      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ error: "userId is required" });
      }

      const sessions = await prisma.session.findMany({
        where: {
          userId,
          OR: [
            { totalQuestions: { gt: 0 } },
            { isManualEntry: true },
          ],
        },
        orderBy: {
          startedAt: "desc",
        },
        take: 50,
      });

      res.json(sessions);
    } catch (error) {
      console.error("Error fetching session history:", error);
      res.status(500).json({ error: "Failed to fetch session history" });
    }
  });

  /**
   * POST /api/review/manual-session
   * Create a manual session entry (requires authentication)
   */
  app.post("/api/review/manual-session", async (req, res) => {
    try {
      // Require authenticated user
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const schema = z.object({
        sessionType: z.enum(["LR", "RC"]),
        prepTest: z.string(),
        sectionNumber: z.number().int().min(1),
        totalQuestions: z.number().int().min(1),
        correctAnswers: z.number().int().min(0),
        timeSpent: z.number().int().min(0),
        date: z.string().optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.issues });
      }

      const { sessionType, prepTest, sectionNumber, totalQuestions, correctAnswers, timeSpent, date } = parsed.data;

      // Use authenticated user ID, not from request body
      const session = await prisma.session.create({
        data: {
          userId: req.userId,
          sessionType,
          status: "completed",
          prepTest,
          sectionNumber,
          totalQuestions,
          correctAnswers: Math.min(correctAnswers, totalQuestions),
          timeSpent,
          isManualEntry: true,
          startedAt: date ? new Date(date) : new Date(),
          completedAt: date ? new Date(date) : new Date(),
        },
      });

      res.json(session);
    } catch (error) {
      console.error("Error creating manual session:", error);
      res.status(500).json({ error: "Failed to create manual session" });
    }
  });

  /**
   * POST /api/review/manual-item
   * Create a manual review item (requires authentication)
   */
  app.post("/api/review/manual-item", async (req, res) => {
    try {
      // Require authenticated user
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const schema = z.object({
        questionType: z.enum(["LR", "RC"]),
        prepTest: z.string(),
        section: z.number().int().min(1),
        questionNumber: z.number().int().min(1),
        whyWrongAppealed: z.string().optional(),
        whyRightDidntAppeal: z.string().optional(),
        actionToTake: z.string().optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.issues });
      }

      const { questionType, prepTest, section, questionNumber, whyWrongAppealed, whyRightDidntAppeal, actionToTake } = parsed.data;

      // Generate AI insights if reflection is provided
      let aiInsight = "";
      let errorTag = "";

      if (whyWrongAppealed) {
        try {
          // Set logging context for AI calls
          setAiLogContext(req.userId, 'manualReviewItem', {});

          [aiInsight, errorTag] = await Promise.all([
            generateInlineInsight({
              questionType,
              questionText: `Manual entry - PT ${prepTest}, Section ${section}, Q${questionNumber}`,
              correctAnswer: "N/A",
              selectedAnswer: "N/A",
              whyWrongAppealed,
              whyRightDidntAppeal,
            }),
            generateErrorTag({
              questionType,
              questionText: `Manual entry - PT ${prepTest}, Section ${section}, Q${questionNumber}`,
              whyWrongAppealed,
            }),
          ]);
          clearAiLogContext();
        } catch (aiError) {
          console.error("AI insight generation failed for manual entry:", aiError);
        }
      }

      // Use authenticated user ID, not from request body
      const reviewItem = await prisma.reviewItem.create({
        data: {
          userId: req.userId,
          questionType,
          prepTest,
          section,
          questionNumber,
          whyWrongAppealed,
          whyRightDidntAppeal,
          actionToTake,
          aiInsight: aiInsight || undefined,
          errorTag: errorTag || undefined,
          isManualEntry: true,
          status: "active",
        },
      });

      res.json(reviewItem);
    } catch (error) {
      console.error("Error creating manual review item:", error);
      res.status(500).json({ error: "Failed to create manual review item" });
    }
  });

  /**
   * PUT /api/review/item/:id/action
   * Update the actionToTake field for a review item (student-only field)
   */
  app.put("/api/review/item/:id/action", async (req, res) => {
    try {
      // Require authenticated user
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { id } = req.params;
      const schema = z.object({
        actionToTake: z.string(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.issues });
      }

      // Verify the review item belongs to the authenticated user
      const existingItem = await prisma.reviewItem.findUnique({
        where: { id },
      });

      if (!existingItem) {
        return res.status(404).json({ error: "Review item not found" });
      }

      if (existingItem.userId !== req.userId) {
        return res.status(403).json({ error: "Not authorized to update this item" });
      }

      const updatedItem = await prisma.reviewItem.update({
        where: { id },
        data: {
          actionToTake: parsed.data.actionToTake,
        },
      });

      res.json(updatedItem);
    } catch (error) {
      console.error("Error updating review item action:", error);
      res.status(500).json({ error: "Failed to update review item" });
    }
  });

  /**
   * GET /api/user/subscription
   * Get user subscription tier
   */
  app.get("/api/user/subscription", async (req, res) => {
    try {
      const { userId } = req.query;

      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ error: "userId is required" });
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { subscriptionTier: true },
      });

      res.json({
        subscriptionTier: user?.subscriptionTier || "free",
        isPaid: user?.subscriptionTier === "paid",
      });
    } catch (error) {
      console.error("Error fetching subscription:", error);
      res.status(500).json({ error: "Failed to fetch subscription" });
    }
  });


  /**
   * POST /api/pattern-mine
   * Trigger pattern mining and insight generation for a batch (requires auth).
   * Uses an atomic DB lock (updateMany WHERE isMining=false AND insightsGenerated=false)
   * to ensure only one AI request fires per batch even under concurrent calls.
   */
  app.post("/api/pattern-mine", async (req, res) => {
    try {
      const { batchId } = req.body;

      if (!batchId) {
        return res.status(400).json({ error: "batchId is required" });
      }

      // Verify batch ownership
      const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        select: { userId: true, status: true, isMining: true, insightsGenerated: true }
      });

      if (!batch) {
        return res.status(404).json({ error: "Batch not found" });
      }

      if (req.userId && batch.userId !== req.userId) {
        return res.status(403).json({ error: "Not authorized" });
      }

      // Atomic lock: only one caller ever proceeds; all others get count=0 and return early.
      // WHERE isMining=false AND insightsGenerated=false ensures we never double-fire the AI.
      const claimed = await prisma.batch.updateMany({
        where: { id: batchId, isMining: false, insightsGenerated: false },
        data:  { isMining: true },
      });

      if (claimed.count === 0) {
        console.warn(`[Pattern-Mine HTTP] Batch ${batchId} already claimed (isMining or insightsGenerated) — returning early`);
        return res.status(409).json({ error: "Mining already in progress or already completed for this batch" });
      }

      let report: any;
      try {
        report = await generatePatternReport(batchId);
      } finally {
        // Always release the lock so the batch is not permanently stuck
        await prisma.batch.update({
          where: { id: batchId },
          data: { isMining: false },
        }).catch((releaseErr: any) => {
          console.error(`[Pattern-Mine HTTP] CRITICAL: failed to release isMining for batch ${batchId}:`, releaseErr);
        });
      }

      res.json(report);
    } catch (error) {
      console.error("Error generating pattern report:", error);
      res.status(500).json({ error: "Failed to generate pattern report" });
    }
  });

  // ==================== Insights & Patterns APIs ====================

  /**
   * DEV ONLY: POST /api/dev/seed-insights
   * Seed sessionQuestion rows for the current test user to support deterministic
   * acceptance checks for Insights (patterns / trapTags). Requires `x-test-user` header.
   * Body: { patterns?: [{ errorTag, occurrences }], trapTags?: [{ tagId, tagName, occurrences }] }
   */
  app.post('/api/dev/seed-insights', async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(403).json({ error: 'Test-only endpoint: x-test-user header required' });

      // Debug: log incoming body (dev-only) to help acceptance seeding troubleshooting
      if (process.env.NODE_ENV !== 'production') console.log('[DEV SEED] /api/dev/seed-insights body keys:', Object.keys(req.body || {}).join(','));
      if (process.env.NODE_ENV !== 'production') console.log('[DEV SEED] /api/dev/seed-insights full body:', JSON.stringify(req.body || {}));

      // Ensure user exists (create if missing) so seeding doesn't fail on FK constraints
      let user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        user = await prisma.user.create({ data: { id: userId, email: `test-${userId}@example.com`, name: 'Seed User' } });
      }

      const body = req.body || {};
      const patterns = Array.isArray(body.patterns) ? body.patterns : [];
      const trapTags = Array.isArray(body.trapTags) ? body.trapTags : [];
      const lrQuestions = Array.isArray(body.lrQuestions) ? body.lrQuestions : [];
      const rcPassages = Array.isArray(body.rcPassages) ? body.rcPassages : [];

      // Create a disposable session to attach seeded attempts
      const session = await prisma.session.create({ data: { userId, sessionType: 'LR', status: 'in_progress' } });

      const failures: string[] = [];
      const _createdLr: Array<{ id: string; questionText: string }> = [];

      for (const p of patterns) {
        const occ = Math.max(0, Number(p.occurrences) || 0);
        const conf = (p.confidence !== undefined && p.confidence !== null) ? Number(p.confidence) : 3;
        const why = p.whyWrongAppealed || `seeded:${p.errorTag}`;
        for (let i = 0; i < occ; i++) {
          try {
            await prisma.sessionQuestion.create({
              data: {
                sessionId: session.id,
                questionType: 'LR',
                isCorrect: false,
                errorTag: p.errorTag,
                confidence: conf,
                selectedAnswer: p.selectedAnswer || 'B',
                whyWrongAppealed: why,
              },
            });
          } catch (e) {
            console.error(`Seed pattern insert failed for ${p.errorTag}:`, e);
            failures.push(`pattern:${p.errorTag}`);
          }
        }
      }

      for (const t of trapTags) {
        const occ = Math.max(0, Number(t.occurrences) || 0);
        for (let i = 0; i < occ; i++) {
          try {
            await prisma.sessionQuestion.create({ data: {
              sessionId: session.id,
              questionType: 'LR',
              isCorrect: false,
              wrongChoiceTags: [{ tagId: t.tagId, tagName: t.tagName || 'seed' }],
              confidence: 3,
              selectedAnswer: 'B',
              whyWrongAppealed: `seeded_trap:${t.tagId}`,
              timeSpent: 5,
            }});
          } catch (e) {
            console.error(`Seed trap insert failed for ${t.tagId}:`, e);
            failures.push(`trap:${t.tagId}`);
          }
        }
      }

      // Create any LR question metadata requested by the caller (dev-only). This lets
      // the acceptance harness seed a deterministic LR question that contains
      // `bestTrapAnswers` so REQ-5 can be validated reliably.
      for (const q of lrQuestions) {
        try {
          const choices = Array.isArray(q.answerChoices)
            ? q.answerChoices
            : [{ id: 'A', text: 'Correct' }, { id: 'B', text: 'Trap B' }];

          const created = await prisma.lRQuestion.create({
            data: {
              // Required/important fields from Prisma schema — provide safe defaults
              questionText: q.questionText || `SEED-BEST-TRAP-${userId}-${Date.now()}`,
              stimulus: q.stimulus || 'seed-stimulus',
              questionType: q.questionType || 'inference',
              prepTest: q.prepTest || 'DEV',
              section: typeof q.section === 'number' ? q.section : 1,
              questionNumber: typeof q.questionNumber === 'number' ? q.questionNumber : Math.floor(Date.now() % 1000000),

              // Optional metadata
              answerChoices: choices,
              correctAnswer: q.correctAnswer || 'A',
              bestTrapAnswers: q.bestTrapAnswers || ['B'],
              difficulty: q.difficulty || 'medium',
            },
          });
          _createdLr.push({ id: created.id, questionText: created.questionText });

          if (process.env.NODE_ENV !== 'production') console.log(`[DEV SEED] created lrQuestion id=${created.id} questionText=${created.questionText}`);
        } catch (e) {
          console.error('Seed lrQuestion failed:', e);
          failures.push(`lrQuestion:${q.questionText || 'unknown'}`);
        }
      }

      // RC passages/questions seeding (dev-only)
      const _createdRc: Array<{ id: string; passageText: string }> = [];
      for (const rp of rcPassages) {
        try {
          const createdPassage = await prisma.rCPassage.create({
            data: {
              passageText: rp.passageText || `SEED-BEST-TRAP-${userId}-${Date.now()}`,
              passageType: rp.passageType || 'Single',
              prepTest: rp.prepTest || 'DEV',
              section: typeof rp.section === 'number' ? rp.section : 1,
            },
          });

          for (const rq of (rp.questions || [])) {
            const choices = Array.isArray(rq.answerChoices) ? rq.answerChoices : [{ id: 'A', text: 'Correct' }, { id: 'B', text: 'Trap B' }];
            await prisma.rCQuestion.create({
              data: {
                passageId: createdPassage.id,
                questionText: rq.questionText || `SEED-BEST-TRAP-RC-${userId}-${Date.now()}`,
                questionNumber: typeof rq.questionNumber === 'number' ? rq.questionNumber : 1,
                answerChoices: choices,
                correctAnswer: rq.correctAnswer || 'A',
                questionType: rq.questionType || 'detail',
                bestTrapAnswers: rq.bestTrapAnswers || ['B'],
              },
            });
          }

          _createdRc.push({ id: createdPassage.id, passageText: createdPassage.passageText });
          if (process.env.NODE_ENV !== 'production') console.log(`[DEV SEED] created rcPassage id=${createdPassage.id} passageText=${createdPassage.passageText}`);
        } catch (e) {
          console.error('Seed rcPassage failed:', e);
          failures.push(`rcPassage:${rp.passageText || 'unknown'}`);
        }
      }

      if (failures.length > 0) {
        return res.status(500).json({ ok: false, sessionId: session.id, failures });
      }

      return res.json({ ok: true, sessionId: session.id, created: { lrQuestions: _createdLr, rcPassages: _createdRc } });
    } catch (error) {
      console.error('Seed insights failed:', error);
      return res.status(500).json({ error: 'Failed to seed insights', detail: (error && error.message) ? error.message : String(error) });
    }
  });

  // DEV-only: emit synthetic AI telemetry events for acceptance testing
  app.post('/api/dev/emit-ai-event', async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(403).json({ error: 'Test-only endpoint: x-test-user header required' });

      // Debug: log incoming payload for acceptance test investigations
      console.log('[DEV EMIT] /api/dev/emit-ai-event body:', JSON.stringify(req.body));

      const { type, endpoint } = req.body || {};
      if (!type) return res.status(400).json({ error: 'type required' });

      const ep = endpoint || '/pattern-mine';
      switch (type) {
        case 'ai_request_succeeded':
          captureEvent('ai_request_succeeded', userId, { endpoint: ep, model: 'test-model', latencyMs: 12, schema_valid: true, retry_count: 0, timestamp: new Date().toISOString() });
          break;
        case 'ai_request_failed':
          captureEvent('ai_request_failed', userId, { endpoint: ep, model: 'test-model', error: 'simulated-failure', latencyMs: 42, schema_valid: false, retry_count: 0 });
          break;
        case 'ai_schema_invalid':
          captureEvent('ai_schema_invalid', userId, { endpoint: ep, model: 'test-model', raw_output_preview: 'BROKEN_JSON', timestamp: new Date().toISOString() });
          break;
        case 'ai_retry':
          captureEvent('ai_retry', userId, { endpoint: ep, attempt: 1, reason: 'simulated' });
          break;
        case 'ai_fallback_used':
          captureEvent('ai_fallback_used', userId, { endpoint: ep, fallback_to_model: 'fallback-model', reason: 'simulated' });
          break;
        default:
          return res.status(400).json({ error: 'unknown type' });
      }

      return res.json({ ok: true });
    } catch (err) {
      console.error('emit-ai-event failed:', err);
      return res.status(500).json({ error: 'failed' });
    }
  });

  // DEV-only: list LR seed questions created for acceptance debugging
  app.get('/api/dev/lr-seed-questions', async (req, res) => {
    try {
      if (process.env.NODE_ENV === 'production') return res.status(403).json({ error: 'Not allowed' });
      const seeded = await prisma.lRQuestion.findMany({
        where: { questionText: { startsWith: 'SEED-BEST-TRAP' } },
        take: 50,
      });
      return res.json({ questions: seeded });
    } catch (err) {
      console.error('Failed to list seeded LR questions:', err);
      return res.status(500).json({ error: 'Failed' });
    }
  });

  // DEV-only: list RC seed passages created for acceptance debugging
  app.get('/api/dev/rc-seed-passages', async (req, res) => {
    try {
      if (process.env.NODE_ENV === 'production') return res.status(403).json({ error: 'Not allowed' });
      const seeded = await prisma.rCPassage.findMany({
        where: { passageText: { startsWith: 'SEED-BEST-TRAP' } },
        include: { questions: true },
        take: 50,
      });
      return res.json({ passages: seeded });
    } catch (err) {
      console.error('Failed to list seeded RC passages:', err);
      return res.status(500).json({ error: 'Failed' });
    }
  });

  // DEV: expose dry-run PostHog events for acceptance tests (only in dev / test users)
  app.get('/api/dev/posthog-events', async (req, res) => {
    try {
      const testUser = req.headers['x-test-user'];
      if (!testUser && process.env.NODE_ENV === 'production') return res.status(403).json({ error: 'Not allowed' });
      // Lazy import to avoid circular deps
      const { getDryRunEvents } = await import('./services/posthog-service');
      const all = getDryRunEvents();
      // If caller provided x-test-user, only return that user's events for clarity in tests
      const filtered = testUser ? all.filter(e => e.distinctId === testUser) : all;
      return res.json({ events: filtered });
    } catch (err) {
      console.error('Failed to return dry-run PostHog events:', err);
      return res.status(500).json({ error: 'Failed' });
    }
  });

  /**
   * GET /api/insights/patterns
   * Get error patterns and trends for a user (includes deterministic trap tags)
   */
  app.get("/api/insights/patterns", async (req, res) => {
    try {
      // Accept either query param or authenticated/test header
      const queryUserId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
      const userId = queryUserId || req.userId;

      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ error: "userId is required" });
      }

      const latestClosedBatch = await prisma.batch.findFirst({
        where: { userId, status: 'CLOSED' },
        orderBy: { closedAt: 'desc' },
        select: { id: true, insightCardsOutput: true, insightsGenerated: true, batchNumber: true, sectionType: true },
      });

      const [totalBatchQuestions, errorCount] = latestClosedBatch
        ? await Promise.all([
            prisma.sessionQuestion.count({ where: { batchId: latestClosedBatch.id } }),
            prisma.sessionQuestion.count({ where: { batchId: latestClosedBatch.id, isCorrect: false } }),
          ])
        : [0, 0];

      const batchContext = latestClosedBatch ? {
        batchId: latestClosedBatch.id,
        batch_number: latestClosedBatch.batchNumber,
        section_type: latestClosedBatch.sectionType || null,
        app_version: getAppVersion(),
        stats: { total_batch_questions: totalBatchQuestions, error_count: errorCount },
      } : null;

      if (latestClosedBatch?.insightsGenerated && latestClosedBatch.insightCardsOutput &&
          typeof latestClosedBatch.insightCardsOutput === 'object' &&
          'patterns' in (latestClosedBatch.insightCardsOutput as any)) {
        try {
          const closedBatch1 = await prisma.batch.findFirst({ where: { userId, batchNumber: 1 } });
          if (closedBatch1) {
            const userRecord = await prisma.user.findUnique({ where: { id: userId }, select: { firstBatchInsightsViewed: true } });
            if (userRecord && !userRecord.firstBatchInsightsViewed) {
              await prisma.user.update({ where: { id: userId }, data: { firstBatchInsightsViewed: true } });
              const cached = latestClosedBatch.insightCardsOutput as any;
              captureEvent('first_batch_insights_viewed', userId, {
                batch_number: 1,
                pattern_count: cached.patterns?.length || 0,
                trap_tag_count: cached.trapTags?.length || 0,
                timestamp: new Date().toISOString(),
              });
            }
          }
        } catch (err) {
          console.warn('First-batch insights check failed:', err);
        }
        const cachedPayload = latestClosedBatch.insightCardsOutput as any;
        // Apply display-name mapping to cached patterns so LR_CORE_* IDs never surface to the UI
        if (Array.isArray(cachedPayload.patterns)) {
          cachedPayload.patterns = cachedPayload.patterns.map((p: any) => ({
            ...p,
            errorTag: getDisplayName(p.coreTagId || p.errorTag || ''),
            tagName: getDisplayName(p.coreTagId || p.tagName || ''),
          }));
        }
        // Emit insights_viewed server-side — fires exactly when data is delivered to the client
        captureEvent('insights_viewed', userId, {
          user_id: userId,
          pattern_count: Array.isArray(cachedPayload.patterns) ? cachedPayload.patterns.length : 0,
          trap_tag_count: Array.isArray(cachedPayload.trapTags) ? cachedPayload.trapTags.length : 0,
          batchId: batchContext?.batchId || undefined,
          batch_number: batchContext?.batch_number || undefined,
          section_type: batchContext?.section_type || undefined,
          app_version: getAppVersion(),
          source: 'cached',
          timestamp: new Date().toISOString(),
        });
        return res.json({ ...cachedPayload, batchContext });
      }

      // Get incorrect questions with error tags or trap tags
      const incorrectQuestions = await prisma.sessionQuestion.findMany({
        where: {
          session: { userId },
          isCorrect: false,
        },
        orderBy: {
          id: "desc",
        },
        take: 100,
      });

      // Persisted guard: use DB flag `User.firstBatchInsightsViewed` so the event
      // fires only once per user even after restarts or multiple servers.
      // (dev/test-only emission still controlled by presence of a closed batch 1)


      // Group by error tag to identify patterns
      const patternMap = new Map<string, {
        tag: string;
        count: number;
        questionTypes: Set<string>;
        avgConfidence: number;
        totalConfidence: number;
        nonDefaultConfidenceCount: number;
        source: 'ai' | 'deterministic' | 'hybrid';
      }>();

      // Group deterministic trap tags separately
      const trapTagMap = new Map<string, {
        tagId: string;
        tagName: string;
        count: number;
        questionTypes: Set<string>;
        avgConfidence: number;
        totalConfidence: number;
        nonDefaultConfidenceCount: number;
        matchedSignals: string[];
      }>();

      for (const q of incorrectQuestions) {
        // Process AI-generated errorTag
        if (q.errorTag) {
          const existing = patternMap.get(q.errorTag) || {
            tag: q.errorTag,
            count: 0,
            questionTypes: new Set<string>(),
            avgConfidence: 0,
            totalConfidence: 0,
            nonDefaultConfidenceCount: 0,
            source: 'ai' as const,
          };

          existing.count += 1;
          existing.questionTypes.add(q.questionType);
          existing.totalConfidence += q.confidence || 0;
          // Track non-default confidence (confidence !== 3)
          if (q.confidence !== null && q.confidence !== undefined && q.confidence !== 3) {
            existing.nonDefaultConfidenceCount += 1;
          }

          patternMap.set(q.errorTag, existing);
        }

        // Process deterministic wrongChoiceTags (with safe type guard)
        const rawTags = q.wrongChoiceTags;
        const wrongTags = Array.isArray(rawTags) ? (rawTags as any) as TrapTagResult[] : null;
        if (wrongTags) {
          for (const tag of wrongTags) {
            if (!tag || typeof tag.tagId !== 'string') continue;

            const existing = trapTagMap.get(tag.tagId) || {
              tagId: tag.tagId,
              tagName: tag.tagName || 'Unknown',
              count: 0,
              questionTypes: new Set<string>(),
              avgConfidence: 0,
              totalConfidence: 0,
              nonDefaultConfidenceCount: 0,
              matchedSignals: [],
            };

            existing.count += 1;
            existing.questionTypes.add(q.questionType);
            existing.totalConfidence += q.confidence || 0;
            if (q.confidence !== null && q.confidence !== undefined && q.confidence !== 3) {
              existing.nonDefaultConfidenceCount += 1;
            }
            if (Array.isArray(tag.matchedSignals)) {
              existing.matchedSignals = Array.from(new Set([...existing.matchedSignals, ...(tag.matchedSignals || [])]));
            }

            trapTagMap.set(tag.tagId, existing);
          }
        }
      }

      // Convert to array and calculate averages
      const computeSeverityLabel = (occurrences: number): 'stabilizing' | 'medium' | 'high' => {
        if (occurrences >= 4) return 'high';
        if (occurrences >= 2) return 'medium';
        return 'stabilizing';
      };

      const patterns = Array.from(patternMap.values()).map((p) => ({
        errorTag: getDisplayName(p.tag),
        coreTagId: p.tag,
        occurrences: p.count,
        severity: computeSeverityLabel(p.count),
        questionTypes: Array.from(p.questionTypes),
        avgConfidence: p.count > 0 ? Math.round(p.totalConfidence / p.count) : 0,
        totalAttempts: p.count,
        nonDefaultConfidenceCount: p.nonDefaultConfidenceCount,
        source: p.source,
      })).sort((a, b) => b.occurrences - a.occurrences);

      // Generate AI insights for each pattern on-the-fly
      // Set AI logging context for pattern-mine so events get a proper endpoint
      try {
        setAiLogContext(req.userId, 'pattern-mine', { batchId: latestClosedBatch?.id });
        const patternsWithInsights = await Promise.all(patterns.map(async (p) => {
          // Get sample reflections for this pattern
          const sampleQuestions = await prisma.sessionQuestion.findMany({
            where: {
              session: { userId },
              isCorrect: false,
              errorTag: p.coreTagId,
            },
            select: {
              whyWrongAppealed: true
            },
            take: 3,
            orderBy: { id: 'desc' }
          });

          const sampleReflections = sampleQuestions
            .map(sq => sq.whyWrongAppealed)
            .filter((r): r is string => !!r);

          let aiInsight: string | undefined;
          let explanation: string | undefined;
          let whyThisHappens: { logicBreakdown?: string; mindHabit?: string } | undefined;
          let lsatExploitation: string | undefined;
          let prescription: string | undefined;

          if (sampleReflections.length > 0) {
            try {
              // Generate AI insight with updated schema (WHY THIS HAPPENS merged)
              // Pass deterministic severity as a hint so the model does not emit its own
              const insightData = await generatePatternInsight({
                patternName: p.errorTag,
                occurrences: p.occurrences,
                sampleReflections,
                // server-determined severity (backend is source of truth for pilot)
                // cast to any because generatePatternInsight accepts a subset in current impl
                // (model will ignore if not used)
                // @ts-ignore
                severityHint: p.severity,
              } as any);

              aiInsight = insightData.description;
              explanation = insightData.explanation;
              whyThisHappens = insightData.whyThisHappens;
              lsatExploitation = insightData.lsatExploitation;
              prescription = insightData.prescription;
            } catch (error) {
              console.error(`Failed to generate insight for ${p.errorTag}:`, error);
            }
          }

          return {
            ...p,
            aiInsight,
            explanation,
            whyThisHappens,
            lsatExploitation,
            prescription
          };
        }));

        // Replace patterns variable for response
        // (we'll continue below to compute trapTags and final response)
        // Attach generated insights
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        var _patternsWithInsights = patternsWithInsights;
      } finally {
        clearAiLogContext();
      }

      const trapTags = Array.from(trapTagMap.values()).map((t) => ({
        tagId: t.tagId,
        tagName: t.tagName,
        occurrences: t.count,
        severity: computeSeverityLabel(t.count),
        questionTypes: Array.from(t.questionTypes),
        avgConfidence: t.count > 0 ? Math.round(t.totalConfidence / t.count) : 0,
        totalAttempts: t.count,
        nonDefaultConfidenceCount: t.nonDefaultConfidenceCount,
        matchedSignals: t.matchedSignals.slice(0, 5),
      })).sort((a, b) => b.occurrences - a.occurrences);

      // DEV: Emit server-side first_batch_insights_viewed once per user when they view Insights after batch 1
      // Persist the "first viewed" flag on the User so the event survives restarts.
      try {
        const closedBatch1 = await prisma.batch.findFirst({ where: { userId, batchNumber: 1 } });
        if (closedBatch1) {
          const userRecord = await prisma.user.findUnique({ where: { id: userId }, select: { firstBatchInsightsViewed: true } });
          if (userRecord && !userRecord.firstBatchInsightsViewed) {
            // Set the durable flag before emitting telemetry to avoid races
            await prisma.user.update({ where: { id: userId }, data: { firstBatchInsightsViewed: true } });
            captureEvent('first_batch_insights_viewed', userId, {
              batch_number: 1,
              pattern_count: patterns.length,
              trap_tag_count: trapTags.length,
              timestamp: new Date().toISOString(),
            });
          }
        }
      } catch (err) {
        // ignore - purely telemetry
        console.warn('First-batch insights check failed:', err);
      }

      const finalPatterns = (typeof _patternsWithInsights !== 'undefined') ? _patternsWithInsights : patterns;
      const responsePayload = { patterns: finalPatterns, trapTags, batchContext };

      if (latestClosedBatch && !latestClosedBatch.insightsGenerated) {
        prisma.batch.update({
          where: { id: latestClosedBatch.id },
          data: {
            insightCardsOutput: responsePayload as any,
            insightsGenerated: true,
          },
        }).catch(err => console.error('Failed to cache insights:', err));
      }

      // Emit insights_viewed server-side — fires exactly when data is delivered to the client
      captureEvent('insights_viewed', userId, {
        user_id: userId,
        pattern_count: finalPatterns.length,
        trap_tag_count: trapTags.length,
        batchId: batchContext?.batchId || undefined,
        batch_number: batchContext?.batch_number || undefined,
        section_type: batchContext?.section_type || undefined,
        app_version: getAppVersion(),
        source: 'live',
        timestamp: new Date().toISOString(),
      });

      res.json(responsePayload);
    } catch (error) {
      console.error("Error fetching error patterns:", error);
      res.status(500).json({ error: "Failed to fetch error patterns" });
    }
  });

  /**
   * GET /api/insights/trends
   * Get performance trends over time
   */
  app.get("/api/insights/trends", async (req, res) => {
    try {
      const { userId } = req.query;

      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ error: "userId is required" });
      }

      // Get last 30 sessions
      const sessions = await prisma.session.findMany({
        where: {
          userId,
          status: "completed",
        },
        orderBy: {
          completedAt: "desc",
        },
        take: 30,
      });

      // Calculate trend data
      const trends = sessions.reverse().map((s) => {
        const accuracy = s.totalQuestions > 0
          ? Math.round((s.correctAnswers / s.totalQuestions) * 100)
          : 0;

        return {
          date: s.completedAt?.toISOString().split('T')[0] || "",
          accuracy,
          sessionType: s.sessionType,
          questionsAttempted: s.totalQuestions,
        };
      });

      res.json(trends);
    } catch (error) {
      console.error("Error fetching trends:", error);
      res.status(500).json({ error: "Failed to fetch trends" });
    }
  });

  /**
   * POST /api/backfill-analysis
   * Backfill AI analysis for all incorrect questions missing error tags (requires auth)
   */
  app.post("/api/backfill-analysis", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      // Get all incorrect questions needing analysis or tagging for this user
      const questionsToAnalyze = await prisma.sessionQuestion.findMany({
        where: {
          session: { userId: req.userId },
          isCorrect: false,
          whyWrongAppealed: { not: null },
          errorTag: null,
        },
        include: {
          session: true,
          lrQuestion: true,
          rcQuestion: true,
        },
        take: 50, // Limit to prevent timeout
      });

      if (questionsToAnalyze.length === 0) {
        return res.json({ message: "No questions to analyze", analyzed: 0 });
      }

      let analyzed = 0;
      const errors: string[] = [];

      for (const sq of questionsToAnalyze) {
        const question = (sq as any).lrQuestion || (sq as any).rcQuestion;
        if (!question || !sq.whyWrongAppealed) continue;

        const needsAiAnalysis = !sq.aiInsight || !sq.errorTag;

        try {
          let aiInsight = sq.aiInsight || "";
          let errorTag = sq.errorTag || "";

          if (needsAiAnalysis) {
            setAiLogContext(req.userId, 'backfillAnalysis', { batchId: sq.batchId || undefined, attemptId: sq.id });
            try {
              [aiInsight, errorTag] = await Promise.all([
                generateInlineInsight({
                  questionType: question.questionType,
                  questionText: question.questionText,
                  stimulus: 'stimulus' in question ? question.stimulus : undefined,
                  correctAnswer: question.correctAnswer,
                  selectedAnswer: sq.selectedAnswer || "",
                  whyWrongAppealed: sq.whyWrongAppealed,
                  whyRightDidntAppeal: sq.whyRightDidntAppeal || undefined,
                }),
                generateErrorTag({
                  questionType: question.questionType,
                  questionText: question.questionText,
                  stimulus: 'stimulus' in question ? question.stimulus : undefined,
                  whyWrongAppealed: sq.whyWrongAppealed,
                }),
              ]);
            } finally {
              clearAiLogContext();
            }
          }

          const reflectionTags = extractTrapTags(sq.whyWrongAppealed, question.questionType);

          const choiceExplanations = ('choiceExplanations' in question ? question.choiceExplanations : null) as ChoiceExplanations | null;
          const fullExplanation = ('explanation' in question ? question.explanation : null) as string | null;
          const wrongChoiceTags = extractTrapTagsForChoice(
            choiceExplanations,
            sq.selectedAnswer || "",
            question.correctAnswer,
            fullExplanation,
            question.questionType
          );

          const selectedChoice = (sq.selectedAnswer || "").toUpperCase() as keyof ChoiceExplanations;
          const systemExplanationExcerpt = choiceExplanations?.[selectedChoice]?.substring(0, 500) || aiInsight.substring(0, 500);

          await prisma.sessionQuestion.update({
            where: { id: sq.id },
            data: {
              aiInsight,
              errorTag,
              reflectionTags: reflectionTags.length > 0 ? (reflectionTags as any) : undefined,
              wrongChoiceTags: wrongChoiceTags.length > 0 ? (wrongChoiceTags as any) : undefined,
              systemExplanationExcerpt,
            },
          });

          analyzed++;
          console.log(`Backfill: question ${sq.id} -> ${errorTag}, reflection=${reflectionTags.length}, wrongChoice=${wrongChoiceTags.length} (using ${choiceExplanations?.[selectedChoice] ? 'choice-specific' : 'fallback'} explanation)`);
        } catch (aiError: any) {
          errors.push(`Question ${sq.id}: ${aiError.message}`);
          console.error(`Backfill failed for question ${sq.id}:`, aiError);
        }
      }

      res.json({
        message: `Analyzed ${analyzed} of ${questionsToAnalyze.length} questions`,
        analyzed,
        total: questionsToAnalyze.length,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error) {
      console.error("Backfill analysis error:", error);
      res.status(500).json({ error: "Failed to run backfill analysis" });
    }
  });

  // ==================== Dashboard APIs ====================

  /**
   * GET /api/dashboard/metrics
   * Get dashboard metrics for a user
   */
  app.get("/api/dashboard/metrics", async (req: Request, res: Response) => {
    try {
      // Prioritize authenticated userId from Supabase token
      const userId = req.userId || (req.query.userId as string);

      if (!userId) {
        return res.status(400).json({ error: "userId is required" });
      }

      // Issue 10: Exclude ghost sessions (started but 0 questions answered) so they
      // don't dilute Global Accuracy, LR Accuracy, or RC Accuracy.
      const allSessions = await prisma.session.findMany({
        where: {
          userId,
          OR: [
            { totalQuestions: { gt: 0 } },
            { isManualEntry: true },
          ],
        },
        orderBy: { startedAt: "desc" },
        take: 50,
      });

      // Get recent completed sessions for display
      const recentSessions = allSessions
        .filter(s => s.status === "completed")
        .slice(0, 5);

      // Calculate metrics from ALL sessions (including in-progress)
      const totalQuestions = allSessions.reduce((sum, s) => sum + s.totalQuestions, 0);
      const totalCorrect = allSessions.reduce((sum, s) => sum + s.correctAnswers, 0);
      const globalAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

      // LR and RC specific accuracy
      const lrSessions = allSessions.filter((s) => s.sessionType === "LR");
      const rcSessions = allSessions.filter((s) => s.sessionType === "RC");

      const lrQuestions = lrSessions.reduce((sum, s) => sum + s.totalQuestions, 0);
      const lrCorrect = lrSessions.reduce((sum, s) => sum + s.correctAnswers, 0);
      const lrAccuracy = lrQuestions > 0 ? Math.round((lrCorrect / lrQuestions) * 100) : 0;

      const rcQuestions = rcSessions.reduce((sum, s) => sum + s.totalQuestions, 0);
      const rcCorrect = rcSessions.reduce((sum, s) => sum + s.correctAnswers, 0);
      const rcAccuracy = rcQuestions > 0 ? Math.round((rcCorrect / rcQuestions) * 100) : 0;

      // Calculate REI (Reasoning Error Index) v1.1 - now uses EMA-smoothed overallReiValue
      // Fetch user's overallReiValue (EMA-smoothed) and current batch info
      const [userWithRei, currentBatch] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { overallReiValue: true }
        }),
        prisma.batch.findFirst({
          where: { userId },
          orderBy: { startedAt: 'desc' },
          select: { eligibleToSubmit: true, sectionType: true, reiScore: true }
        })
      ]);

      // Use EMA-smoothed overallReiValue instead of latest batch REI
      const rei = userWithRei?.overallReiValue !== null && userWithRei?.overallReiValue !== undefined
        ? Math.round(userWithRei.overallReiValue)
        : null;

      // Show "pending" ONLY if:
      // 1. We have never calculated a score (rei === null), OR
      // 2. The current batch is eligible to submit but hasn't been scored yet
      // This ensures we show existing scores even if a new batch has started
      const reiPending = (rei === null) || (currentBatch?.eligibleToSubmit === true && currentBatch?.reiScore === null);
      const sectionType = currentBatch?.sectionType || null;

      // Get recent review items for dashboard (limited to 4 for compact view)
      const recentReviewItems = await prisma.reviewItem.findMany({
        where: { userId, status: "active" },
        orderBy: { createdAt: "desc" },
        take: 4,
      });

      // Calculate skill metrics based on session data
      // These metrics represent different reasoning dimensions (0-100, higher is better)
      // All values are clamped to valid 0-100 range
      const clamp = (val: number) => Math.min(100, Math.max(0, Math.round(val)));

      const skillMetrics = {
        // Comprehension: based on RC accuracy
        comprehension: rcQuestions > 0 ? clamp((rcCorrect / rcQuestions) * 100) : 50,
        // Strategic Skills: weighted average of LR and RC with emphasis on consistency
        strategicSkills: totalQuestions > 0 ? clamp((totalCorrect / totalQuestions) * 100) : 50,
        // Decision Skills: inverse of error rate (100 - REI), clamped to valid range
        decisionSkills: rei !== null ? clamp(100 - rei) : 50,
        // Reasoning Discipline: based on LR accuracy
        reasoningDiscipline: lrQuestions > 0 ? clamp((lrCorrect / lrQuestions) * 100) : 50,
        // Confidence Calibration: placeholder based on global accuracy (would need confidence data)
        confidenceCalibration: clamp(globalAccuracy),
      };

      res.json({
        rei,
        reiPending,
        sectionType,
        globalAccuracy,
        lrAccuracy,
        rcAccuracy,
        recentSessions,
        recentReviewItems,
        skillMetrics,
      });
    } catch (error) {
      console.error("Error fetching dashboard metrics:", error);
      res.status(500).json({ error: "Failed to fetch dashboard metrics" });
    }
  });

  /**
   * GET /api/batch/:batchId/eligibility
   * Get eligibility status for a specific batch
   */
  app.get("/api/batch/:batchId/eligibility", async (req, res) => {
    try {
      const { batchId } = req.params;
      const status = await getEligibilityStatus(batchId);
      res.json(status);
    } catch (error) {
      console.error("Error fetching batch eligibility:", error);
      res.status(500).json({ error: "Failed to fetch batch eligibility" });
    }
  });

  return httpServer;
}
