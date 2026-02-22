import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function debugClosedBatches() {
    console.log('\n🔍 Debugging CLOSED batches with null REI\n');

    // Get all closed batches
    const closedBatches = await prisma.batch.findMany({
        where: { status: 'CLOSED' },
        select: {
            id: true,
            userId: true,
            reiScore: true,
            eligibleToSubmit: true,
            sectionType: true,
            closedAt: true,
            _count: {
                select: { questions: true }
            }
        },
        orderBy: { closedAt: 'desc' }
    });

    console.log(`Found ${closedBatches.length} CLOSED batches:\n`);

    for (const batch of closedBatches) {
        console.log(`Batch ID: ${batch.id}`);
        console.log(`  Section: ${batch.sectionType}`);
        console.log(`  Questions: ${batch._count.questions}`);
        console.log(`  Eligible: ${batch.eligibleToSubmit}`);
        console.log(`  REI: ${batch.reiScore}`);
        console.log(`  Closed: ${batch.closedAt}`);

        // Get question breakdown
        const questions = await prisma.sessionQuestion.findMany({
            where: { batchId: batch.id },
            select: {
                questionType: true,
                isCorrect: true
            }
        });

        const lrCount = questions.filter(q => q.questionType === 'LR').length;
        const rcCount = questions.filter(q => q.questionType === 'RC').length;
        const correctCount = questions.filter(q => q.isCorrect).length;
        const accuracy = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

        console.log(`  LR Questions: ${lrCount}`);
        console.log(`  RC Questions: ${rcCount}`);
        console.log(`  Accuracy: ${accuracy}%`);

        // Check why REI might be null
        if (batch.reiScore === null) {
            console.log('  ❌ REI IS NULL - Checking why:');

            if (!batch.eligibleToSubmit) {
                console.log('     • Batch not marked as eligible');
                if (batch.sectionType === 'LR' && lrCount < 20) {
                    console.log(`     • Need ${20 - lrCount} more LR questions`);
                } else if (batch.sectionType === 'RC' && rcCount < 9) {
                    console.log(`     • Need ${9 - rcCount} more RC questions`);
                } else {
                    console.log('     • Has enough questions but eligibleToSubmit is false!');
                }
            } else {
                console.log('     • Batch IS eligible but REI not calculated');
                console.log('     • This means session completion didnt trigger calculateREI()');
            }
        }
        console.log('');
    }

    await prisma.$disconnect();
}

debugClosedBatches();
