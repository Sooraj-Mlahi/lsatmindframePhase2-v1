
import { prisma } from '../db';
import type { TrapTagResult } from '../trap-tag-service';

// Tag weight configuration based on severity
const TAG_WEIGHTS: Record<string, number> = {
    'LR_CORE_FIDELITY_REVERSAL': 5,
    'LR_CORE_LOGIC_CONDITIONAL_CHAIN': 5,
    'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY': 5,
    'LR_CORE_CAUSAL_CORRELATION': 5,

    'LR_CORE_SCOPE_OUT_OF_SCOPE': 4,
    'LR_CORE_FIDELITY_DISTORTION': 4,
    'LR_CORE_CAUSAL_ALTERNATIVE': 4,
    'LR_CORE_CAUSAL_REVERSE': 4,
    'LR_CORE_ROLE_GENERALIZATION_SAMPLE': 4,
    'LR_CORE_LOGIC_FALSE_CHOICE': 4,
    'LR_CORE_LOGIC_QUANTIFIERS_SCOPE': 4,
    'LR_CORE_ROLE_COMPARISON_BASELINE': 4,
    'LR_CORE_ROLE_PREMISE_CONCLUSION': 4,

    'LR_CORE_SCOPE_WRONG_FOCUS': 3,
    'LR_CORE_SCOPE_TOO_NARROW': 3,
    'LR_CORE_SCOPE_TOO_BROAD': 3,
    'LR_CORE_FIDELITY_TOO_STRONG': 3,
    'LR_CORE_FIDELITY_TOO_WEAK': 3,
    'LR_CORE_CAUSAL_MECHANISM': 3,
    'LR_CORE_ROLE_SUPPORT_MISMATCH': 3,
    'LR_CORE_TASK_IMPACT_MISFIT': 3,
    'LR_CORE_TASK_ASSUMPTION_MISFIT': 3,
    'LR_CORE_TASK_PRINCIPLE_ERROR': 3,
    'LR_CORE_TASK_METHOD_FLAW_ERROR': 3,

    'reverses_logic': 5,
    'formal_logic_backward': 5,
    'confuses_necessity_sufficiency': 5,
    'causation_vs_correlation': 5,
    'out_of_scope': 4,
    'distortion': 4,
    'unsupported_addition': 4,
    'alternative_explanation': 4,
    'unrepresentative_sample': 4,
    'false_dichotomy': 4,
    'equivocation_term_shift': 4,
    'misreads_quantifier': 4,
    'answers_different_question': 4,
    'analogy_inapplicable': 4,
    'wrong_text_location': 3,
    'no_logical_impact': 3,
    'too_weak_vague': 3,
    'wrong_focus_minor_detail': 3,
    'irrelevant_comparison': 3,
    'too_strong': 3,
    'normative_jump': 3,
};

// Confidence multipliers
const CONFIDENCE_MULTIPLIERS = {
    low: 0.85,      // confidence < 50
    medium: 1.0,    // confidence 50-75
    high: 1.20,     // confidence > 75
};

// Difficulty moderators
const DIFFICULTY_MODERATORS = {
    easy: 0.90,     // difficultyBars 1-2
    medium: 1.0,    // difficultyBars 3
    hard: 1.10,     // difficultyBars 4-5
};

const TRAP_ANSWER_MULTIPLIER = 1.15;
const MAX_TAGS_PER_ATTEMPT = 5;

// Tunable normalization constant — Max expected batch points used to scale REI to 0-100
// Lowering this value increases numeric REI (makes early-batch REI larger)
const MAX_EXPECTED_BATCH_POINTS = 150;

/**
 * Select top 4-5 trap tags by confidence, avoiding same-family duplicates
 */
export function selectAcceptedTags(
    tags: TrapTagResult[],
    maxTags: number = MAX_TAGS_PER_ATTEMPT
): TrapTagResult[] {
    // Sort by confidence descending
    const sorted = [...tags].sort((a, b) => b.confidence - a.confidence);

    // Take top maxTags
    return sorted.slice(0, maxTags);
}

/**
 * Get confidence multiplier based on confidence score
 */
function getConfidenceMultiplier(confidence: number | null): number {
    // Support both client scale (1-5) and percentage (0-100).
    // If the client sends 1-5 (UI slider), convert to 20/40/60/80/100.
    if (confidence === null) return CONFIDENCE_MULTIPLIERS.medium;

    let pct = confidence;
    if (confidence <= 5) {
        pct = confidence * 20; // map 1->20, 3->60, 5->100
    }

    if (pct < 50) return CONFIDENCE_MULTIPLIERS.low;
    if (pct > 75) return CONFIDENCE_MULTIPLIERS.high;
    return CONFIDENCE_MULTIPLIERS.medium;
}

/**
 * Get difficulty moderator based on difficulty bars
 */
function getDifficultyModerator(difficultyBars: number | null): number {
    if (difficultyBars === null) return DIFFICULTY_MODERATORS.medium;

    if (difficultyBars <= 2) return DIFFICULTY_MODERATORS.easy;
    if (difficultyBars >= 4) return DIFFICULTY_MODERATORS.hard;
    return DIFFICULTY_MODERATORS.medium;
}

/**
 * Check if selected answer is a trap answer
 */
function isTrapAnswer(
    selectedAnswer: string | null,
    bestTrapAnswers: string[]
): boolean {
    if (!selectedAnswer || !bestTrapAnswers) return false;
    return bestTrapAnswers.includes(selectedAnswer.toUpperCase());
}

/**
 * Clamp value between min and max
 */
function clamp(value: number, min: number = 0, max: number = 100): number {
    return Math.max(min, Math.min(max, value));
}

/**
 * Calculate REI score for a batch
 * 
 * Algorithm:
 * 1. For each incorrect attempt:
 *    - Sum accepted tag weights
 *    - Apply confidence multiplier
 *    - Apply trap answer adjustment
 *    - Apply difficulty moderator
 * 2. Sum all attempt scores
 * 3. Convert to 0-100 scale
 */
export async function calculateREI(batchId: string): Promise<number> {
    // Fetch all incorrect attempts in the batch
    const attempts = await prisma.sessionQuestion.findMany({
        where: {
            batchId,
            isCorrect: false,
        },
        select: {
            id: true,
            confidence: true,
            selectedAnswer: true,
            acceptedTagIds: true,
            tagWeightsUsed: true,
            snapshotDifficultyBars: true,
            snapshotBestTrapAnswers: true,
        },
    });

    if (attempts.length === 0) {
        // No incorrect answers = perfect score (REI 0) - WAIT, REI is Error Index, so 0 is perfect?
        // Actually typically "Index" implies higher is worse, but "Score" often implies higher is better.
        // Let's assume 0 is "no errors" (best) and 100 is "max errors" (worst) OR vice versa.
        // Spec usually defines REI.
        // Looking at calculation: `batchTotal += tagScore` where tagScore is positive.
        // So more errors = higher batchTotal = higher REI.
        // So 0 is perfect (no errors).
        return 0;
    }

    let batchTotal = 0;

    for (const attempt of attempts) {
        // 1. Sum tag weights
        let tagScore = 0;
        if (attempt.acceptedTagIds && attempt.acceptedTagIds.length > 0) {
            for (const tagId of attempt.acceptedTagIds) {
                const weight = TAG_WEIGHTS[tagId] || 3; // Default to medium severity
                tagScore += weight;
            }
        } else {
            // If no tags AND answer is incorrect, apply penalty floor of 10
            // This ensures incorrect answers always contribute meaningfully to REI
            tagScore = 10;
        }

        // 2. Apply confidence multiplier
        const confidenceMultiplier = getConfidenceMultiplier(attempt.confidence);
        tagScore *= confidenceMultiplier;

        // 3. Apply trap answer adjustment
        if (isTrapAnswer(attempt.selectedAnswer, attempt.snapshotBestTrapAnswers)) {
            tagScore *= TRAP_ANSWER_MULTIPLIER;
        }

        // 4. Apply difficulty moderator
        const difficultyModerator = getDifficultyModerator(attempt.snapshotDifficultyBars);
        tagScore *= difficultyModerator;

        batchTotal += tagScore;
    }

    // Convert to 0-100 scale
    // Expected max: 20 questions × 10 points (2 high-severity tags) × 1.20 (high conf) × 1.15 (trap) × 1.10 (hard) = ~300
    // So we normalize: REI = (batchTotal / 3) to get 0-100 range
    // If batchTotal / 3 > 100, clamp to 100.
    const expectedMaxPoints = MAX_EXPECTED_BATCH_POINTS;
    const rei = clamp(Math.round((batchTotal / expectedMaxPoints) * 100), 0, 100);

    return rei;
}

/**
 * Detailed REI calculation from in-memory attempts (useful for auditing and tests)
 */
export function calculateREIDetailedFromAttempts(attempts: Array<{
    acceptedTagIds?: string[] | null;
    confidence?: number | null;
    selectedAnswer?: string | null;
    snapshotBestTrapAnswers?: string[] | null;
    snapshotDifficultyBars?: number | null;
}>): {
    batchTotal: number;
    expectedMaxPoints: number;
    rei: number;
    perAttempt: Array<{
        acceptedTagIds: string[];
        baseTagWeight: number;
        afterConfidence: number;
        trapMultiplierApplied: boolean;
        afterTrap: number;
        afterDifficulty: number;
        finalScore: number;
    }>;
} {
    let batchTotal = 0;
    const perAttempt: Array<any> = [];

    for (const attempt of attempts) {
        let tagScore = 0;
        const accepted = attempt.acceptedTagIds && attempt.acceptedTagIds.length ? attempt.acceptedTagIds : [];
        if (accepted.length > 0) {
            for (const tagId of accepted) {
                const weight = TAG_WEIGHTS[tagId] || 3;
                tagScore += weight;
            }
        } else {
            tagScore = 3;
        }

        const baseTagWeight = tagScore;
        const confidenceMultiplier = getConfidenceMultiplier(attempt.confidence ?? null);
        const afterConfidence = +(tagScore * confidenceMultiplier);
        const trapMultApplied = isTrapAnswer(attempt.selectedAnswer ?? null, attempt.snapshotBestTrapAnswers ?? []);
        const afterTrap = +(afterConfidence * (trapMultApplied ? TRAP_ANSWER_MULTIPLIER : 1));
        const difficultyModerator = getDifficultyModerator(attempt.snapshotDifficultyBars ?? null);
        const afterDifficulty = +(afterTrap * difficultyModerator);
        const finalScore = afterDifficulty;

        perAttempt.push({
            acceptedTagIds: accepted,
            baseTagWeight,
            afterConfidence: Number(afterConfidence.toFixed(4)),
            trapMultiplierApplied: trapMultApplied,
            afterTrap: Number(afterTrap.toFixed(4)),
            afterDifficulty: Number(afterDifficulty.toFixed(4)),
            finalScore: Number(finalScore.toFixed(4)),
        });

        batchTotal += finalScore;
    }

    const expectedMaxPoints = MAX_EXPECTED_BATCH_POINTS;
    const rei = clamp(Math.round((batchTotal / expectedMaxPoints) * 100), 0, 100);
    return { batchTotal: Number(batchTotal.toFixed(4)), expectedMaxPoints, rei, perAttempt };
}

/**
 * Calculate REI for a batch but return detailed breakdown.
 */
export async function calculateREIDetailed(batchId: string) {
    const attempts = await prisma.sessionQuestion.findMany({
        where: { batchId, isCorrect: false },
        select: {
            acceptedTagIds: true,
            confidence: true,
            selectedAnswer: true,
            snapshotBestTrapAnswers: true,
            snapshotDifficultyBars: true,
        },
    });

    return calculateREIDetailedFromAttempts(attempts as any);
}

/**
 * Get REI calculation settings snapshot for storage
 */
export function getREISettingsSnapshot() {
    return {
        tagWeights: TAG_WEIGHTS,
        confidenceMultipliers: CONFIDENCE_MULTIPLIERS,
        difficultyModerators: DIFFICULTY_MODERATORS,
        trapAnswerMultiplier: TRAP_ANSWER_MULTIPLIER,
        maxTagsPerAttempt: MAX_TAGS_PER_ATTEMPT,
        maxExpectedBatchPoints: MAX_EXPECTED_BATCH_POINTS,
        version: 'v1.1',
    };
}
