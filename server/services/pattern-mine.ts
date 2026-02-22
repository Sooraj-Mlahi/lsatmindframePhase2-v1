
import { prisma } from '../db';
import { calculateREI } from './rei-engine';

interface PatternReport {
    topTags: any[];
    reiScore: number;
    insights: string[];
}

export async function generatePatternReport(batchId: string): Promise<PatternReport> {
    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        include: {
            attempts: {
                where: { isCorrect: false },
            }
        }
    });

    if (!batch) {
        throw new Error('Batch not found');
    }

    // 1. Calculate REI
    const reiScore = await calculateREI(batchId);

    // 2. Aggregate tags
    const tagCounts: Record<string, number> = {};
    for (const attempt of batch.attempts) {
        const tags = attempt.acceptedTagIds || [];
        for (const tag of tags) {
            tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        }
    }

    // Sort tags by frequency
    const sortedTags = Object.entries(tagCounts)
        .map(([tagId, count]) => ({ tagId, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5); // Top 5

    // 3. Generate synthesized insights (Placeholder for AI generation)
    // In a real implementation, this would call the AI service with the top tags and sample questions.
    const insights = sortedTags.map(t => `You struggled with ${t.tagId} in ${t.count} questions.`);

    // 4. Save to Batch
    await prisma.batch.update({
        where: { id: batchId },
        data: {
            reiScore,
            patternReportOutput: { topTags: sortedTags },
            insightCardsOutput: insights,
            insightsGenerated: true,
        }
    });

    return {
        topTags: sortedTags,
        reiScore,
        insights
    };
}
