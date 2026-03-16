
import { prisma } from '../db';
import { calculateREI } from './rei-engine';
import { generatePatternInsight, setAiLogContext, clearAiLogContext } from '../ai-service';
import { captureEvent } from './posthog-service';
import { type TrapTagResult, getDisplayName } from '../trap-tag-service';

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
                where: { isCorrect: false, session: { status: 'completed' } },
            }
        }
    });

    if (!batch) {
        throw new Error('Batch not found');
    }

    const reiScore = await calculateREI(batchId);

    const tagCounts: Record<string, number> = {};
    for (const attempt of batch.attempts) {
        const tags = attempt.acceptedTagIds || [];
        for (const tag of tags) {
            tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        }
    }

    const sortedTags = Object.entries(tagCounts)
        .map(([tagId, count]) => ({ tagId, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

    const computeSev = (n: number): 'stabilizing' | 'medium' | 'high' =>
        n >= 4 ? 'high' : n >= 2 ? 'medium' : 'stabilizing';

    await prisma.batch.update({
        where: { id: batchId },
        data: {
            reiScore,
            patternReportOutput: { topTags: sortedTags },
            insightCardsOutput: {
                patterns: sortedTags.map(t => ({
                    coreTagId:       t.tagId,
                    tagName:         getDisplayName(t.tagId),
                    severityLabel:   computeSev(t.count),
                    count:           t.count,
                    occurrences:     t.count,
                    taxonomyVersion: '1.0',
                    policyVersion:   '1.0',
                })),
                trapTags: [],
            },
            insightsGenerated: true,
        }
    });

    captureEvent('insights_generated', batch.userId, {
        user_id: batch.userId,
        batchId,
        batch_number: batch.batchNumber ?? null,
        section_type: batch.sectionType ?? null,
        rei_value: reiScore,
        pattern_count: sortedTags.length,
        timestamp: new Date().toISOString(),
    });

    return {
        topTags: sortedTags,
        reiScore,
        insights
    };
}

export async function generateAndCacheInsights(userId: string, batchId: string): Promise<{ patterns: any[]; trapTags: any[] }> {
    // Distributed concurrency lock: atomically claim isMining=true only if not already mining.
    // This prevents over-firing when multiple requests hit this function simultaneously.
    const claimed = await prisma.batch.updateMany({
        where: { id: batchId, status: 'CLOSED', isMining: false, insightsGenerated: false },
        data: { isMining: true },
    });
    if (claimed.count === 0) {
        console.warn(`[Pattern-Mine] Batch ${batchId} already being mined or insights already generated — skipping duplicate run`);
        const cached = await prisma.batch.findUnique({
            where: { id: batchId },
            select: { insightCardsOutput: true },
        });
        const out = cached?.insightCardsOutput as any;
        if (out && typeof out === 'object' && 'patterns' in out) {
            return out as { patterns: any[]; trapTags: any[] };
        }
        return { patterns: [], trapTags: [] };
    }

    try {

    const batchMeta = await prisma.batch.findUnique({
        where: { id: batchId },
        select: { sectionType: true, batchNumber: true, reiScore: true },
    });
    const sectionType = batchMeta?.sectionType ?? null;

    // Only aggregate attempts from COMPLETED sessions to exclude abandoned/sub-threshold work.
    const incorrectQuestions = await prisma.sessionQuestion.findMany({
        where: {
            batchId,
            isCorrect: false,
            session: { status: 'completed' },
        },
        orderBy: { id: 'desc' },
    });

    console.log(`[Pattern-Mine] Batch ${batchId}: found ${incorrectQuestions.length} incorrect questions, errorTags: ${incorrectQuestions.filter(q => q.errorTag).length}, wrongChoiceTags: ${incorrectQuestions.filter(q => q.wrongChoiceTags).length}`);

    const computeSeverityLabel = (occurrences: number): 'stabilizing' | 'medium' | 'high' => {
        if (occurrences >= 4) return 'high';
        if (occurrences >= 2) return 'medium';
        return 'stabilizing';
    };

    const patternMap = new Map<string, {
        tag: string;
        count: number;
        questionTypes: Set<string>;
        totalConfidence: number;
        nonDefaultConfidenceCount: number;
        source: 'ai' | 'deterministic' | 'hybrid';
    }>();

    const trapTagMap = new Map<string, {
        tagId: string;
        tagName: string;
        count: number;
        questionTypes: Set<string>;
        totalConfidence: number;
        nonDefaultConfidenceCount: number;
        matchedSignals: string[];
    }>();

    for (const q of incorrectQuestions) {
        if (q.errorTag) {
            const existing = patternMap.get(q.errorTag) || {
                tag: q.errorTag,
                count: 0,
                questionTypes: new Set<string>(),
                totalConfidence: 0,
                nonDefaultConfidenceCount: 0,
                source: 'ai' as const,
            };
            existing.count += 1;
            existing.questionTypes.add(q.questionType);
            existing.totalConfidence += q.confidence || 0;
            if (q.confidence !== null && q.confidence !== undefined && q.confidence !== 3) {
                existing.nonDefaultConfidenceCount += 1;
            }
            patternMap.set(q.errorTag, existing);
        }

        const rawTags = q.wrongChoiceTags;
        const wrongTags = Array.isArray(rawTags) ? (rawTags as any) as TrapTagResult[] : null;
        if (wrongTags) {
            for (const tag of wrongTags) {
                if (!tag || typeof tag.tagId !== 'string') continue;
                const existing = trapTagMap.get(tag.tagId) || {
                    tagId: tag.tagId,
                    tagName: tag.tagName || 'Unknown',
                    count: 0,
                    questionTypes: new Set<string>(),
                    totalConfidence: 0,
                    nonDefaultConfidenceCount: 0,
                    matchedSignals: [],
                };
                existing.count += 1;
                existing.questionTypes.add(q.questionType);
                existing.totalConfidence += q.confidence || 0;
                if (q.confidence !== null && q.confidence !== undefined && q.confidence !== 3) {
                    existing.nonDefaultConfidenceCount += 1;
                }
                if (Array.isArray(tag.matchedSignals)) {
                    existing.matchedSignals = Array.from(new Set([...existing.matchedSignals, ...tag.matchedSignals]));
                }
                trapTagMap.set(tag.tagId, existing);
            }
        }
    }

    const patterns = Array.from(patternMap.values()).map((p) => ({
        coreTagId:       p.tag,
        tagName:         getDisplayName(p.tag),
        severityLabel:   computeSeverityLabel(p.count),
        count:           p.count,
        occurrences:     p.count,
        sectionType,
        taxonomyVersion: '1.0',
        policyVersion:   '1.0',
        questionTypes:   Array.from(p.questionTypes),
        avgConfidence:   p.count > 0 ? Math.round(p.totalConfidence / p.count) : 0,
        totalAttempts:   p.count,
        nonDefaultConfidenceCount: p.nonDefaultConfidenceCount,
        source: p.source,
    })).sort((a, b) => b.occurrences - a.occurrences);

    let patternsWithInsights = patterns.map(p => ({ ...p } as any));
    try {
        setAiLogContext(userId, 'pattern-mine', { batchId });
        patternsWithInsights = await Promise.all(patterns.map(async (p) => {
            const sampleQuestions = await prisma.sessionQuestion.findMany({
                where: {
                    batchId,
                    isCorrect: false,
                    errorTag: p.coreTagId,
                },
                select: { whyWrongAppealed: true },
                take: 3,
                orderBy: { id: 'desc' },
            });

            const sampleReflections = sampleQuestions
                .map(sq => sq.whyWrongAppealed)
                .filter((r): r is string => !!r);

            let aiInsight: string | undefined;
            let explanation: string | undefined;
            let whyThisHappens: { logicBreakdown?: string; mindHabit?: string } | undefined;
            let lsatExploitation: string | undefined;
            let prescription: string | undefined;

            if (sampleReflections.length > 0) {
                try {
                    const insightData = await generatePatternInsight({
                        patternName: p.tagName,
                        occurrences: p.occurrences,
                        sampleReflections,
                        severityHint: p.severityLabel,
                    } as any);
                    aiInsight = insightData.description;
                    explanation = insightData.explanation;
                    whyThisHappens = insightData.whyThisHappens;
                    lsatExploitation = insightData.lsatExploitation;
                    prescription = insightData.prescription;
                } catch (error) {
                    console.error(`Failed to generate insight for ${p.tagName}:`, error);
                }
            }

            return { ...p, aiInsight, explanation, whyThisHappens, lsatExploitation, prescription };
        }));
    } finally {
        clearAiLogContext();
    }

    const trapTags = Array.from(trapTagMap.values()).map((t) => ({
        // Legacy UI fields (kept for backward compat)
        tagId: t.tagId,
        tagName: t.tagName,
        occurrences: t.count,
        severity: computeSeverityLabel(t.count),
        // Taxonomy v1 aligned fields
        coreTagId: t.tagId,
        severityLabel: computeSeverityLabel(t.count),
        count: t.count,
        sectionType,
        taxonomyVersion: '1.0',
        policyVersion: '1.0',
        // Common fields
        questionTypes: Array.from(t.questionTypes),
        avgConfidence: t.count > 0 ? Math.round(t.totalConfidence / t.count) : 0,
        totalAttempts: t.count,
        nonDefaultConfidenceCount: t.nonDefaultConfidenceCount,
        matchedSignals: t.matchedSignals.slice(0, 5),
    })).sort((a, b) => b.occurrences - a.occurrences);

    const payload = { patterns: patternsWithInsights, trapTags };

    // Persist and release the mining lock atomically.
    // isMining=false is written here on success; the finally block handles failure.
    let miningReleased = false;
    try {
        await prisma.batch.update({
            where: { id: batchId },
            data: {
                insightCardsOutput: payload as any,
                insightsGenerated: true,
                isMining: false,
            },
        });
        miningReleased = true;
    } finally {
        // Always release isMining if the success path did not do so
        if (!miningReleased) {
            await prisma.batch.update({
                where: { id: batchId },
                data: { isMining: false },
            }).catch((releaseErr: any) => {
                console.error(`[Pattern-Mine] CRITICAL: failed to release isMining for batch ${batchId}:`, releaseErr);
            });
        }
    }

    captureEvent('insights_generated', userId, {
        user_id: userId,
        batchId,
        batch_number: batchMeta?.batchNumber ?? null,
        section_type: sectionType,
        rei_value: batchMeta?.reiScore ?? null,
        pattern_count: patternsWithInsights.length,
        trap_tag_count: trapTags.length,
        taxonomyVersion: '1.0',
        policyVersion: '1.0',
        timestamp: new Date().toISOString(),
    });

    return payload;

    } catch (err) {
        // Outer catch handles errors from the try block BEFORE the inner try-finally
        // (e.g. AI generation failures). isMining is released by the finally block above
        // or by the outer catch here if the inner try-finally was never reached.
        await prisma.batch.update({
            where: { id: batchId },
            data: { isMining: false },
        }).catch(() => {});
        throw err;
    }
}
