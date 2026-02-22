import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const batchId = '0793699e-d22d-48e1-a5db-480bd47aba51';

async function testEligibility() {
    console.log('\n🔍 Testing Eligibility Logic for batch:', batchId, '\n');

    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        include: {
            attempts: {
                select: {
                    id: true,
                    questionType: true,
                }
            }
        }
    });

    if (!batch) {
        console.log('❌ Batch not found');
        return;
    }

    console.log('Batch Details:');
    console.log('  Section Type:', batch.sectionType);
    console.log('  Status:', batch.status);
    console.log('  Eligible:', batch.eligibleToSubmit);
    console.log('  REI Score:', batch.reiScore);
    console.log('\nAttempts Relation:');
    console.log('  Count:', batch.attempts.length);
    console.log('  First 5:', batch.attempts.slice(0, 5).map(a => ({
        id: a.id.slice(0, 8),
        type: a.questionType
    })));

    // Also check SessionQuestion directly
    const sessionQuestions = await prisma.sessionQuestion.findMany({
        where: { batchId },
        select: {
            id: true,
            questionType: true
        }
    });

    console.log('\nDirect SessionQuestion Query:');
    console.log('  Count:', sessionQuestions.length);

    console.log('\n📊 Analysis:');
    if (batch.attempts.length === sessionQuestions.length) {
        console.log('  ✅ Relation working correctly');
    } else {
        console.log('  ❌ MISMATCH! Relation returns', batch.attempts.length, 'but direct query returns', sessionQuestions.length);
    }

    if (sessionQuestions.length >= 20 && !batch.eligibleToSubmit) {
        console.log('  ❌ BUG CONFIRMED: Has 20+ questions but eligibleToSubmit is false');
    }

    await prisma.$disconnect();
}

testEligibility().catch(console.error);
