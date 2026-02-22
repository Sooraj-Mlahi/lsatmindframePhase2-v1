import { prisma } from '../db';
import { extractTrapTagsForChoice, type ChoiceExplanations } from '../trap-tag-service';

async function verifyDeterministicTagging() {
  console.log('=== Verify Deterministic Tagging Logic ===\n');
  
  const question = await prisma.lRQuestion.findFirst({
    where: {
      choiceExplanations: { not: null as any },
    },
    select: {
      id: true,
      prepTest: true,
      section: true,
      questionNumber: true,
      questionType: true,
      correctAnswer: true,
      explanation: true,
      choiceExplanations: true,
    },
  });
  
  if (!question) {
    console.error('No question found with choiceExplanations');
    await prisma.$disconnect();
    return;
  }
  
  console.log('--- Question Found ---');
  console.log(`ID: ${question.id}`);
  console.log(`Location: PT${question.prepTest} S${question.section} Q${question.questionNumber}`);
  console.log(`Type: ${question.questionType}`);
  console.log(`Correct Answer: ${question.correctAnswer}`);
  
  const choiceExplanations = question.choiceExplanations as ChoiceExplanations;
  console.log('\n--- All Choice Explanations Available ---');
  for (const [choice, explanation] of Object.entries(choiceExplanations)) {
    const preview = (explanation as string).substring(0, 80) + '...';
    console.log(`  ${choice}: "${preview}"`);
  }
  
  const wrongChoices = ['A', 'B', 'C', 'D', 'E'].filter(c => c !== question.correctAnswer.toUpperCase());
  const selectedWrongAnswer = wrongChoices.find(c => choiceExplanations[c as keyof ChoiceExplanations]) || wrongChoices[0];
  
  console.log(`\n--- Testing with Wrong Answer: "${selectedWrongAnswer}" ---`);
  
  const specificExplanation = choiceExplanations[selectedWrongAnswer as keyof ChoiceExplanations];
  console.log('\n*** CRITICAL: Explanation Text Used ***');
  console.log('-------------------------------------------');
  if (specificExplanation) {
    console.log(`Choice-Specific Text for (${selectedWrongAnswer}):`);
    console.log(`"${specificExplanation}"`);
  } else {
    console.log(`No choice-specific explanation for (${selectedWrongAnswer}) - would fall back to full explanation`);
  }
  console.log('-------------------------------------------');
  
  console.log('\n--- Full Explanation (NOT used when choice-specific exists) ---');
  const fullExplanationPreview = question.explanation?.substring(0, 200) || 'N/A';
  console.log(`"${fullExplanationPreview}..."`);
  
  console.log('\n--- Calling extractTrapTagsForChoice() ---');
  const tags = extractTrapTagsForChoice(
    choiceExplanations,
    selectedWrongAnswer,
    question.correctAnswer,
    question.explanation,
    question.questionType
  );
  
  console.log('\n--- Trap Tags Extracted ---');
  if (tags.length === 0) {
    console.log('No tags matched (confidence threshold not met)');
  } else {
    for (const tag of tags) {
      console.log(`  Tag: ${tag.tagName} (${tag.tagId})`);
      console.log(`    Confidence: ${(tag.confidence * 100).toFixed(0)}%`);
      console.log(`    Matched Signals: ${tag.matchedSignals.join(', ')}`);
    }
  }
  
  console.log('\n=== Verification Complete ===');
  console.log(`\nSUMMARY: The service used the ${specificExplanation ? 'CHOICE-SPECIFIC' : 'FALLBACK'} explanation for answer (${selectedWrongAnswer})`);
  
  await prisma.$disconnect();
}

verifyDeterministicTagging().catch((err) => {
  console.error('Script error:', err);
  prisma.$disconnect();
  process.exit(1);
});
