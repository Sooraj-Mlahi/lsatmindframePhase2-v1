import { PrismaClient } from '@prisma/client';
import { generatePatternInsight } from '../server/ai-service';

const prisma = new PrismaClient();

async function regenerateAllPatternInsights() {
    console.log('🔄 Regenerating all pattern insights with new AI prompt...\n');

    try {
        // Get all error patterns from the database
        const patterns = await prisma.errorPattern.findMany({
            include: {
                sessionQuestions: {
                    include: {
                        sessionQuestion: {
                            include: {
                                reflection: true
                            }
                        }
                    }
                }
            }
        });

        console.log(`Found ${patterns.length} patterns to regenerate\n`);

        for (const pattern of patterns) {
            console.log(`Processing: ${pattern.tag} (${pattern.occurrences} occurrences)`);

            // Get sample reflections
            const sampleReflections = pattern.sessionQuestions
                .map(sq => sq.sessionQuestion.reflection?.whyWrongAppealed)
                .filter((r): r is string => !!r)
                .slice(0, 3);

            if (sampleReflections.length === 0) {
                console.log(`  ⚠️  No reflections found, skipping\n`);
                continue;
            }

            // Generate new insight
            const { description, severity } = await generatePatternInsight({
                patternName: pattern.tag,
                occurrences: pattern.occurrences,
                sampleReflections
            });

            // Update the pattern in database
            await prisma.errorPattern.update({
                where: { id: pattern.id },
                data: {
                    aiInsight: description,
                    severity: severity.toUpperCase() as any
                }
            });

            console.log(`  ✅ Updated with new insight (${description.length} chars)`);
            console.log(`     "${description.substring(0, 80)}..."\n`);

            // Small delay to avoid rate limiting
            await new Promise(r => setTimeout(r, 1000));
        }

        console.log('\n✅ All patterns regenerated successfully!');

    } catch (error) {
        console.error('❌ Error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

regenerateAllPatternInsights();
