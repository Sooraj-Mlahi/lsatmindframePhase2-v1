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

async function mergeMetadata() {
  console.log('=== Merging Metadata ===\n');
  
  const filePath = path.join(process.cwd(), 'System Questions Files', 'LSAT_Questions_Metadata_1768841464283.json');
  
  if (!fs.existsSync(filePath)) {
    console.error('Metadata file not found:', filePath);
    return;
  }
  
  const metadata: QuestionMetadata[] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  console.log(`Loaded ${metadata.length} metadata records`);
  
  let lrUpdated = 0;
  let lrNotFound = 0;
  let rcUpdated = 0;
  let rcNotFound = 0;
  
  for (const record of metadata) {
    const section = parseSectionNumber(record.section_number);
    const analytics = record.analytics;
    
    if (record.module === 'LR') {
      try {
        const updated = await prisma.lRQuestion.updateMany({
          where: {
            prepTest: record.PrepTest,
            section: section,
            questionNumber: record.question_number,
          },
          data: {
            percentCorrect: analytics.percent_correct,
            difficultyBars: analytics.question_difficulty_bars,
            bestTrapAnswers: analytics.best_trap_answers || [],
            answerPopularity: analytics.answer_popularity as unknown as Prisma.InputJsonValue,
          },
        });
        
        if (updated.count > 0) {
          lrUpdated++;
          if (lrUpdated % 100 === 0) {
            console.log(`LR: Updated ${lrUpdated} questions...`);
          }
        } else {
          lrNotFound++;
          if (lrNotFound <= 10) {
            console.log(`LR not found: PT${record.PrepTest} S${section} Q${record.question_number}`);
          }
        }
      } catch (err) {
        console.error(`Error updating LR PT${record.PrepTest} S${section} Q${record.question_number}:`, err);
      }
    } else if (record.module === 'RC') {
      try {
        const rcQuestion = await prisma.rCQuestion.findFirst({
          where: {
            questionNumber: record.question_number,
            passage: {
              prepTest: record.PrepTest,
              section: section,
            },
          },
          include: { passage: true },
        });
        
        if (!rcQuestion) {
          rcNotFound++;
          if (rcNotFound <= 10) {
            console.log(`RC not found: PT${record.PrepTest} S${section} Q${record.question_number}`);
          }
          continue;
        }
        
        await prisma.rCQuestion.update({
          where: { id: rcQuestion.id },
          data: {
            percentCorrect: analytics.percent_correct,
            difficultyBars: analytics.question_difficulty_bars,
            bestTrapAnswers: analytics.best_trap_answers || [],
            answerPopularity: analytics.answer_popularity as unknown as Prisma.InputJsonValue,
          },
        });
        
        rcUpdated++;
        if (rcUpdated % 50 === 0) {
          console.log(`RC: Updated ${rcUpdated} questions...`);
        }
      } catch (err) {
        console.error(`Error updating RC PT${record.PrepTest} Q${record.question_number}:`, err);
      }
    }
  }
  
  console.log('\n=== Summary ===');
  console.log(`LR: Updated ${lrUpdated}, Not found ${lrNotFound}`);
  console.log(`RC: Updated ${rcUpdated}, Not found ${rcNotFound}`);
  
  const lrSample = await prisma.lRQuestion.findFirst({
    where: { bestTrapAnswers: { isEmpty: false } },
    select: {
      prepTest: true,
      section: true,
      questionNumber: true,
      percentCorrect: true,
      difficultyBars: true,
      bestTrapAnswers: true,
    },
  });
  
  console.log('\nSample updated LR question:', JSON.stringify(lrSample, null, 2));
  
  await prisma.$disconnect();
}

mergeMetadata().catch((err) => {
  console.error('Script error:', err);
  prisma.$disconnect();
  process.exit(1);
});
