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

function parseChoiceExplanations(explanation: string | undefined, correctAnswer: string): ChoiceExplanations | null {
  if (!explanation) return null;
  
  const result: ChoiceExplanations = {};
  const choices = ['A', 'B', 'C', 'D', 'E'];
  
  // Pattern 1: "(A) explanation text" or "(A) is..." 
  // Pattern 2: "A is..." or "A: explanation"
  // Pattern 3: "Choice A..." or "Answer A..."
  
  for (const choice of choices) {
    const patterns = [
      // (A) followed by text until next choice marker or end
      new RegExp(`\\(${choice}\\)\\s*([^(]*?)(?=\\([A-E]\\)|$)`, 'gi'),
      // A is/was/has/does etc
      new RegExp(`(?:^|\\s)${choice}\\s+(?:is|was|has|does|can|could|would|should|merely|only|simply|restates|focuses|completely|correctly|incorrectly|distorts|repeats|ignores|overlooks|fails|asserts|assumes|suggests|implies|claims|states)([^.]*?\\.(?:[^.]*?\\.)?)`, 'gi'),
      // Choice/Answer A
      new RegExp(`(?:choice|answer|option)\\s+${choice}[^.]*?\\.(?:[^.]*?\\.)?`, 'gi'),
    ];
    
    for (const pattern of patterns) {
      const matches = explanation.match(pattern);
      if (matches && matches.length > 0) {
        let text = matches[0]
          .replace(new RegExp(`^\\(${choice}\\)\\s*`, 'i'), '')
          .replace(new RegExp(`^${choice}\\s+`, 'i'), '')
          .replace(/^(is|was|has|does|can|could|would|should)\s+/i, '')
          .trim();
        
        if (text.length > 20) {
          result[choice as keyof ChoiceExplanations] = text.slice(0, 500);
          break;
        }
      }
    }
  }
  
  // If we couldn't parse individual choices, try sentence-based extraction
  if (Object.keys(result).length < 2) {
    const sentences = explanation.split(/(?<=[.!?])\s+/);
    
    for (const sentence of sentences) {
      for (const choice of choices) {
        // Check if sentence mentions this choice prominently at the start
        if (new RegExp(`^\\(${choice}\\)|^${choice}\\s+(?:is|was|does|merely|only|simply)`, 'i').test(sentence.trim())) {
          if (!result[choice as keyof ChoiceExplanations] && sentence.length > 20) {
            result[choice as keyof ChoiceExplanations] = sentence.trim().slice(0, 500);
          }
        }
      }
    }
  }
  
  return Object.keys(result).length > 0 ? result : null;
}

async function seedQuestions() {
  console.log("🌱 Seeding questions with choiceExplanations...\n");
  
  const filesDir = path.join(process.cwd(), "System Questions Files");
  
  // Process LR files
  const lrFiles = ["LRbatch1.json", "LRbatch2.json"];
  let lrTotal = 0;
  let lrWithExplanations = 0;
  
  for (const file of lrFiles) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) {
      console.log(`⚠️ File not found: ${file}`);
      continue;
    }
    
    console.log(`📄 Processing ${file}...`);
    const rawData = fs.readFileSync(filePath, "utf-8");
    const data = JSON.parse(rawData);
    
    for (const prepTest of data) {
      for (const section of prepTest.sections) {
        const sectionNum = parseInt(section.section_number) || 
          (section.section_number === "II" ? 2 : section.section_number === "III" ? 3 : section.section_number === "IV" ? 4 : 1);
        
        for (const q of section.questions) {
          const choiceExplanations = parseChoiceExplanations(q.explanation, q.correct_answer);
          
          try {
            await prisma.lRQuestion.create({
              data: {
                questionText: q.question_stem,
                stimulus: q.stimulus,
                questionType: q.question_type || "Unknown",
                prepTest: prepTest.PrepTest,
                section: sectionNum,
                questionNumber: q.question_number,
                answerChoices: q.choices,
                correctAnswer: q.correct_answer,
                difficulty: "medium",
                explanation: q.explanation,
                choiceExplanations: choiceExplanations as any as any,
                bestTrapAnswers: [],
                difficultyBars: null,
              },
            });
            lrTotal++;
            if (choiceExplanations) lrWithExplanations++;
          } catch (err: any) {
            if (!err.message?.includes("Unique constraint")) {
              console.error(`Error inserting LR Q${q.question_number}:`, err.message);
            }
          }
        }
      }
    }
  }
  
  console.log(`✅ LR: ${lrTotal} questions, ${lrWithExplanations} with choiceExplanations (${Math.round(lrWithExplanations/lrTotal*100)}%)\n`);
  
  // Process RC files
  const rcFiles = ["RCbatch1.json", "RCbatch2.json"];
  let rcTotal = 0;
  let rcWithExplanations = 0;
  let passageCount = 0;
  
  for (const file of rcFiles) {
    const filePath = path.join(filesDir, file);
    if (!fs.existsSync(filePath)) {
      console.log(`⚠️ File not found: ${file}`);
      continue;
    }
    
    console.log(`📄 Processing ${file}...`);
    const rawData = fs.readFileSync(filePath, "utf-8");
    const data = JSON.parse(rawData);
    
    for (const prepTest of data) {
      for (const section of prepTest.sections) {
        const sectionNum = parseInt(section.section_number) || 
          (section.section_number === "I" ? 1 : section.section_number === "II" ? 2 : section.section_number === "III" ? 3 : 1);
        
        for (const passage of section.passages) {
          // Create passage
          let passageRecord;
          try {
            passageRecord = await prisma.rCPassage.create({
              data: {
                passageText: passage.passage_text,
                passageType: passage.passage_topic || "General",
                prepTest: prepTest.PrepTest,
                section: sectionNum,
              },
            });
            passageCount++;
          } catch (err: any) {
            console.error(`Error creating passage:`, err.message);
            continue;
          }
          
          // Create questions for passage
          for (const q of passage.questions) {
            const choiceExplanations = parseChoiceExplanations(q.explanation, q.correct_answer);
            
            try {
              await prisma.rCQuestion.create({
                data: {
                  passageId: passageRecord.id,
                  questionText: q.question_stem,
                  questionNumber: q.question_number,
                  answerChoices: q.choices,
                  correctAnswer: q.correct_answer,
                  questionType: q.question_type || "RC",
                  explanation: q.explanation,
                choiceExplanations: choiceExplanations as any,
                  bestTrapAnswers: [],
                  difficultyBars: null,
                },
              });
              rcTotal++;
              if (choiceExplanations) rcWithExplanations++;
            } catch (err: any) {
              if (!err.message?.includes("Unique constraint")) {
                console.error(`Error inserting RC Q${q.question_number}:`, err.message);
              }
            }
          }
        }
      }
    }
  }
  
  console.log(`✅ RC: ${rcTotal} questions across ${passageCount} passages, ${rcWithExplanations} with choiceExplanations (${Math.round(rcWithExplanations/rcTotal*100)}%)\n`);
  
  console.log("=".repeat(50));
  console.log("📊 SEED SUMMARY");
  console.log("=".repeat(50));
  console.log(`LR Questions: ${lrTotal} (${lrWithExplanations} with choiceExplanations = ${Math.round(lrWithExplanations/lrTotal*100)}%)`);
  console.log(`RC Questions: ${rcTotal} (${rcWithExplanations} with choiceExplanations = ${Math.round(rcWithExplanations/rcTotal*100)}%)`);
  console.log(`RC Passages: ${passageCount}`);
}

seedQuestions()
  .then(() => console.log("\n✅ Seeding complete!"))
  .catch((err) => console.error("❌ Seed failed:", err))
  .finally(() => prisma.$disconnect());
