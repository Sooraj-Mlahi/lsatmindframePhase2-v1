import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

interface ChoiceExplanations {
  A?: string;
  B?: string;
  C?: string;
  D?: string;
  E?: string;
}

function parseChoiceExplanations(explanation: string | undefined): ChoiceExplanations | null {
  if (!explanation) return null;
  
  const result: ChoiceExplanations = {};
  const choices = ['A', 'B', 'C', 'D', 'E'] as const;
  const text = explanation.replace(/\s+/g, ' ').trim();
  
  // Split by choice markers (A), (B), etc.
  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i];
    const nextChoice = choices[i + 1];
    
    // Find text between (X) and next (Y) or end
    let pattern: RegExp;
    if (nextChoice) {
      pattern = new RegExp(`\\(${choice}\\)\\s*([^]*?)(?=\\(${nextChoice}\\))`, 'i');
    } else {
      pattern = new RegExp(`\\(${choice}\\)\\s*([^]*)$`, 'i');
    }
    
    const match = text.match(pattern);
    if (match && match[1]) {
      const extracted = match[1].trim();
      if (extracted.length > 10) {
        result[choice] = extracted.slice(0, 800);
      }
    }
  }
  
  // Fallback: sentence-based parsing
  if (Object.keys(result).length < 2) {
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      for (const choice of choices) {
        const patterns = [
          new RegExp(`^\\(${choice}\\)`, 'i'),
          new RegExp(`^${choice}\\s+(is|was|does|merely|only|simply|restates|focuses|correctly|incorrectly|distorts|repeats|ignores|overlooks|fails|goes|cannot|could|would|provides|presents|contains|takes|makes|gets|turns|assumes|suggests|claims|states|asserts)\\b`, 'i'),
        ];
        for (const pattern of patterns) {
          if (pattern.test(trimmed) && !result[choice] && trimmed.length > 15) {
            result[choice] = trimmed.slice(0, 800);
            break;
          }
        }
      }
    }
  }
  
  return Object.keys(result).length > 0 ? result : null;
}

async function populateLRExplanations() {
  console.log("📄 Populating LR explanations from JSON files...\n");
  
  const filesDir = path.join(process.cwd(), "System Questions Files");
  const files = ["LRbatch1.json", "LRbatch2.json"];
  
  let updated = 0;
  let notFound = 0;
  
  for (const file of files) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) continue;
    
    console.log(`Processing ${file}...`);
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    
    for (const prepTest of data) {
      for (const section of prepTest.sections) {
        const sectionNum = section.section_number === "II" ? 2 : 
                          section.section_number === "III" ? 3 : 
                          section.section_number === "IV" ? 4 : 
                          parseInt(section.section_number) || 1;
        
        for (const q of section.questions) {
          if (!q.explanation) continue;
          
          const choiceExp = parseChoiceExplanations(q.explanation);
          
          // Find and update the question
          const dbQuestion = await prisma.lRQuestion.findFirst({
            where: {
              prepTest: prepTest.PrepTest,
              section: sectionNum,
              questionNumber: q.question_number,
            },
          });
          
          if (dbQuestion) {
            await prisma.lRQuestion.update({
              where: { id: dbQuestion.id },
              data: {
                explanation: q.explanation,
                choiceExplanations: choiceExp as any,
              },
            });
            updated++;
          } else {
            notFound++;
          }
        }
      }
    }
  }
  
  console.log(`✅ LR: Updated ${updated}, Not found in DB ${notFound}`);
  return updated;
}

async function populateRCExplanations() {
  console.log("\n📄 Populating RC explanations from JSON files...\n");
  
  const filesDir = path.join(process.cwd(), "System Questions Files");
  const files = ["RCbatch1.json", "RCbatch2.json"];
  
  let updated = 0;
  let notFound = 0;
  
  for (const file of files) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) continue;
    
    console.log(`Processing ${file}...`);
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    
    for (const prepTest of data) {
      for (const section of prepTest.sections) {
        const sectionNum = section.section_number === "I" ? 1 :
                          section.section_number === "II" ? 2 : 
                          section.section_number === "III" ? 3 : 
                          parseInt(section.section_number) || 1;
        
        for (const passage of section.passages) {
          // Find the passage in DB
          const dbPassage = await prisma.rCPassage.findFirst({
            where: {
              prepTest: prepTest.PrepTest,
              section: sectionNum,
            },
            include: { questions: true },
          });
          
          if (!dbPassage) {
            notFound += passage.questions.length;
            continue;
          }
          
          for (const q of passage.questions) {
            if (!q.explanation) continue;
            
            const choiceExp = parseChoiceExplanations(q.explanation);
            
            // Find the question in this passage
            const dbQuestion = dbPassage.questions.find(
              dbq => dbq.questionNumber === q.question_number
            );
            
            if (dbQuestion) {
              await prisma.rCQuestion.update({
                where: { id: dbQuestion.id },
                data: {
                  explanation: q.explanation,
                  choiceExplanations: choiceExp as any,
                },
              });
              updated++;
            } else {
              notFound++;
            }
          }
        }
      }
    }
  }
  
  console.log(`✅ RC: Updated ${updated}, Not found in DB ${notFound}`);
  return updated;
}

async function verify() {
  console.log("\n" + "=".repeat(50));
  console.log("📊 VERIFICATION RESULTS");
  console.log("=".repeat(50));
  
  const lrTotal = await prisma.lRQuestion.count();
  const lrWithExp = await prisma.lRQuestion.count({
    where: { explanation: { not: null } },
  });
  const lrWithChoice = await prisma.lRQuestion.count({
    where: { 
      choiceExplanations: { not: null as any },
      NOT: { choiceExplanations: { equals: {} } }
    },
  });
  
  const rcTotal = await prisma.rCQuestion.count();
  const rcWithExp = await prisma.rCQuestion.count({
    where: { explanation: { not: null } },
  });
  const rcWithChoice = await prisma.rCQuestion.count({
    where: { 
      choiceExplanations: { not: null as any },
      NOT: { choiceExplanations: { equals: {} } }
    },
  });
  
  console.log(`\nLR Questions: ${lrTotal}`);
  console.log(`  - With explanation: ${lrWithExp} (${Math.round(lrWithExp/lrTotal*100)}%)`);
  console.log(`  - With choiceExplanations: ${lrWithChoice} (${Math.round(lrWithChoice/lrTotal*100)}%)`);
  
  console.log(`\nRC Questions: ${rcTotal}`);
  console.log(`  - With explanation: ${rcWithExp} (${Math.round(rcWithExp/rcTotal*100)}%)`);
  console.log(`  - With choiceExplanations: ${rcWithChoice} (${Math.round(rcWithChoice/rcTotal*100)}%)`);
  
  const combinedTotal = lrTotal + rcTotal;
  const combinedWithChoice = lrWithChoice + rcWithChoice;
  console.log(`\nCOMBINED: ${combinedWithChoice}/${combinedTotal} with choiceExplanations (${Math.round(combinedWithChoice/combinedTotal*100)}%)`);
}

async function main() {
  console.log("🚀 Populating Explanations from JSON Source Files\n");
  
  await populateLRExplanations();
  await populateRCExplanations();
  await verify();
  
  console.log("\n✅ Population complete!");
}

main()
  .catch(err => console.error("❌ Error:", err))
  .finally(() => prisma.$disconnect());
