import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

interface AuditResults {
  timestamp: string;
  lrQuestions: {
    total: number;
    withChoiceExplanations: number;
    withBestTrapAnswers: number;
    withDifficultyBars: number;
    choiceExplanationsPercent: number;
    bestTrapAnswersPercent: number;
    difficultyBarsPercent: number;
  };
  rcQuestions: {
    total: number;
    withChoiceExplanations: number;
    withBestTrapAnswers: number;
    withDifficultyBars: number;
    choiceExplanationsPercent: number;
    bestTrapAnswersPercent: number;
    difficultyBarsPercent: number;
  };
  trapTagsTaxonomy: {
    accessible: boolean;
    valid: boolean;
    tagCount: number;
    version: string;
    error?: string;
  };
  sessions: {
    total: number;
    completed: number;
    withQuestions: number;
  };
  sessionQuestions: {
    total: number;
    withReflections: number;
    withAiInsight: number;
    withReflectionTags: number;
    withWrongChoiceTags: number;
  };
  batches: {
    total: number;
    open: number;
    closed: number;
    withReiScore: number;
  };
  reviewItems: {
    total: number;
    withAiInsight: number;
    withErrorTag: number;
  };
}

async function runAudit(): Promise<AuditResults> {
  console.log("🔍 Starting Backend Data Integrity Audit...\n");

  // LR Questions
  console.log("📊 Auditing LR Questions...");
  const lrTotal = await prisma.lRQuestion.count();
  const lrWithChoiceExp = await prisma.lRQuestion.count({
    where: { choiceExplanations: { not: null as any } },
  });
  const lrWithBestTrap = await prisma.lRQuestion.count({
    where: { bestTrapAnswers: { isEmpty: false } },
  });
  const lrWithDiffBars = await prisma.lRQuestion.count({
    where: { difficultyBars: { not: null } },
  });

  // RC Questions
  console.log("📊 Auditing RC Questions...");
  const rcTotal = await prisma.rCQuestion.count();
  const rcWithChoiceExp = await prisma.rCQuestion.count({
    where: { choiceExplanations: { not: null as any } },
  });
  const rcWithBestTrap = await prisma.rCQuestion.count({
    where: { bestTrapAnswers: { isEmpty: false } },
  });
  const rcWithDiffBars = await prisma.rCQuestion.count({
    where: { difficultyBars: { not: null } },
  });

  // Trap Tags Taxonomy
  console.log("📊 Validating Trap Tags Taxonomy...");
  let taxonomyResult = {
    accessible: false,
    valid: false,
    tagCount: 0,
    version: "",
    error: undefined as string | undefined,
  };

  try {
    const taxonomyPath = path.join(process.cwd(), "server", "data", "trap_tags_v1.json");
    const rawData = fs.readFileSync(taxonomyPath, "utf-8");
    const taxonomy = JSON.parse(rawData);
    taxonomyResult.accessible = true;
    taxonomyResult.valid = !!(taxonomy.tag_rules && Array.isArray(taxonomy.tag_rules));
    taxonomyResult.tagCount = taxonomy.tag_rules?.length || 0;
    taxonomyResult.version = taxonomy.taxonomy_version || "unknown";
  } catch (err: any) {
    taxonomyResult.error = err.message;
  }

  // Sessions
  console.log("📊 Auditing Sessions...");
  const sessionsTotal = await prisma.session.count();
  const sessionsCompleted = await prisma.session.count({
    where: { status: "completed" },
  });
  const sessionsWithQuestions = await prisma.session.count({
    where: { questions: { some: {} } },
  });

  // Session Questions
  console.log("📊 Auditing Session Questions...");
  const sqTotal = await prisma.sessionQuestion.count();
  const sqWithReflections = await prisma.sessionQuestion.count({
    where: {
      OR: [
        { whyWrongAppealed: { not: null } },
        { whyRightDidntAppeal: { not: null } },
      ],
    },
  });
  const sqWithAiInsight = await prisma.sessionQuestion.count({
    where: { aiInsight: { not: null } },
  });
  const sqWithReflectionTags = await prisma.sessionQuestion.count({
    where: { reflectionTags: { not: null as any } },
  });
  const sqWithWrongChoiceTags = await prisma.sessionQuestion.count({
    where: { wrongChoiceTags: { not: null as any } },
  });

  // Batches
  console.log("📊 Auditing Batches...");
  const batchesTotal = await prisma.batch.count();
  const batchesOpen = await prisma.batch.count({ where: { status: "OPEN" } });
  const batchesClosed = await prisma.batch.count({ where: { status: "CLOSED" } });
  const batchesWithRei = await prisma.batch.count({
    where: { reiScore: { not: null } },
  });

  // Review Items
  console.log("📊 Auditing Review Items...");
  const reviewTotal = await prisma.reviewItem.count();
  const reviewWithAiInsight = await prisma.reviewItem.count({
    where: { aiInsight: { not: null } },
  });
  const reviewWithErrorTag = await prisma.reviewItem.count({
    where: { errorTag: { not: null } },
  });

  const results: AuditResults = {
    timestamp: new Date().toISOString(),
    lrQuestions: {
      total: lrTotal,
      withChoiceExplanations: lrWithChoiceExp,
      withBestTrapAnswers: lrWithBestTrap,
      withDifficultyBars: lrWithDiffBars,
      choiceExplanationsPercent: lrTotal > 0 ? Math.round((lrWithChoiceExp / lrTotal) * 100) : 0,
      bestTrapAnswersPercent: lrTotal > 0 ? Math.round((lrWithBestTrap / lrTotal) * 100) : 0,
      difficultyBarsPercent: lrTotal > 0 ? Math.round((lrWithDiffBars / lrTotal) * 100) : 0,
    },
    rcQuestions: {
      total: rcTotal,
      withChoiceExplanations: rcWithChoiceExp,
      withBestTrapAnswers: rcWithBestTrap,
      withDifficultyBars: rcWithDiffBars,
      choiceExplanationsPercent: rcTotal > 0 ? Math.round((rcWithChoiceExp / rcTotal) * 100) : 0,
      bestTrapAnswersPercent: rcTotal > 0 ? Math.round((rcWithBestTrap / rcTotal) * 100) : 0,
      difficultyBarsPercent: rcTotal > 0 ? Math.round((rcWithDiffBars / rcTotal) * 100) : 0,
    },
    trapTagsTaxonomy: taxonomyResult,
    sessions: {
      total: sessionsTotal,
      completed: sessionsCompleted,
      withQuestions: sessionsWithQuestions,
    },
    sessionQuestions: {
      total: sqTotal,
      withReflections: sqWithReflections,
      withAiInsight: sqWithAiInsight,
      withReflectionTags: sqWithReflectionTags,
      withWrongChoiceTags: sqWithWrongChoiceTags,
    },
    batches: {
      total: batchesTotal,
      open: batchesOpen,
      closed: batchesClosed,
      withReiScore: batchesWithRei,
    },
    reviewItems: {
      total: reviewTotal,
      withAiInsight: reviewWithAiInsight,
      withErrorTag: reviewWithErrorTag,
    },
  };

  return results;
}

function printResults(results: AuditResults) {
  console.log("\n" + "=".repeat(60));
  console.log("📋 BACKEND DATA INTEGRITY AUDIT RESULTS");
  console.log("=".repeat(60));
  console.log(`Timestamp: ${results.timestamp}\n`);

  console.log("📚 LR QUESTIONS");
  console.log(`   Total: ${results.lrQuestions.total}`);
  console.log(`   With choiceExplanations: ${results.lrQuestions.withChoiceExplanations} (${results.lrQuestions.choiceExplanationsPercent}%)`);
  console.log(`   With bestTrapAnswers: ${results.lrQuestions.withBestTrapAnswers} (${results.lrQuestions.bestTrapAnswersPercent}%)`);
  console.log(`   With difficultyBars: ${results.lrQuestions.withDifficultyBars} (${results.lrQuestions.difficultyBarsPercent}%)`);

  console.log("\n📚 RC QUESTIONS");
  console.log(`   Total: ${results.rcQuestions.total}`);
  console.log(`   With choiceExplanations: ${results.rcQuestions.withChoiceExplanations} (${results.rcQuestions.choiceExplanationsPercent}%)`);
  console.log(`   With bestTrapAnswers: ${results.rcQuestions.withBestTrapAnswers} (${results.rcQuestions.bestTrapAnswersPercent}%)`);
  console.log(`   With difficultyBars: ${results.rcQuestions.withDifficultyBars} (${results.rcQuestions.difficultyBarsPercent}%)`);

  console.log("\n🏷️ TRAP TAGS TAXONOMY");
  console.log(`   Accessible: ${results.trapTagsTaxonomy.accessible ? "✓" : "✗"}`);
  console.log(`   Valid JSON: ${results.trapTagsTaxonomy.valid ? "✓" : "✗"}`);
  console.log(`   Tag Count: ${results.trapTagsTaxonomy.tagCount}`);
  console.log(`   Version: ${results.trapTagsTaxonomy.version}`);
  if (results.trapTagsTaxonomy.error) {
    console.log(`   Error: ${results.trapTagsTaxonomy.error}`);
  }

  console.log("\n📝 SESSIONS");
  console.log(`   Total: ${results.sessions.total}`);
  console.log(`   Completed: ${results.sessions.completed}`);
  console.log(`   With Questions: ${results.sessions.withQuestions}`);

  console.log("\n❓ SESSION QUESTIONS (Attempts)");
  console.log(`   Total: ${results.sessionQuestions.total}`);
  console.log(`   With Reflections: ${results.sessionQuestions.withReflections}`);
  console.log(`   With AI Insight: ${results.sessionQuestions.withAiInsight}`);
  console.log(`   With Reflection Tags: ${results.sessionQuestions.withReflectionTags}`);
  console.log(`   With Wrong Choice Tags: ${results.sessionQuestions.withWrongChoiceTags}`);

  console.log("\n📦 BATCHES");
  console.log(`   Total: ${results.batches.total}`);
  console.log(`   Open: ${results.batches.open}`);
  console.log(`   Closed: ${results.batches.closed}`);
  console.log(`   With REI Score: ${results.batches.withReiScore}`);

  console.log("\n📋 REVIEW ITEMS");
  console.log(`   Total: ${results.reviewItems.total}`);
  console.log(`   With AI Insight: ${results.reviewItems.withAiInsight}`);
  console.log(`   With Error Tag: ${results.reviewItems.withErrorTag}`);

  console.log("\n" + "=".repeat(60));
}

runAudit()
  .then((results) => {
    printResults(results);
    console.log("\n✅ Audit complete. Results logged above.");
  })
  .catch((err) => {
    console.error("❌ Audit failed:", err);
  })
  .finally(() => prisma.$disconnect());
