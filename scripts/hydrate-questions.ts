import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

const ROMAN_TO_INT: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };

function parseChoiceExplanations(fullExplanation: string): Record<string, string> | null {
  const seen = new Set<string>();
  const segments: Array<{ letter: string; start: number }> = [];

  const choicePattern = /\(([A-E])\)/g;
  let match;
  while ((match = choicePattern.exec(fullExplanation)) !== null) {
    const letter = match[1];
    if (!seen.has(letter)) {
      seen.add(letter);
      segments.push({ letter, start: match.index });
    }
  }

  if (segments.length < 3) return null;
  segments.sort((a, b) => a.start - b.start);

  const result: Record<string, string> = {};
  for (let i = 0; i < segments.length; i++) {
    const start = segments[i].start;
    const end = i + 1 < segments.length ? segments[i + 1].start : fullExplanation.length;
    const text = fullExplanation.substring(start, end).trim();
    if (text.length > 10) result[segments[i].letter] = text;
  }

  return Object.keys(result).length >= 2 ? result : null;
}

function makeKey(prepTest: string | number, section: number, questionNumber: number): string {
  return `${String(prepTest)}|${section}|${questionNumber}`;
}

interface HydrationData {
  explanation?: string;
  choiceExplanations?: Record<string, string>;
  bestTrapAnswers?: string[];
  percentCorrect?: number;
  difficultyBars?: number;
  answerPopularity?: any[];
}

async function main() {
  console.log('='.repeat(80));
  console.log('DATABASE HYDRATION FROM SYSTEM JSON FILES');
  console.log('='.repeat(80));

  const lrMap = new Map<string, HydrationData>();
  const rcMap = new Map<string, HydrationData>();

  for (const file of ['System Questions Files/LRbatch1.json', 'System Questions Files/LRbatch2.json']) {
    const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf-8'));
    for (const pt of data) {
      for (const sec of pt.sections) {
        const sectionInt = ROMAN_TO_INT[sec.section_number];
        if (!sectionInt || !sec.questions) continue;
        for (const q of sec.questions) {
          const key = makeKey(pt.PrepTest, sectionInt, q.question_number);
          lrMap.set(key, {
            explanation: q.explanation || undefined,
            choiceExplanations: q.explanation ? parseChoiceExplanations(q.explanation) || undefined : undefined,
          });
        }
      }
    }
  }

  for (const file of ['System Questions Files/RCbatch1.json', 'System Questions Files/RCbatch2.json']) {
    const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf-8'));
    for (const pt of data) {
      for (const sec of pt.sections) {
        const sectionInt = ROMAN_TO_INT[sec.section_number];
        if (!sectionInt || !sec.passages) continue;
        for (const passage of sec.passages) {
          for (const q of passage.questions) {
            const key = makeKey(pt.PrepTest, sectionInt, q.question_number);
            rcMap.set(key, {
              explanation: q.explanation || undefined,
              choiceExplanations: q.explanation ? parseChoiceExplanations(q.explanation) || undefined : undefined,
            });
          }
        }
      }
    }
  }

  console.log(`Loaded ${lrMap.size} LR questions from batch JSONs`);
  console.log(`Loaded ${rcMap.size} RC questions from batch JSONs`);

  const metadata = JSON.parse(
    fs.readFileSync(path.resolve('System Questions Files/LSAT_Questions_Metadata_1768841464283.json'), 'utf-8')
  );

  for (const m of metadata) {
    const sectionInt = ROMAN_TO_INT[m.section_number];
    if (!sectionInt) continue;
    const key = makeKey(m.PrepTest, sectionInt, m.question_number);
    const targetMap = m.module === 'LR' ? lrMap : m.module === 'RC' ? rcMap : null;
    if (!targetMap) continue;

    const existing = targetMap.get(key) || {};
    if (m.analytics.best_trap_answers?.length > 0) existing.bestTrapAnswers = m.analytics.best_trap_answers;
    if (m.analytics.percent_correct != null) existing.percentCorrect = m.analytics.percent_correct;
    if (m.analytics.question_difficulty_bars != null) existing.difficultyBars = m.analytics.question_difficulty_bars;
    if (m.analytics.answer_popularity?.length > 0) existing.answerPopularity = m.analytics.answer_popularity;
    targetMap.set(key, existing);
  }

  console.log(`Combined LR entries: ${lrMap.size}`);
  console.log(`Combined RC entries: ${rcMap.size}`);

  const allLR: Array<{ id: string; prepTest: string; section: number; questionNumber: number }> =
    await prisma.$queryRaw`SELECT id, "prepTest", section, "questionNumber" FROM "LRQuestion"`;
  const allRC: Array<{ id: string; questionNumber: number; prepTest: string; section: number }> =
    await prisma.$queryRaw`
      SELECT rq.id, rq."questionNumber", rp."prepTest", rp.section
      FROM "RCQuestion" rq JOIN "RCPassage" rp ON rq."passageId" = rp.id
    `;

  console.log(`\nDB has ${allLR.length} LR questions and ${allRC.length} RC questions\n`);

  const columnsHydrated = new Set<string>();

  async function bulkUpdate(
    tableName: string,
    dbRows: Array<{ id: string; prepTest: string; section: number; questionNumber: number }>,
    hydrationMap: Map<string, HydrationData>
  ): Promise<{ updated: number; skipped: number }> {
    let updated = 0;
    let skipped = 0;

    const matched: Array<{ id: string; data: HydrationData }> = [];
    for (const row of dbRows) {
      const key = makeKey(row.prepTest, row.section, row.questionNumber);
      const data = hydrationMap.get(key);
      if (data && Object.keys(data).some(k => (data as any)[k] !== undefined)) {
        matched.push({ id: row.id, data });
      } else {
        skipped++;
      }
    }

    const CHUNK = 200;
    for (let i = 0; i < matched.length; i += CHUNK) {
      const chunk = matched.slice(i, i + CHUNK);

      const valuesRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const item of chunk) {
        const d = item.data;
        valuesRows.push(`($${pIdx++}::text, $${pIdx++}::text, $${pIdx++}::jsonb, $${pIdx++}::text[], $${pIdx++}::int, $${pIdx++}::int, $${pIdx++}::jsonb)`);
        params.push(
          item.id,
          d.explanation || null,
          d.choiceExplanations ? JSON.stringify(d.choiceExplanations) : null,
          d.bestTrapAnswers || null,
          d.percentCorrect ?? null,
          d.difficultyBars ?? null,
          d.answerPopularity ? JSON.stringify(d.answerPopularity) : null,
        );
      }

      if (chunk[0].data.explanation !== undefined) columnsHydrated.add('explanation');
      if (chunk[0].data.choiceExplanations !== undefined) columnsHydrated.add('choiceExplanations');
      if (chunk[0].data.bestTrapAnswers !== undefined) columnsHydrated.add('bestTrapAnswers');
      if (chunk[0].data.percentCorrect !== undefined) columnsHydrated.add('percentCorrect');
      if (chunk[0].data.difficultyBars !== undefined) columnsHydrated.add('difficultyBars');
      if (chunk[0].data.answerPopularity !== undefined) columnsHydrated.add('answerPopularity');

      const sql = `
        UPDATE "${tableName}" AS t SET
          explanation = COALESCE(v.explanation, t.explanation),
          "choiceExplanations" = COALESCE(v.choice_explanations, t."choiceExplanations"),
          "bestTrapAnswers" = COALESCE(v.best_trap_answers, t."bestTrapAnswers"),
          "percentCorrect" = COALESCE(v.percent_correct, t."percentCorrect"),
          "difficultyBars" = COALESCE(v.difficulty_bars, t."difficultyBars"),
          "answerPopularity" = COALESCE(v.answer_popularity, t."answerPopularity")
        FROM (VALUES ${valuesRows.join(',\n')})
        AS v(qid, explanation, choice_explanations, best_trap_answers, percent_correct, difficulty_bars, answer_popularity)
        WHERE t.id = v.qid
      `;

      await prisma.$executeRawUnsafe(sql, ...params);
      updated += chunk.length;
      process.stdout.write(`\r  ${tableName}: ${updated}/${matched.length} updated`);
    }

    if (matched.length > 0) console.log();
    return { updated, skipped };
  }

  for (const item of [...lrMap.values(), ...rcMap.values()]) {
    if (item.explanation !== undefined) columnsHydrated.add('explanation');
    if (item.choiceExplanations !== undefined) columnsHydrated.add('choiceExplanations');
    if (item.bestTrapAnswers !== undefined) columnsHydrated.add('bestTrapAnswers');
    if (item.percentCorrect !== undefined) columnsHydrated.add('percentCorrect');
    if (item.difficultyBars !== undefined) columnsHydrated.add('difficultyBars');
    if (item.answerPopularity !== undefined) columnsHydrated.add('answerPopularity');
  }

  console.log('Hydrating LR questions...');
  const lrResult = await bulkUpdate('LRQuestion', allLR, lrMap);

  console.log('Hydrating RC questions...');
  const rcResult = await bulkUpdate('RCQuestion', allRC, rcMap);

  console.log('\n' + '='.repeat(80));
  console.log('HYDRATION SUMMARY');
  console.log('='.repeat(80));
  console.log(`LR Questions Matched: ${lrResult.updated} | Skipped: ${lrResult.skipped}`);
  console.log(`RC Questions Matched: ${rcResult.updated} | Skipped: ${rcResult.skipped}`);
  console.log(`Total Questions Matched: ${lrResult.updated + rcResult.updated} | Columns Hydrated: [${Array.from(columnsHydrated).join(', ')}] | Questions Skipped: ${lrResult.skipped + rcResult.skipped}`);
  console.log('='.repeat(80));

  await prisma.$disconnect();
}

main().catch(err => {
  console.error('Hydration script failed:', err);
  process.exit(1);
});
