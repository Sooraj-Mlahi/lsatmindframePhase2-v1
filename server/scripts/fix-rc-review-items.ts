import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function fixRCReviewItems() {
  console.log("Finding RC review items with missing prepTest...");
  
  // Get all RC review items with empty prepTest
  const rcReviewItems = await prisma.reviewItem.findMany({
    where: {
      questionType: "RC",
      prepTest: "",
    },
  });
  
  console.log(`Found ${rcReviewItems.length} RC review items to fix`);
  
  if (rcReviewItems.length === 0) {
    console.log("No items to fix!");
    return;
  }
  
  // Get all RC passages for lookup
  const passages = await prisma.rCPassage.findMany({
    include: {
      questions: true,
    },
  });
  
  console.log(`Loaded ${passages.length} RC passages for lookup`);
  
  let updated = 0;
  let notFound = 0;
  
  for (const item of rcReviewItems) {
    // Find the question by questionNumber across all passages
    let foundPassage = null;
    
    for (const passage of passages) {
      const matchingQuestion = passage.questions.find(
        q => q.questionNumber === item.questionNumber
      );
      if (matchingQuestion) {
        foundPassage = passage;
        break;
      }
    }
    
    if (foundPassage) {
      await prisma.reviewItem.update({
        where: { id: item.id },
        data: {
          prepTest: foundPassage.prepTest,
          section: foundPassage.section,
        },
      });
      console.log(`Updated item ${item.id}: PT ${foundPassage.prepTest} / S${foundPassage.section} / Q${item.questionNumber}`);
      updated++;
    } else {
      console.log(`Could not find passage for Q${item.questionNumber}`);
      notFound++;
    }
  }
  
  console.log(`\nDone! Updated: ${updated}, Not found: ${notFound}`);
}

fixRCReviewItems()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
