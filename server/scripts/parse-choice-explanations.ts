import { prisma } from '../db';
import * as fs from 'fs';
import * as path from 'path';

interface ChoiceExplanations {
  A?: string;
  B?: string;
  C?: string;
  D?: string;
  E?: string;
}

function parseChoiceExplanations(fullExplanation: string, correctAnswer: string): ChoiceExplanations {
  const result: ChoiceExplanations = {};
  const choices = ['A', 'B', 'C', 'D', 'E'] as const;
  
  if (!fullExplanation || fullExplanation.trim().length === 0) {
    return result;
  }
  
  const normalizedText = fullExplanation
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  
  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i];
    const nextChoice = choices[i + 1];
    
    const patterns = [
      `\\(${choice}\\)`,
      `\\(${choice}\\)'s`,
      `Choice ${choice}`,
      `choice ${choice}`,
      `${choice}\\)`,
    ];
    
    let bestMatch: { start: number; text: string } | null = null;
    
    for (const pattern of patterns) {
      const regex = new RegExp(pattern, 'gi');
      let match;
      
      while ((match = regex.exec(normalizedText)) !== null) {
        const startPos = match.index;
        
        let endPos = normalizedText.length;
        
        if (nextChoice) {
          const nextPatterns = [
            `\\(${nextChoice}\\)`,
            `\\(${nextChoice}\\)'s`,
            `Choice ${nextChoice}`,
            `choice ${nextChoice}`,
          ];
          
          for (const nextPattern of nextPatterns) {
            const nextRegex = new RegExp(nextPattern, 'gi');
            nextRegex.lastIndex = startPos + match[0].length;
            const nextMatch = nextRegex.exec(normalizedText);
            if (nextMatch && nextMatch.index < endPos) {
              endPos = nextMatch.index;
            }
          }
        }
        
        const sentenceBreaks = normalizedText.substring(startPos).match(/[.!?]\s+(?=[A-Z(])/g);
        let sentenceEnd = endPos;
        
        if (sentenceBreaks) {
          let currentPos = startPos;
          for (const breakMatch of Array.from(normalizedText.substring(startPos, endPos).matchAll(/[.!?]\s+(?=[A-Z(])/g))) {
            const breakPos = startPos + breakMatch.index! + breakMatch[0].length;
            if (breakPos < endPos) {
              const textAfterBreak = normalizedText.substring(breakPos, breakPos + 20);
              const startsNextChoice = choices.some(c =>
                textAfterBreak.match(new RegExp(`^\\s*\\(${c}\\)|^\\s*Choice ${c}`, 'i'))
              );
              if (startsNextChoice) {
                sentenceEnd = breakPos - breakMatch[0].length + 1;
                break;
              }
            }
          }
        }

        endPos = Math.min(endPos, sentenceEnd);
        
        let extractedText = normalizedText.substring(startPos, endPos).trim();
        
        extractedText = extractedText
          .replace(/\s+/g, ' ')
          .replace(/^\([A-E]\)\s*/, '')
          .replace(/^Choice [A-E]\s*/i, '')
          .trim();
        
        if (extractedText.length > 10) {
          if (!bestMatch || extractedText.length > bestMatch.text.length) {
            bestMatch = { start: startPos, text: extractedText };
          }
        }
      }
    }
    
    if (bestMatch) {
      result[choice] = bestMatch.text;
    }
  }
  
  return result;
}

function parseExplanationV2(fullExplanation: string, correctAnswer: string): ChoiceExplanations {
  const result: ChoiceExplanations = {};
  const choices = ['A', 'B', 'C', 'D', 'E'] as const;
  
  if (!fullExplanation) return result;
  
  const choicePositions: Array<{choice: typeof choices[number], pos: number, match: string}> = [];
  
  for (const choice of choices) {
    const patterns = [
      new RegExp(`\\(${choice}\\)(?:'s)?`, 'gi'),
      new RegExp(`Choice\\s+${choice}\\b`, 'gi'),
    ];
    
    for (const regex of patterns) {
      let match;
      while ((match = regex.exec(fullExplanation)) !== null) {
        const contextBefore = fullExplanation.substring(Math.max(0, match.index - 30), match.index);
        const isInQuotes = (contextBefore.match(/"/g) || []).length % 2 === 1;
        
        if (!isInQuotes) {
          choicePositions.push({
            choice,
            pos: match.index,
            match: match[0]
          });
        }
      }
    }
  }
  
  choicePositions.sort((a, b) => a.pos - b.pos);
  
  const uniquePositions = choicePositions.filter((item, index) => {
    if (index === 0) return true;
    return item.pos !== choicePositions[index - 1].pos;
  });
  
  for (let i = 0; i < uniquePositions.length; i++) {
    const current = uniquePositions[i];
    const next = uniquePositions[i + 1];
    
    const startPos = current.pos;
    const endPos = next ? next.pos : fullExplanation.length;
    
    let text = fullExplanation.substring(startPos, endPos).trim();
    
    text = text
      .replace(/^\([A-E]\)(?:'s)?\s*/i, '')
      .replace(/^Choice\s+[A-E]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    
    if (text.length > 5 && !result[current.choice]) {
      result[current.choice] = text;
    }
  }
  
  return result;
}

async function updateLRQuestions() {
  console.log('Updating LR questions with choice explanations...');
  
  const lrFiles = ['LRbatch1.json', 'LRbatch2.json'];
  let totalUpdated = 0;
  let totalSkipped = 0;
  
  for (const filename of lrFiles) {
    const filePath = path.join(process.cwd(), 'System Questions Files', filename);
    
    if (!fs.existsSync(filePath)) {
      console.log(`File not found: ${filePath}`);
      continue;
    }
    
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    
    for (const prepTest of data) {
      for (const section of prepTest.sections || []) {
        const sectionNum = parseInt(section.section_number) || 
                          (section.section_number === 'II' ? 2 : 
                           section.section_number === 'III' ? 3 : 
                           section.section_number === 'IV' ? 4 : 1);
        
        for (const q of section.questions || []) {
          const explanation = q.explanation || '';
          const correctAnswer = q.correct_answer || '';
          
          const choiceExplanations = parseExplanationV2(explanation, correctAnswer);
          
          if (Object.keys(choiceExplanations).length === 0) {
            totalSkipped++;
            continue;
          }
          
          try {
            const updated = await prisma.lRQuestion.updateMany({
              where: {
                prepTest: prepTest.PrepTest?.toString() || '',
                section: sectionNum,
                questionNumber: q.question_number,
              },
              data: {
                explanation: explanation,
                choiceExplanations: choiceExplanations as any,
              },
            });
            
            if (updated.count > 0) {
              totalUpdated += updated.count;
              console.log(`Updated PT${prepTest.PrepTest} S${sectionNum} Q${q.question_number}: ${Object.keys(choiceExplanations).join(', ')}`);
            }
          } catch (err) {
            console.error(`Error updating PT${prepTest.PrepTest} S${sectionNum} Q${q.question_number}:`, err);
          }
        }
      }
    }
  }
  
  console.log(`\nLR Questions: Updated ${totalUpdated}, Skipped ${totalSkipped}`);
  return totalUpdated;
}

async function updateRCQuestions() {
  console.log('\nUpdating RC questions with choice explanations...');
  
  const rcFiles = ['RCbatch1.json', 'RCbatch2.json'];
  let totalUpdated = 0;
  let totalSkipped = 0;
  
  for (const filename of rcFiles) {
    const filePath = path.join(process.cwd(), 'System Questions Files', filename);
    
    if (!fs.existsSync(filePath)) {
      console.log(`File not found: ${filePath}`);
      continue;
    }
    
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    
    for (const prepTest of data) {
      for (const passage of prepTest.passages || []) {
        for (const q of passage.questions || []) {
          const explanation = q.explanation || '';
          const correctAnswer = q.correct_answer || '';
          
          const choiceExplanations = parseExplanationV2(explanation, correctAnswer);
          
          if (Object.keys(choiceExplanations).length === 0) {
            totalSkipped++;
            continue;
          }
          
          try {
            const rcPassage = await prisma.rCPassage.findFirst({
              where: {
                prepTest: prepTest.PrepTest?.toString() || '',
              },
            });
            
            if (!rcPassage) continue;
            
            const updated = await prisma.rCQuestion.updateMany({
              where: {
                passageId: rcPassage.id,
                questionNumber: q.question_number,
              },
              data: {
                explanation: explanation,
                choiceExplanations: choiceExplanations as any,
              },
            });
            
            if (updated.count > 0) {
              totalUpdated += updated.count;
              console.log(`Updated RC PT${prepTest.PrepTest} Q${q.question_number}: ${Object.keys(choiceExplanations).join(', ')}`);
            }
          } catch (err) {
            console.error(`Error updating RC PT${prepTest.PrepTest} Q${q.question_number}:`, err);
          }
        }
      }
    }
  }
  
  console.log(`\nRC Questions: Updated ${totalUpdated}, Skipped ${totalSkipped}`);
  return totalUpdated;
}

async function main() {
  console.log('=== Choice Explanation Parser ===\n');
  
  console.log('Testing parser on sample explanation...');
  const sampleExplanation = `The conclusion is found in (A)'s "foster empathy" which is correct. (B) merely repeats the background information. (C) We're told that these imbalances "can cause" aberrant behavior, so (C) is too extreme. (D) is the evidence provided. (E) focuses only on neurochemistry and ignores the main issue.`;
  
  const testResult = parseExplanationV2(sampleExplanation, 'A');
  console.log('Sample parse result:', JSON.stringify(testResult, null, 2));
  console.log();
  
  const lrUpdated = await updateLRQuestions();
  const rcUpdated = await updateRCQuestions();
  
  console.log('\n=== Summary ===');
  console.log(`Total LR questions updated: ${lrUpdated}`);
  console.log(`Total RC questions updated: ${rcUpdated}`);
  
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Script error:', err);
  prisma.$disconnect();
  process.exit(1);
});
