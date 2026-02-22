import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function checkLatest() {
    const batches = await prisma.batch.findMany({
        orderBy: { startedAt: 'desc' },
        take: 5,
        select: {
            id: true,
            sectionType: true,
            eligibleToSubmit: true,
            status: true,
            reiScore: true,
            _count: { select: { attempts: true } }
        }
    });

    console.log('\n📋 Latest 5 batches:\n');
    batches.forEach(b => {
        console.log(`ID: ${b.id.slice(0, 12)}...`);
        console.log(`  sectionType: ${b.sectionType || 'NULL ❌'}`);
        console.log(`  eligible: ${b.eligibleToSubmit}`);
        console.log(`  status: ${b.status}`);
        console.log(`  questions: ${b._count.attempts}`);
        console.log(`  REI: ${b.reiScore || 'null'}`);
        console.log('');
    });

    await prisma.$disconnect();
}

checkLatest();
