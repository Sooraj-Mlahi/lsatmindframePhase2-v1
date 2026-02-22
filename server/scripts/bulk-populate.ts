import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

interface ChoiceExp {
  A?: string;
  B?: string;
  C?: string;
  D?: string;
  E?: string;
}

function parseChoiceExp(explanation: string | undefined): ChoiceExp | null {
  if (!explanation) return null;
  const result: ChoiceExp = {};
  const text = explanation.replace(/\s+/g, ' ').trim();
  const choices = ['A', 'B', 'C', 'D', 'E'] as const;
  
  for (let i = 0; i < choices.length; i++) {
    const c = choices[i];
    const next = choices[i + 1];
    const pattern = next 
      ? new RegExp(`\\(${c}\\)\\s*([^]*?)(?=\\(${next}\\))`, 'i')
      : new RegExp(`\\(${c}\\)\\s*([^]*)$`, 'i');
    const m = text.match(pattern);
    const snippet = m?.[1]?.trim();
    if (snippet && snippet.length > 10) {
      result[c] = snippet.slice(0, 800);
    }
  }
  
  if (Object.keys(result).length < 2) {
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      for (const c of choices) {
        if (new RegExp(`^\\(${c}\\)|^${c}\\s+(is|was|does|merely)`, 'i').test(sentence.trim()) && !result[c] && sentence.length > 15) {
          result[c] = sentence.trim().slice(0, 800);
        }
      }
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

async function main() {
  console.log("🚀 Bulk Populating Explanations\n");
  
  const filesDir = path.join(process.cwd(), "System Questions Files");
  
  // Build lookup maps from JSON
  const lrMap = new Map<string, { exp: string; choiceExp: ChoiceExp | null }>();
  const rcMap = new Map<string, { exp: string; choiceExp: ChoiceExp | null }>();
  
  // Process LR files
  for (const file of ["LRbatch1.json", "LRbatch2.json"]) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) continue;
    
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    for (const pt of data) {
      for (const sec of pt.sections) {
        const sn = sec.section_number === "II" ? 2 : sec.section_number === "III" ? 3 : sec.section_number === "IV" ? 4 : parseInt(sec.section_number) || 1;
        for (const q of sec.questions) {
          if (q.explanation) {
            const key = `${pt.PrepTest}-${sn}-${q.question_number}`;
            lrMap.set(key, { exp: q.explanation, choiceExp: parseChoiceExp(q.explanation) });
          }
        }
      }
    }
  }
  
  // Process RC files
  for (const file of ["RCbatch1.json", "RCbatch2.json"]) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) continue;
    
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    for (const pt of data) {
      for (const sec of pt.sections) {
        const sn = sec.section_number === "I" ? 1 : sec.section_number === "II" ? 2 : sec.section_number === "III" ? 3 : parseInt(sec.section_number) || 1;
        for (const passage of sec.passages) {
          for (const q of passage.questions) {
            if (q.explanation) {
              const key = `${pt.PrepTest}-${sn}-${q.question_number}`;
              rcMap.set(key, { exp: q.explanation, choiceExp: parseChoiceExp(q.explanation) });
            }
          }
        }
      }
    }
  }
  
  console.log(`Loaded ${lrMap.size} LR explanations, ${rcMap.size} RC explanations from JSON\n`);
  
  // Batch update LR questions
  console.log("Updating LR questions...");
  const lrQuestions = await prisma.lRQuestion.findMany({
    select: { id: true, prepTest: true, section: true, questionNumber: true },
  });
  
  let lrUpdated = 0;
  for (const q of lrQuestions) {
    const key = `${q.prepTest}-${q.section}-${q.questionNumber}`;
    const data = lrMap.get(key);
    if (data) {
      await prisma.$executeRaw`
        UPDATE "LRQuestion" 
        SET explanation = ${data.exp}, 
            "choiceExplanations" = ${data.choiceExp ? JSON.stringify(data.choiceExp) : null}::jsonb
        WHERE id = ${q.id}
      `;
      lrUpdated++;
    }
  }
  console.log(`✅ Updated ${lrUpdated} LR questions`);
  
  // Batch update RC questions
  console.log("\nUpdating RC questions...");
  const rcQuestions = await prisma.rCQuestion.findMany({
    select: { id: true, questionNumber: true, passage: { select: { prepTest: true, section: true } } },
  });
  
  let rcUpdated = 0;
  for (const q of rcQuestions) {
    const key = `${q.passage.prepTest}-${q.passage.section}-${q.questionNumber}`;
    const data = rcMap.get(key);
    if (data) {
      await prisma.$executeRaw`
        UPDATE "RCQuestion" 
        SET explanation = ${data.exp}, 
            "choiceExplanations" = ${data.choiceExp ? JSON.stringify(data.choiceExp) : null}::jsonb
        WHERE id = ${q.id}
      `;
      rcUpdated++;
    }
  }
  console.log(`✅ Updated ${rcUpdated} RC questions`);
  
  // Verify
  console.log("\n" + "=".repeat(50));
  console.log("📊 FINAL COUNTS");
  console.log("=".repeat(50));
  
  const lrWithExp = await prisma.lRQuestion.count({ where: { explanation: { not: null } } });
  const lrWithChoice = await prisma.lRQuestion.count({ where: { choiceExplanations: { not: null as any } } });
  const lrTotal = await prisma.lRQuestion.count();
  
  const rcWithExp = await prisma.rCQuestion.count({ where: { explanation: { not: null } } });
  const rcWithChoice = await prisma.rCQuestion.count({ where: { choiceExplanations: { not: null as any } } });
  const rcTotal = await prisma.rCQuestion.count();
  
  console.log(`LR: ${lrWithExp}/${lrTotal} with explanation (${Math.round(lrWithExp/lrTotal*100)}%)`);
  console.log(`LR: ${lrWithChoice}/${lrTotal} with choiceExplanations (${Math.round(lrWithChoice/lrTotal*100)}%)`);
  console.log(`RC: ${rcWithExp}/${rcTotal} with explanation (${Math.round(rcWithExp/rcTotal*100)}%)`);
  console.log(`RC: ${rcWithChoice}/${rcTotal} with choiceExplanations (${Math.round(rcWithChoice/rcTotal*100)}%)`);
  
  const totalExp = lrWithChoice + rcWithChoice;
  const total = lrTotal + rcTotal;
  console.log(`\nCOMBINED: ${totalExp}/${total} with choiceExplanations (${Math.round(totalExp/total*100)}%)`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
