import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

const batchId = '20f302ba-5ae2-47b2-890b-8e297c44fcde';

async function check() {
    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        select: { id: true, sectionType: true, eligibleToSubmit: true, status: true, reiScore: true }
    });
    console.log('Batch:', batch);

    const count = await prisma.sessionQuestion.count({ where: { batchId } });
    console.log('Question count:', count);

    await prisma.$disconnect();
}

check();
