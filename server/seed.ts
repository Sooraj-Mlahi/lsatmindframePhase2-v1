import { prisma } from './db';
import * as fs from 'fs';
import * as path from 'path';

interface LRChoice {
  [key: string]: string;
}

interface LRQuestionData {
  question_number: number;
  stimulus: string;
  question_stem: string;
  choices: LRChoice;
  correct_answer: string;
  explanation?: string;
  is_scored: boolean;
  status: string;
}

interface LRSection {
  section_number: string;
  questions: LRQuestionData[];
}

interface LRBatch {
  PrepTest: string;
  part: string;
  sections: LRSection[];
}

interface RCQuestionData {
  question_number: number;
  question_stem: string;
  choices: LRChoice;
  correct_answer: string;
  explanation?: string;
  is_scored: boolean;
  status: string;
}

interface RCPassageData {
  passage_id: number;
  passage_topic: string;
  passage_text: string;
  questions: RCQuestionData[];
}

interface RCSection {
  section_number: string;
  passages: RCPassageData[];
}

interface RCBatch {
  PrepTest: string;
  part: string;
  sections: RCSection[];
}

async function seedLRQuestions(batch: LRBatch) {
  console.log(`Seeding LR questions from PrepTest ${batch.PrepTest}...`);

  for (const section of batch.sections) {
    for (const question of section.questions) {
      // Convert section number (e.g., "II") to integer
      let sectionNum: number;
      if (section.section_number === "I") sectionNum = 1;
      else if (section.section_number === "II") sectionNum = 2;
      else if (section.section_number === "III") sectionNum = 3;
      else if (section.section_number === "IV") sectionNum = 4;
      else sectionNum = parseInt(section.section_number) || 1;

      // Convert choices object to array format for JSON storage
      const choicesArray = Object.entries(question.choices).map(([id, text]) => ({
        id,
        text
      }));

      await prisma.lRQuestion.create({
        data: {
          questionText: question.question_stem,
          stimulus: question.stimulus,
          questionType: extractQuestionType(question.question_stem),
          prepTest: batch.PrepTest,
          section: sectionNum,
          questionNumber: question.question_number,
          answerChoices: choicesArray,
          correctAnswer: question.correct_answer,
          difficulty: "medium", // Default difficulty
        }
      });
    }
  }
}

async function seedRCQuestions(batch: RCBatch) {
  console.log(`Seeding RC questions from PrepTest ${batch.PrepTest}...`);

  for (const section of batch.sections) {
    for (const passageData of section.passages) {
      let sectionNum: number;
      if (section.section_number === "I") sectionNum = 1;
      else if (section.section_number === "II") sectionNum = 2;
      else if (section.section_number === "III") sectionNum = 3;
      else if (section.section_number === "IV") sectionNum = 4;
      else sectionNum = parseInt(section.section_number) || 1;

      // Create passage first
      const passage = await prisma.rCPassage.create({
        data: {
          passageText: passageData.passage_text,
          passageType: "Single", // Default to single for now
          prepTest: batch.PrepTest,
          section: sectionNum,
        }
      });

      // Create questions for this passage
      for (const question of passageData.questions) {
        const choicesArray = Object.entries(question.choices).map(([id, text]) => ({
          id,
          text
        }));

        await prisma.rCQuestion.create({
          data: {
            passageId: passage.id,
            questionText: question.question_stem,
            questionNumber: question.question_number,
            answerChoices: choicesArray,
            correctAnswer: question.correct_answer,
            questionType: extractRCQuestionType(question.question_stem),
          }
        });
      }
    }
  }
}

function extractQuestionType(questionStem: string): string {
  const stem = questionStem.toLowerCase();
  
  if (stem.includes('flaw')) return 'Flaw';
  if (stem.includes('strengthen')) return 'Strengthen';
  if (stem.includes('weaken')) return 'Weaken';
  if (stem.includes('assumption')) return 'Assumption';
  if (stem.includes('inference') || stem.includes('must be true')) return 'Inference';
  if (stem.includes('parallel')) return 'Parallel';
  if (stem.includes('conclusion')) return 'Main Point';
  if (stem.includes('principle')) return 'Principle';
  if (stem.includes('resolve') || stem.includes('paradox')) return 'Resolve';
  
  return 'Other';
}

function extractRCQuestionType(questionStem: string): string {
  const stem = questionStem.toLowerCase();
  
  if (stem.includes('main point') || stem.includes('main idea')) return 'Main Point';
  if (stem.includes('author') && stem.includes('attitude')) return 'Attitude';
  if (stem.includes('purpose')) return 'Purpose';
  if (stem.includes('inference') || stem.includes('infer')) return 'Inference';
  if (stem.includes('strengthen') || stem.includes('support')) return 'Strengthen';
  if (stem.includes('weaken')) return 'Weaken';
  if (stem.includes('application')) return 'Application';
  
  return 'Detail';
}

async function main() {
  console.log('Starting database seed...');

  // Clear existing data
  console.log('Clearing existing data...');
  await prisma.sessionQuestion.deleteMany({});
  await prisma.rCQuestion.deleteMany({});
  await prisma.rCPassage.deleteMany({});
  await prisma.lRQuestion.deleteMany({});
  await prisma.session.deleteMany({});
  await prisma.reviewItem.deleteMany({});

  // Load and seed LR questions
  const lrFiles = ['LRbatch1.json', 'LRbatch2.json'];
  for (const file of lrFiles) {
    const filePath = path.join(process.cwd(), 'System Questions Files', file);
    if (fs.existsSync(filePath)) {
      const data: LRBatch[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      for (const batch of data) {
        await seedLRQuestions(batch);
      }
    }
  }

  // Load and seed RC questions
  const rcFiles = ['RCbatch1.json', 'RCbatch2.json'];
  for (const file of rcFiles) {
    const filePath = path.join(process.cwd(), 'System Questions Files', file);
    if (fs.existsSync(filePath)) {
      const data: RCBatch[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      for (const batch of data) {
        await seedRCQuestions(batch);
      }
    }
  }

  // Count results
  const lrCount = await prisma.lRQuestion.count();
  const rcPassageCount = await prisma.rCPassage.count();
  const rcQuestionCount = await prisma.rCQuestion.count();

  console.log('\n✅ Seeding complete!');
  console.log(`   - ${lrCount} LR questions`);
  console.log(`   - ${rcPassageCount} RC passages`);
  console.log(`   - ${rcQuestionCount} RC questions`);
}

main()
  .catch((e) => {
    console.error('Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
