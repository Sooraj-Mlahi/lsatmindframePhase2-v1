import { PrismaClient } from '@prisma/client';

// Validate database configuration - only Supabase via DIRECT_URL
if (!process.env.DIRECT_URL) {
  console.error('ERROR: DIRECT_URL environment variable is not set.');
  console.error('The application requires a Supabase database connection.');
  process.exit(1);
}

// Verify it's pointing to Supabase (not local/Replit DB)
if (!process.env.DIRECT_URL.includes('supabase')) {
  console.warn('WARNING: DIRECT_URL does not appear to point to Supabase.');
  console.warn('Ensure you are using the correct Supabase database connection string.');
}

// Create a singleton Prisma Client instance
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

// Verify database connection on startup
export async function verifyDatabaseConnection(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('Database connection verified: Connected to Supabase');

    // Apply lightweight runtime-safe schema fixes for optional dev migrations.
    // Ensure `firstBatchInsightsViewed` exists so server logic can persist it
    try {
      await prisma.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "firstBatchInsightsViewed" BOOLEAN NOT NULL DEFAULT false;');
      // Ensure no NULLs
      await prisma.$executeRawUnsafe('UPDATE "User" SET "firstBatchInsightsViewed" = false WHERE "firstBatchInsightsViewed" IS NULL;');
      console.log('Runtime migration: ensured User.firstBatchInsightsViewed column exists');
    } catch (mErr) {
      console.warn('Runtime migration for firstBatchInsightsViewed failed (non-fatal):', mErr?.message || mErr);
    }

    try {
      await prisma.$executeRawUnsafe('ALTER TABLE "SessionQuestion" ADD COLUMN IF NOT EXISTS "reflection2Target" TEXT;');
      console.log('Runtime migration: ensured SessionQuestion.reflection2Target column exists');
    } catch (mErr) {
      console.warn('Runtime migration for reflection2Target failed (non-fatal):', (mErr as any)?.message || mErr);
    }

    try {
      await prisma.$executeRawUnsafe('ALTER TABLE "SessionQuestion" ADD COLUMN IF NOT EXISTS "taxonomyVersion" TEXT;');
      await prisma.$executeRawUnsafe("ALTER TABLE \"SessionQuestion\" ALTER COLUMN \"taxonomyVersion\" SET DEFAULT '1.0';");
      await prisma.$executeRawUnsafe('UPDATE "SessionQuestion" SET "taxonomyVersion" = \'1.0\' WHERE "taxonomyVersion" IS NULL;');
      console.log('Runtime migration: ensured SessionQuestion.taxonomyVersion column exists with default 1.0');
    } catch (mErr) {
      console.warn('Runtime migration for taxonomyVersion failed (non-fatal):', (mErr as any)?.message || mErr);
    }

    return true;
  } catch (error) {
    console.error('Database connection failed:', error);
    return false;
  }
}
