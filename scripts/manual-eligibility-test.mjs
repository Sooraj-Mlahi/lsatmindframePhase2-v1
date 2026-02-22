import { updateBatchEligibility, getEligibilityStatus } from '../server/services/batch-eligibility.js';

const batchId = '0793699e-d22d-48e1-a5db-480bd47aba51';

console.log('\n🧪 Testing updateBatchEligibility function\n');
console.log('Batch ID:', batchId);

const stats = await getEligibilityStatus(batchId);
console.log('\nEligibility Status:');
console.log('  Eligible:', stats.eligible);
console.log('  Reason:', stats.reason || 'N/A');
console.log('  Remaining:', stats.remaining || 0);

console.log('\nCalling updateBatchEligibility...');
const updated = await updateBatchEligibility(batchId);
console.log('  Result:', updated);

console.log('\n✅ Done\n');
process.exit(0);
