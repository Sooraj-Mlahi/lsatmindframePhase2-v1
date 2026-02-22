-- Add durable flag to track whether the user has viewed Insights for their first batch
ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "firstBatchInsightsViewed" BOOLEAN NOT NULL DEFAULT false;

-- Ensure existing rows have a deterministic value
UPDATE "User" SET "firstBatchInsightsViewed" = false WHERE "firstBatchInsightsViewed" IS NULL;