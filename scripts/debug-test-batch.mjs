import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function debugBatch() {
    const batchId = 'f3a82f07-f7b4-45a2-a1f2-47f0cb82ef29';

    console.log('\n🔍 Debugging batch:', batchId, '\n');

    // Get batch details
    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        include: {
            questions: {
                select: {
                    id: true,
                    questionType: true,
                    isCorrect: true,
                    batchId: true
                }
            }
        }
    });

    if (!batch) {
        console.log('❌ Batch not found');
        await prisma.$disconnect();
        return;
    }

    console.log('Batch Details:');
    console.log('  Status:', batch.status);
    console.log('  Section Type:', batch.sectionType);
    console.log('  Eligible:', batch.eligibleToSubmit);
    console.log('  REI Score:', batch.reiScore);
    console.log('  Question Count:', batch.questions.length);

    const lrCount = batch.questions.filter(q => q.questionType === 'LR').length;
    const rcCount = batch.questions.filter(q => q.questionType === 'RC').length;
    const correct = batch.questions.filter(q => q.isCorrect).length;

    console.log('\n  LR Questions:', lrCount);
    console.log('  RC Questions:', rcCount);
    console.log('  Correct:', correct);
    console.log('  Accuracy:', batch.questions.length > 0 ? Math.round((correct / batch.questions.length) * 100) + '%' : 'N/A');

    // Check eligibility manually
    const needsLR = batch.sectionType === 'LR' ? 20 : 0;
    const needsRC = batch.sectionType === 'RC' ? 9 : 0;

    console.log('\n  Threshold:', needsLR || needsRC);
    console.log('  Has enough?', lrCount >= needsLR || rcCount >= needsRC);

    // Find associated session
    const sessions = await prisma.session.findMany({
        where: {
            questions: {
                some: { batchId }
            }
        },
        select: {
            id: true,
            status: true,
            completedAt: true
        }
    });

    console.log('\nAssociated Sessions:', sessions.length);
    sessions.forEach(s => {
        console.log(`  - ${s.id}: ${s.status}, completed: ${s.completedAt || 'no'}`);
    });

    if (sessions.length > 0 && sessions[0].status === 'completed') {
        console.log('\n✓ Session was completed');
        if (batch.questions.length >= 20 && batch.status === 'OPEN') {
            console.log('❌ BUG: Batch has 20+ questions and session completed, but batch still OPEN!');
            console.log('   This means session completion logic failed to close the batch');
        }
    } else {
        console.log('\n⚠️  Session not completed yet - that\'s why batch is OPEN');
    }

    await prisma.$disconnect();
}

debugBatch();
