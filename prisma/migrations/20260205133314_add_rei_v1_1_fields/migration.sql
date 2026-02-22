-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "displayName" TEXT,
    "targetExamDate" TEXT,
    "subscriptionTier" TEXT NOT NULL DEFAULT 'free',

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'OPEN',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "reiScore" INTEGER,
    "insightsGenerated" BOOLEAN NOT NULL DEFAULT false,
    "batchNumber" INTEGER,
    "sectionType" TEXT,
    "eligibleToSubmit" BOOLEAN NOT NULL DEFAULT false,
    "reiVersion" TEXT,
    "reiSettingsSnapshot" JSONB,
    "patternReportOutput" JSONB,
    "insightCardsOutput" JSONB,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "correctAnswers" INTEGER NOT NULL DEFAULT 0,
    "timeSpent" INTEGER NOT NULL DEFAULT 0,
    "isManualEntry" BOOLEAN NOT NULL DEFAULT false,
    "prepTest" TEXT,
    "sectionNumber" INTEGER,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LRQuestion" (
    "id" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "stimulus" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "prepTest" TEXT NOT NULL,
    "section" INTEGER NOT NULL,
    "questionNumber" INTEGER NOT NULL,
    "answerChoices" JSONB NOT NULL,
    "correctAnswer" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "explanation" TEXT,
    "choiceExplanations" JSONB,
    "percentCorrect" INTEGER,
    "difficultyBars" INTEGER,
    "bestTrapAnswers" TEXT[],
    "answerPopularity" JSONB,

    CONSTRAINT "LRQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RCPassage" (
    "id" TEXT NOT NULL,
    "passageText" TEXT NOT NULL,
    "passageType" TEXT NOT NULL,
    "prepTest" TEXT NOT NULL,
    "section" INTEGER NOT NULL,

    CONSTRAINT "RCPassage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RCQuestion" (
    "id" TEXT NOT NULL,
    "passageId" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "questionNumber" INTEGER NOT NULL,
    "answerChoices" JSONB NOT NULL,
    "correctAnswer" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "explanation" TEXT,
    "choiceExplanations" JSONB,
    "percentCorrect" INTEGER,
    "difficultyBars" INTEGER,
    "bestTrapAnswers" TEXT[],
    "answerPopularity" JSONB,

    CONSTRAINT "RCQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionQuestion" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "batchId" TEXT,
    "lrQuestionId" TEXT,
    "rcQuestionId" TEXT,
    "questionType" TEXT NOT NULL,
    "prediction" TEXT,
    "selectedAnswer" TEXT,
    "confidence" INTEGER,
    "timeSpent" INTEGER NOT NULL DEFAULT 0,
    "whyWrongAppealed" TEXT,
    "whyRightDidntAppeal" TEXT,
    "actionToTake" TEXT,
    "aiInsight" TEXT,
    "errorTag" TEXT,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
    "reflectionTags" JSONB,
    "wrongChoiceTags" JSONB,
    "systemExplanationExcerpt" TEXT,
    "snapshotDifficultyBars" INTEGER,
    "snapshotBestTrapAnswers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "snapshotQuestionType" TEXT,
    "snapshotPassageId" TEXT,
    "snapshotPassageDifficulty" INTEGER,
    "acceptedTagIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tagWeightsUsed" JSONB,

    CONSTRAINT "SessionQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "prepTest" TEXT NOT NULL,
    "section" INTEGER NOT NULL,
    "questionNumber" INTEGER NOT NULL,
    "whyWrongAppealed" TEXT,
    "whyRightDidntAppeal" TEXT,
    "actionToTake" TEXT,
    "aiInsight" TEXT,
    "errorTag" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isManualEntry" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "endpoint" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "output" TEXT NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "AiLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Batch_userId_idx" ON "Batch"("userId");

-- CreateIndex
CREATE INDEX "Batch_status_idx" ON "Batch"("status");

-- CreateIndex
CREATE INDEX "Batch_userId_batchNumber_idx" ON "Batch"("userId", "batchNumber");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "RCQuestion_passageId_idx" ON "RCQuestion"("passageId");

-- CreateIndex
CREATE INDEX "SessionQuestion_sessionId_idx" ON "SessionQuestion"("sessionId");

-- CreateIndex
CREATE INDEX "SessionQuestion_batchId_idx" ON "SessionQuestion"("batchId");

-- CreateIndex
CREATE INDEX "SessionQuestion_lrQuestionId_idx" ON "SessionQuestion"("lrQuestionId");

-- CreateIndex
CREATE INDEX "SessionQuestion_rcQuestionId_idx" ON "SessionQuestion"("rcQuestionId");

-- CreateIndex
CREATE INDEX "ReviewItem_userId_idx" ON "ReviewItem"("userId");

-- CreateIndex
CREATE INDEX "AiLog_userId_idx" ON "AiLog"("userId");

-- CreateIndex
CREATE INDEX "AiLog_createdAt_idx" ON "AiLog"("createdAt");

-- CreateIndex
CREATE INDEX "AiLog_endpoint_idx" ON "AiLog"("endpoint");

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RCQuestion" ADD CONSTRAINT "RCQuestion_passageId_fkey" FOREIGN KEY ("passageId") REFERENCES "RCPassage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionQuestion" ADD CONSTRAINT "SessionQuestion_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionQuestion" ADD CONSTRAINT "SessionQuestion_lrQuestionId_fkey" FOREIGN KEY ("lrQuestionId") REFERENCES "LRQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionQuestion" ADD CONSTRAINT "SessionQuestion_rcQuestionId_fkey" FOREIGN KEY ("rcQuestionId") REFERENCES "RCQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionQuestion" ADD CONSTRAINT "SessionQuestion_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewItem" ADD CONSTRAINT "ReviewItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
