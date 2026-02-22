const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const userId = '07487679-ff71-41ee-8e43-9844e976c7ee';
    try {
        const batches = await prisma.batch.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                status: true,
                eligibleToSubmit: true,
                reiScore: true,
                createdAt: true,
                closedAt: true,
                sectionType: true
            }
        });

        console.log('BATCH DATA:');
        console.log(JSON.stringify(batches, null, 2));

        // Evaluate the logic I put in routes.ts
        const latestBatchWithScore = batches.find(b => b.reiScore !== null);
        const currentBatch = batches[0];

        const rei = latestBatchWithScore?.reiScore ?? null;
        const reiPending = (rei === null) || (currentBatch && currentBatch.reiScore === null && currentBatch.eligibleToSubmit);

        console.log('\nEVALUATION:');
        console.log('rei:', rei);
        console.log('reiPending:', reiPending);
        console.log('currentBatch ID:', currentBatch?.id);
        console.log('currentBatch.reiScore:', currentBatch?.reiScore);
        console.log('currentBatch.eligibleToSubmit:', currentBatch?.eligibleToSubmit);

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
