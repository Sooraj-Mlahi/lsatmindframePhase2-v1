import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const batchId = '0793699e-d22d-48e1-a5db-480bd47aba51';

async function checkBatchSectionType() {
    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        select: {
            id: true,
            sectionType: true,
            eligibleToSubmit: true,
            _count: { select: { attempts: true } }
        }
    });

    console.log('\n📋 Batch Details:');
    console.log('  ID:', batch.id.slice(0, 20) + '...');
    console.log('  Section Type:', batch.sectionType);
    console.log('  Eligible:', batch.eligibleToSubmit);
    console.log('  Attempts Count:', batch._count.attempts);

    console.log('\n🔍 Issue Analysis:');
    if (batch.sectionType === null) {
        console.log('  ❌ PROBLEM: sectionType is NULL!');
        console.log('     This causes eligibility check to fail');
        console.log('     Need to set sectionType when creating batch');
    } else if (batch._count.attempts === 0) {
        console.log('  ❌ PROBLEM: attempts relation returns 0');
        console.log('     SessionQuestions might not have batchId set');
    } else if (batch._count.attempts < 20) {
        console.log('  ⚠️  Not enough attempts:', batch._count.attempts, '/ 20');
    } else {
        console.log('  ✅ Should be eligible!');
        console.log('     Has', batch._count.attempts, 'attempts, sectionType is', batch.sectionType);
    }

    await prisma.$disconnect();
}

checkBatchSectionType().catch(console.error);
