import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

interface ChoiceExplanations {
  A?: string;
  B?: string;
  C?: string;
  D?: string;
  E?: string;
}

function parseChoiceExplanations(explanation: string | null | undefined): ChoiceExplanations | null {
  if (!explanation) return null;
  
  const result: ChoiceExplanations = {};
  const choices = ['A', 'B', 'C', 'D', 'E'] as const;
  
  // Normalize text
  const text = explanation.replace(/\s+/g, ' ').trim();
  
  // Strategy 1: Look for explicit (A), (B), etc. markers
  for (const choice of choices) {
    // Pattern: "(A) explanation text" - find text between (A) and next (B)/(C)/etc or end
    const pattern = new RegExp(`\\(${choice}\\)\\s*([^]*?)(?=\\([A-E]\\)|$)`, 'i');
    const match = text.match(pattern);
    if (match && match[1]) {
      const extracted = match[1].trim();
      if (extracted.length > 15) {
        result[choice] = extracted.slice(0, 600);
      }
    }
  }
  
  // Strategy 2: If strategy 1 didn't work well, look for sentence patterns
  if (Object.keys(result).length < 2) {
    // Split into sentences
    const sentences = text.split(/(?<=[.!?])\s+/);
    
    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      
      for (const choice of choices) {
        // Patterns like "A is...", "A merely...", "(A) is...", "Choice A..."
        const patterns = [
          new RegExp(`^\\(${choice}\\)`, 'i'),
          new RegExp(`^${choice}\\s+(is|was|does|merely|only|simply|restates|focuses|completely|correctly|incorrectly|distorts|repeats|ignores|overlooks|fails|asserts|assumes|suggests|implies|claims|states|provides|goes|cannot|could|would|contains|takes|presents|makes|has|gets|turns)\\b`, 'i'),
          new RegExp(`^Choice\\s+${choice}\\b`, 'i'),
          new RegExp(`^Answer\\s+${choice}\\b`, 'i'),
          new RegExp(`^Option\\s+${choice}\\b`, 'i'),
        ];
        
        for (const pattern of patterns) {
          if (pattern.test(trimmed) && !result[choice]) {
            // Get this sentence and possibly the next one for context
            const idx = sentences.indexOf(sentence);
            let fullText = trimmed;
            if (idx < sentences.length - 1 && sentences[idx + 1].length < 200) {
              // Include next sentence if it seems like a continuation
              const next = sentences[idx + 1].trim();
              if (!choices.some(c => new RegExp(`^\\(${c}\\)|^${c}\\s+(is|was|does)`, 'i').test(next))) {
                fullText += ' ' + next;
              }
            }
            if (fullText.length > 15) {
              result[choice] = fullText.slice(0, 600);
            }
            break;
          }
        }
      }
    }
  }
  
  return Object.keys(result).length > 0 ? result : null;
}

async function patchLRQuestions() {
  console.log("🔧 Patching LR Questions...\n");
  
  const questions = await prisma.lRQuestion.findMany({
    where: {
      OR: [
        { choiceExplanations: { equals: null as any } },
        { choiceExplanations: { equals: {} } },
      ],
      explanation: { not: null },
    },
    select: {
      id: true,
      explanation: true,
      questionNumber: true,
    },
  });
  
  console.log(`Found ${questions.length} LR questions to patch`);
  
  let updated = 0;
  let failed = 0;
  
  for (const q of questions) {
    const parsed = parseChoiceExplanations(q.explanation);
    if (parsed && Object.keys(parsed).length > 0) {
      await prisma.lRQuestion.update({
        where: { id: q.id },
        data: { choiceExplanations: parsed as any },
      });
      updated++;
    } else {
      failed++;
    }
  }
  
  console.log(`✅ LR: Updated ${updated}, Failed to parse ${failed}`);
  return { updated, failed };
}

async function patchRCQuestions() {
  console.log("\n🔧 Patching RC Questions...\n");
  
  const questions = await prisma.rCQuestion.findMany({
    where: {
      OR: [
        { choiceExplanations: { equals: null as any } },
        { choiceExplanations: { equals: {} } },
      ],
      explanation: { not: null },
    },
    select: {
      id: true,
      explanation: true,
      questionNumber: true,
    },
  });
  
  console.log(`Found ${questions.length} RC questions to patch`);
  
  let updated = 0;
  let failed = 0;
  
  for (const q of questions) {
    const parsed = parseChoiceExplanations(q.explanation);
    if (parsed && Object.keys(parsed).length > 0) {
      await prisma.rCQuestion.update({
        where: { id: q.id },
        data: { choiceExplanations: parsed as any },
      });
      updated++;
    } else {
      failed++;
    }
  }
  
  console.log(`✅ RC: Updated ${updated}, Failed to parse ${failed}`);
  return { updated, failed };
}

async function verifyResults() {
  console.log("\n" + "=".repeat(50));
  console.log("📊 VERIFICATION");
  console.log("=".repeat(50));
  
  const lrTotal = await prisma.lRQuestion.count();
  const lrWithExp = await prisma.lRQuestion.count({
    where: { 
      choiceExplanations: { not: null as any },
      NOT: { choiceExplanations: { equals: {} } }
    },
  });
  
  const rcTotal = await prisma.rCQuestion.count();
  const rcWithExp = await prisma.rCQuestion.count({
    where: { 
      choiceExplanations: { not: null as any },
      NOT: { choiceExplanations: { equals: {} } }
    },
  });
  
  console.log(`LR Questions: ${lrWithExp}/${lrTotal} with choiceExplanations (${Math.round(lrWithExp/lrTotal*100)}%)`);
  console.log(`RC Questions: ${rcWithExp}/${rcTotal} with choiceExplanations (${Math.round(rcWithExp/rcTotal*100)}%)`);
  
  // Sample output
  console.log("\n📝 Sample parsed explanations:");
  const sample = await prisma.lRQuestion.findFirst({
    where: { 
      choiceExplanations: { not: null as any },
      NOT: { choiceExplanations: { equals: {} } }
    },
    select: { questionNumber: true, choiceExplanations: true },
  });
  if (sample) {
    console.log(`Q${sample.questionNumber}:`, JSON.stringify(sample.choiceExplanations, null, 2).slice(0, 500));
  }
}

async function main() {
  console.log("🚀 Starting Explanation Parsing Patch\n");
  console.log("=".repeat(50));
  
  await patchLRQuestions();
  await patchRCQuestions();
  await verifyResults();
  
  console.log("\n✅ Patch complete!");
}

main()
  .catch((err) => console.error("❌ Patch failed:", err))
  .finally(() => prisma.$disconnect());
