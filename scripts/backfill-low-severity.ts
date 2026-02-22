import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function replaceLowSeverity(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(replaceLowSeverity);
  if (typeof obj === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'severity' && v === 'low') {
        out[k] = 'stabilizing';
      } else {
        out[k] = replaceLowSeverity(v);
      }
    }
    return out;
  }
  return obj;
}

async function runBackfill(dryRun = false) {
  console.log(`Starting backfill: convert JSON severity 'low' -> 'stabilizing' (dryRun=${dryRun})`);

  // Target columns that can contain serialized insight/pattern JSON
  const batches = await prisma.batch.findMany({
    where: {
      OR: [
        { insightCardsOutput: { not: null } },
        { patternReportOutput: { not: null } },
      ],
    },
    select: {
      id: true,
      insightCardsOutput: true,
      patternReportOutput: true,
    },
    take: 1000, // safety cap
  });

  let touched = 0;

  for (const b of batches) {
    const updates: any = {};
    let changed = false;

    if (b.insightCardsOutput) {
      const transformed = replaceLowSeverity(b.insightCardsOutput);
      if (JSON.stringify(transformed) !== JSON.stringify(b.insightCardsOutput)) {
        updates.insightCardsOutput = transformed;
        changed = true;
      }
    }

    if (b.patternReportOutput) {
      const transformed = replaceLowSeverity(b.patternReportOutput);
      if (JSON.stringify(transformed) !== JSON.stringify(b.patternReportOutput)) {
        updates.patternReportOutput = transformed;
        changed = true;
      }
    }

    if (changed) {
      touched += 1;
      console.log(`  Will update batch ${b.id}`);
      if (!dryRun) {
        await prisma.batch.update({ where: { id: b.id }, data: updates });
      }
    }
  }

  // Also scan SessionQuestion.snapshotBestTrapAnswers / reflectionTags / wrongChoiceTags
  const sqs = await prisma.sessionQuestion.findMany({
    where: {
      OR: [
        { reflectionTags: { not: null } },
        { wrongChoiceTags: { not: null } },
        { tagWeightsUsed: { not: null } },
      ],
    },
    select: { id: true, reflectionTags: true, wrongChoiceTags: true, tagWeightsUsed: true },
    take: 2000,
  });

  for (const sq of sqs) {
    const updates: any = {};
    let changed = false;

    if (sq.reflectionTags) {
      const transformed = replaceLowSeverity(sq.reflectionTags);
      if (JSON.stringify(transformed) !== JSON.stringify(sq.reflectionTags)) {
        updates.reflectionTags = transformed;
        changed = true;
      }
    }

    if (sq.wrongChoiceTags) {
      const transformed = replaceLowSeverity(sq.wrongChoiceTags);
      if (JSON.stringify(transformed) !== JSON.stringify(sq.wrongChoiceTags)) {
        updates.wrongChoiceTags = transformed;
        changed = true;
      }
    }

    if (sq.tagWeightsUsed) {
      const transformed = replaceLowSeverity(sq.tagWeightsUsed);
      if (JSON.stringify(transformed) !== JSON.stringify(sq.tagWeightsUsed)) {
        updates.tagWeightsUsed = transformed;
        changed = true;
      }
    }

    if (changed) {
      touched += 1;
      console.log(`  Will update sessionQuestion ${sq.id}`);
      if (!dryRun) {
        await prisma.sessionQuestion.update({ where: { id: sq.id }, data: updates });
      }
    }
  }

  console.log(`Backfill complete. Records touched: ${touched}`);
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dry = argv.includes('--dry') || argv.includes('-n');
  runBackfill(dry)
    .then(() => {
      console.log('Done');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Backfill failed:', err);
      process.exit(1);
    });
}

export { replaceLowSeverity, runBackfill };
