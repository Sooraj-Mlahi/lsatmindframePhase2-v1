import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function listAllSessions() {
    const userId = '8e709b8e-b33d-491b-b874-bdc2bfe5e51a';

    const sessions = await prisma.session.findMany({
        where: { userId },
        include: {
            _count: {
                select: { questions: true }
            }
        },
        orderBy: { startedAt: 'desc' }
    });

    console.log(`User ID: ${userId}`);
    console.log(`Found ${sessions.length} total sessions:`);

    sessions.forEach((s, i) => {
        console.log(`Session ${i + 1}: ID=${s.id}, Type=${s.sectionType}, Status=${s.status}, Questions=${s._count.questions}`);
    });

    await prisma.$disconnect();
}

listAllSessions().catch(console.error);
