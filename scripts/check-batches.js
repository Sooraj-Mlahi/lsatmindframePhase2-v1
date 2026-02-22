const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    try {
        const batches = await prisma.batch.findMany({
            where: {
                reiScore: { not: null }
            },
            orderBy: { closedAt: 'desc' },
            take: 10,
            select: {
                id: true,
                userId: true,
                reiScore: true,
                eligibleToSubmit: true,
                sectionType: true,
                status: true
            }
        });

        console.log('--- RECENT BATCHES WITH SCORES ---');
        console.table(batches);

        const summaries = await prisma.batch.groupBy({
            by: ['eligibleToSubmit'],
            _count: {
                id: true
            },
            where: {
                reiScore: { not: null }
            }
        });
        console.log('\n--- BATCH SUMMARY (WITH SCORES) ---');
        console.table(summaries);

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
