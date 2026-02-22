import { prisma } from '../db';
import { extractTrapTagsForChoice, ChoiceExplanations } from '../trap-tag-service';

async function testTagger() {
  console.log('=== Testing Deterministic Trap Tagger ===\n');

  // Fetch 2 LR and 1 RC questions with choiceExplanations
  const lrQuestions = await prisma.lRQuestion.findMany({
    where: { choiceExplanations: { not: null as any } },
    take: 2,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      prepTest: true,
      section: true,
      questionNumber: true,
      correctAnswer: true,
      questionType: true,
      explanation: true,
      choiceExplanations: true,
    }
  });

  const rcQuestions = await prisma.rCQuestion.findMany({
    where: { choiceExplanations: { not: null as any } },
    take: 1,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      questionNumber: true,
      correctAnswer: true,
      questionType: true,
      explanation: true,
      choiceExplanations: true,
      passageId: true,
    }
  });

  const allChoices = ['A', 'B', 'C', 'D', 'E'];
  let testNum = 0;

  console.log('--- LR Questions ---\n');
  
  for (const q of lrQuestions) {
    testNum++;
    const wrongChoices = allChoices.filter(c => c !== q.correctAnswer);
    const selectedWrong = wrongChoices[Math.floor(Math.random() * wrongChoices.length)];
    
    const choiceExp = q.choiceExplanations as ChoiceExplanations | null;
    const explanationText = choiceExp?.[selectedWrong as keyof ChoiceExplanations] || null;
    
    const tags = extractTrapTagsForChoice(
      choiceExp,
      selectedWrong,
      q.correctAnswer,
      q.explanation,
      q.questionType || undefined
    );

    console.log(`TEST ${testNum}: LR Question`);
    console.log(`  Question ID: ${q.id}`);
    console.log(`  Location: PT${q.prepTest} S${q.section} Q${q.questionNumber}`);
    console.log(`  Correct Answer: ${q.correctAnswer}`);
    console.log(`  Selected Wrong Answer: ${selectedWrong}`);
    console.log(`  Question Type: ${q.questionType || 'N/A'}`);
    console.log(`  Explanation Text: "${explanationText?.substring(0, 80) || 'None'}..."`);
    console.log(`  TAGS FOUND: ${tags.length > 0 ? tags.map(t => `${t.tagName} (${(t.confidence * 100).toFixed(0)}%)`).join(', ') : 'None'}`);
    if (tags.length > 0) {
      for (const tag of tags) {
        console.log(`    - ${tag.tagId}: matched signals: [${tag.matchedSignals.join(', ')}]`);
      }
    }
    console.log('');
  }

  console.log('--- RC Questions ---\n');
  
  for (const q of rcQuestions) {
    testNum++;
    const wrongChoices = allChoices.filter(c => c !== q.correctAnswer);
    const selectedWrong = wrongChoices[Math.floor(Math.random() * wrongChoices.length)];
    
    const choiceExp = q.choiceExplanations as ChoiceExplanations | null;
    const explanationText = choiceExp?.[selectedWrong as keyof ChoiceExplanations] || null;
    
    const tags = extractTrapTagsForChoice(
      choiceExp,
      selectedWrong,
      q.correctAnswer,
      q.explanation,
      q.questionType || undefined
    );

    console.log(`TEST ${testNum}: RC Question`);
    console.log(`  Question ID: ${q.id}`);
    console.log(`  Location: passageId=${q.passageId} Q${q.questionNumber}`);
    console.log(`  Correct Answer: ${q.correctAnswer}`);
    console.log(`  Selected Wrong Answer: ${selectedWrong}`);
    console.log(`  Question Type: ${q.questionType || 'N/A'}`);
    console.log(`  Explanation Text: "${explanationText?.substring(0, 80) || 'None'}..."`);
    console.log(`  TAGS FOUND: ${tags.length > 0 ? tags.map(t => `${t.tagName} (${(t.confidence * 100).toFixed(0)}%)`).join(', ') : 'None'}`);
    if (tags.length > 0) {
      for (const tag of tags) {
        console.log(`    - ${tag.tagId}: matched signals: [${tag.matchedSignals.join(', ')}]`);
      }
    }
    console.log('');
  }

  console.log('=== Test Complete ===');
  await prisma.$disconnect();
}

testTagger().catch((err) => {
  console.error('Script error:', err);
  prisma.$disconnect();
  process.exit(1);
});
