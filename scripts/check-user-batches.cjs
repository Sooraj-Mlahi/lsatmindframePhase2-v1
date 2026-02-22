const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const userId = '07487679-ff71-41ee-8e43-9844e976c7ee';
    try {
        const batches = await prisma.batch.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            include: {
                _count: {
                    select: { attempts: true }
                }
            }
        });

        console.log(`--- BATCHES FOR USER ${userId} ---`);
        console.log(JSON.stringify(batches, null, 2));

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
