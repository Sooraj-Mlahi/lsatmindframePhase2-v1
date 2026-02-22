import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    try {
        const users = await prisma.user.findMany({
            include: {
                sessions: true
            }
        });

        for (const user of users) {
            const allSessions = user.sessions;
            const totalQuestions = allSessions.reduce((sum, s) => sum + s.totalQuestions, 0);
            const totalCorrect = allSessions.reduce((sum, s) => sum + s.correctAnswers, 0);
            const globalAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

            if (globalAccuracy === 42) {
                console.log(`FOUND_USER_ID: ${user.id}`);
                const batches = await prisma.batch.findMany({
                    where: { userId: user.id },
                    orderBy: { startedAt: 'desc' }
                });
                console.log(`BATCH_COUNT: ${batches.length}`);
                for (const b of batches) {
                    console.log(`BATCH: ID=${b.id}, Score=${b.reiScore}, Eligible=${b.eligibleToSubmit}`);
                }
            }
        }

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
