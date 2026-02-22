
import { prisma } from '../db';

const LR_ELIGIBILITY_THRESHOLD = 20;
const RC_ELIGIBILITY_THRESHOLD_PASSAGES = 3;

/**
 * Check if batch meets criteria for submission (REI calculation)
 * Updates the eligibleToSubmit flag in DB if it becomes eligible.
 */
export async function checkBatchEligibility(batchId: string): Promise<boolean> {
    const status = await getEligibilityStatus(batchId);
    if (status.eligible) {
        // Ensure flag is set
        await prisma.batch.updateMany({
            where: { id: batchId, eligibleToSubmit: false },
            data: { eligibleToSubmit: true },
        });
        return true;
    }
    return false;
}

/**
 * Alias for checkBatchEligibility for routes compatibility,
 * but specifically focused on updating the state.
 */
export async function updateBatchEligibility(batchId: string): Promise<boolean> {
    return checkBatchEligibility(batchId);
}

/**
 * Get detailed eligibility status
 */
export async function getEligibilityStatus(batchId: string): Promise<{ eligible: boolean; reason?: string; remaining?: number }> {
    const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        include: {
            attempts: {
                select: {
                    id: true,
                    questionType: true,
                    snapshotPassageId: true,
                }
            },
        },
    });

    if (!batch) {
        return { eligible: false, reason: 'Batch not found' };
    }

    const { sectionType, attempts } = batch;
    const attemptCount = attempts.length;

    if (sectionType === 'LR') {
        const remaining = Math.max(0, LR_ELIGIBILITY_THRESHOLD - attemptCount);
        if (remaining === 0) {
            return { eligible: true };
        }
        return { eligible: false, reason: `Need ${remaining} more questions`, remaining };
    } else if (sectionType === 'RC') {
        // Count unique passages attempted
        const passageIds = new Set(attempts.map(a => a.snapshotPassageId).filter(Boolean));
        const passagesCount = passageIds.size;

        const remaining = Math.max(0, RC_ELIGIBILITY_THRESHOLD_PASSAGES - passagesCount);
        if (remaining === 0) {
            return { eligible: true };
        }
        return { eligible: false, reason: `Need ${remaining} more passages`, remaining };
    }

    return { eligible: false, reason: 'Unknown section type' };
}
