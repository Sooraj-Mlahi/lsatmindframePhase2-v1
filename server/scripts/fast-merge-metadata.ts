import { prisma } from '../db';
import * as fs from 'fs';
import * as path from 'path';
import type { Prisma } from '@prisma/client';

interface AnswerPopularity {
  answer: string;
  popularity_percent: number;
  avg_score: number | null;
  is_correct: boolean;
}

interface QuestionMetadata {
  PrepTest: string;
  section_number: string;
  passage_number?: number;
  question_number: number;
  module: "LR" | "RC";
  analytics: {
    percent_correct: number;
    question_difficulty_bars: number;
    passage_difficulty_bars?: number;
    best_trap_answers: string[];
    answer_popularity: AnswerPopularity[];
    question_type_internal: string | null;
    question_type_internal_all: string[];
  };
}

function parseSectionNumber(sectionNum: string): number {
  const romanToInt: Record<string, number> = {
    'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5
  };
  if (romanToInt[sectionNum]) {
    return romanToInt[sectionNum];
  }
  const parsed = parseInt(sectionNum);
  return isNaN(parsed) ? 1 : parsed;
}

async function fastMergeMetadata() {
  console.log('=== Fast Metadata Merge ===\n');
  
  const filePath = path.join(process.cwd(), 'System Questions Files', 'LSAT_Questions_Metadata_1768841464283.json');
  
  if (!fs.existsSync(filePath)) {
    console.error('Metadata file not found:', filePath);
    return;
  }
  
  const metadata: QuestionMetadata[] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  console.log(`Loaded ${metadata.length} metadata records`);
  
  const lrRecords = metadata.filter(m => m.module === 'LR');
  const rcRecords = metadata.filter(m => m.module === 'RC');
  console.log(`LR: ${lrRecords.length}, RC: ${rcRecords.length}`);

  // Get all LR questions
  const allLR = await prisma.lRQuestion.findMany({
    select: { id: true, prepTest: true, section: true, questionNumber: true }
  });
  console.log(`Found ${allLR.length} LR questions in DB`);

  // Create lookup map
  const lrMap = new Map<string, string>();
  for (const q of allLR) {
    const key = `${q.prepTest}-${q.section}-${q.questionNumber}`;
    lrMap.set(key, q.id);
  }

  // Batch update LR
  let lrUpdated = 0;
  const BATCH_SIZE = 50;
  
  for (let i = 0; i < lrRecords.length; i += BATCH_SIZE) {
    const batch = lrRecords.slice(i, i + BATCH_SIZE);
    const updates = [];
    
    for (const record of batch) {
      const section = parseSectionNumber(record.section_number);
      const key = `${record.PrepTest}-${section}-${record.question_number}`;
      const id = lrMap.get(key);
      
      if (id) {
        updates.push(
          prisma.lRQuestion.update({
            where: { id },
            data: {
              percentCorrect: record.analytics.percent_correct,
              difficultyBars: record.analytics.question_difficulty_bars,
              bestTrapAnswers: record.analytics.best_trap_answers || [],
              answerPopularity: record.analytics.answer_popularity as unknown as Prisma.InputJsonValue,
            },
          })
        );
      }
    }
    
    if (updates.length > 0) {
      await Promise.all(updates);
      lrUpdated += updates.length;
    }
    
    if ((i + BATCH_SIZE) % 200 === 0 || i + BATCH_SIZE >= lrRecords.length) {
      console.log(`LR: ${lrUpdated} updated...`);
    }
  }

  // Get all RC questions with passage info
  const allRC = await prisma.rCQuestion.findMany({
    select: { id: true, questionNumber: true, passage: { select: { prepTest: true, section: true } } }
  });
  console.log(`Found ${allRC.length} RC questions in DB`);

  // Create RC lookup map
  const rcMap = new Map<string, string>();
  for (const q of allRC) {
    if (q.passage) {
      const key = `${q.passage.prepTest}-${q.passage.section}-${q.questionNumber}`;
      rcMap.set(key, q.id);
    }
  }

  // Batch update RC
  let rcUpdated = 0;
  
  for (let i = 0; i < rcRecords.length; i += BATCH_SIZE) {
    const batch = rcRecords.slice(i, i + BATCH_SIZE);
    const updates = [];
    
    for (const record of batch) {
      const section = parseSectionNumber(record.section_number);
      const key = `${record.PrepTest}-${section}-${record.question_number}`;
      const id = rcMap.get(key);
      
      if (id) {
        updates.push(
          prisma.rCQuestion.update({
            where: { id },
            data: {
              percentCorrect: record.analytics.percent_correct,
              difficultyBars: record.analytics.question_difficulty_bars,
              bestTrapAnswers: record.analytics.best_trap_answers || [],
              answerPopularity: record.analytics.answer_popularity as unknown as Prisma.InputJsonValue,
            },
          })
        );
      }
    }
    
    if (updates.length > 0) {
      await Promise.all(updates);
      rcUpdated += updates.length;
    }
    
    if ((i + BATCH_SIZE) % 100 === 0 || i + BATCH_SIZE >= rcRecords.length) {
      console.log(`RC: ${rcUpdated} updated...`);
    }
  }

  console.log('\n=== Summary ===');
  console.log(`LR: Updated ${lrUpdated}`);
  console.log(`RC: Updated ${rcUpdated}`);

  await prisma.$disconnect();
}

fastMergeMetadata().catch((err) => {
  console.error('Script error:', err);
  prisma.$disconnect();
  process.exit(1);
});
