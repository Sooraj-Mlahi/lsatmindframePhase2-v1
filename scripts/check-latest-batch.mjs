import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function checkLatestBatch() {
    const batch = await prisma.batch.findFirst({
        where: { status: 'CLOSED' },
        orderBy: { closedAt: 'desc' },
        select: {
            id: true,
            reiScore: true,
            reiVersion: true,
            status: true,
            eligibleToSubmit: true,
            sectionType: true,
            closedAt: true,
            _count: {
                select: { questions: true }
            }
        }
    });

    if (!batch) {
        console.log('❌ No CLOSED batch found yet');

        const openBatch = await prisma.batch.findFirst({
            where: { status: 'OPEN' },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                reiScore: true,
                eligibleToSubmit: true,
                _count: {
                    select: { questions: true }
                }
            }
        });

        if (openBatch) {
            console.log('\nMost recent OPEN batch:');
            console.log(`  ID: ${openBatch.id}`);
            console.log(`  Questions: ${openBatch._count.questions}`);
            console.log(`  Eligible: ${openBatch.eligibleToSubmit}`);
            console.log(`  REI: ${openBatch.reiScore || 'Not calculated'}`);
        }

        await prisma.$disconnect();
        process.exit(1);
    }

    console.log('\n✅ FOUND CLOSED BATCH WITH REI!\n');
    console.log('='.repeat(60));
    console.log(`Batch ID: ${batch.id}`);
    console.log(`Section: ${batch.sectionType}`);
    console.log(`Questions: ${batch._count.questions}`);
    console.log(`Status: ${batch.status}`);
    console.log(`Eligible: ${batch.eligibleToSubmit}`);
    console.log(`REI Score: ${batch.reiScore}`);
    console.log(`REI Version: ${batch.reiVersion}`);
    console.log(`Closed At: ${batch.closedAt}`);
    console.log('='.repeat(60));

    if (batch.reiScore !== null) {
        console.log('\n🎉 SUCCESS! REI calculation is working!');
    } else {
        console.log('\n⚠️  Batch is closed but REI is null - still broken');
    }

    await prisma.$disconnect();
}

checkLatestBatch();
