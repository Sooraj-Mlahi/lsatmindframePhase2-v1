const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    try {
        const batchesWithScores = await prisma.batch.findMany({
            where: {
                reiScore: { not: null }
            },
            orderBy: { closedAt: 'desc' },
            take: 20,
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
        console.table(batchesWithScores);

        const openBatches = await prisma.batch.findMany({
            where: {
                status: 'OPEN'
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: {
                id: true,
                userId: true,
                eligibleToSubmit: true,
                sectionType: true,
                _count: {
                    select: { attempts: true }
                }
            }
        });
        console.log('\n--- RECENT OPEN BATCHES ---');
        console.table(openBatches.map(b => ({
            ...b,
            attempts: b._count.attempts
        })));

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
