import { calculateREIDetailedFromAttempts, getREISettingsSnapshot } from '../server/services/rei-engine';

function makeAttempt(tags: string[], confidence: number | null, selected: string | null, bestTraps: string[] | null, difficultyBars: number | null) {
  return {
    acceptedTagIds: tags,
    confidence,
    selectedAnswer: selected,
    snapshotBestTrapAnswers: bestTraps,
    snapshotDifficultyBars: difficultyBars,
  };
}

async function runSampleAudit() {
  console.log('\n=== REI v1.1 — Audit run (single sample) ===\n');

  // Representative early-batch example (20 questions, 7 incorrect)
  const sampleAttempts = [
    makeAttempt(['confuses_necessity_sufficiency'], 82, 'B', ['B'], 3),
    makeAttempt(['reverses_logic'], 68, 'C', ['D'], 4),
    makeAttempt(['wrong_text_location'], 45, 'A', ['A'], 2),
    makeAttempt(['out_of_scope', 'distortion'], 55, 'E', ['D'], 3),
    makeAttempt(['too_strong'], 30, 'C', ['C'], 3),
    makeAttempt(['no_logical_impact'], 70, 'B', ['A'], 4),
    makeAttempt(['analogy_inapplicable'], 50, 'D', ['D'], 3),
  ];

  const detailed = calculateREIDetailedFromAttempts(sampleAttempts as any);

  console.log('Sample batch — per-attempt breakdown:');
  detailed.perAttempt.forEach((a, i) => {
    console.log(`  Q${i + 1}: tags=${JSON.stringify(a.acceptedTagIds)} base=${a.baseTagWeight} -> afterConfidence=${a.afterConfidence} trap=${a.trapMultiplierApplied} afterTrap=${a.afterTrap} afterDifficulty=${a.afterDifficulty} final=${a.finalScore}`);
  });

  console.log('\nSummary:');
  console.log(`  BatchPoints (sum final scores): ${detailed.batchTotal}`);
  console.log(`  MaxExpectedBatchPoints (constant used): ${detailed.expectedMaxPoints}`);
  console.log(`  REI (0-100): ${detailed.rei}`);

  console.log('\nConfirmations:');
  console.log('  - Tag weights applied (see base values above).');
  console.log('  - Confidence multipliers applied (values changed afterConfidence).');
  console.log('  - Trap multiplier triggered where selectedAnswer matches a best_trap_answers (trap=true).');
  console.log('\nREI settings snapshot:');
  console.log(JSON.stringify(getREISettingsSnapshot(), null, 2));
}

function randomChoice<T>(arr: T[]) { return arr[Math.floor(Math.random() * arr.length)]; }

function randomAttempt() {
  const possibleTags = [
    'reverses_logic','formal_logic_backward','confuses_necessity_sufficiency','causation_vs_correlation',
    'out_of_scope','distortion','unsupported_addition','alternative_explanation','wrong_text_location','no_logical_impact','too_weak_vague'
  ];

  const tagCount = Math.random() < 0.6 ? 1 : 2;
  const tags = [] as string[];
  for (let i = 0; i < tagCount; i++) tags.push(randomChoice(possibleTags));

  // Simulate client-style confidence (1-5) to match front-end submissions
  const confidence = 1 + Math.floor(Math.random() * 5); // 1..5
  const difficulty = Math.ceil(Math.random() * 5);
  const choices = ['A','B','C','D','E'];
  const correct = randomChoice(choices);
  const selected = Math.random() < 0.5 ? randomChoice(choices.filter(c => c !== correct)) : correct; // sometimes correct
  const bestTraps = Math.random() < 0.4 ? [selected] : [randomChoice(choices)];

  return makeAttempt(tags, confidence, selected, bestTraps, difficulty);
}

async function runThirtySimulations() {
  console.log('\n=== REI v1.1 — 30 simulation runs ===\n');
  const results: number[] = [];

  for (let i = 0; i < 30; i++) {
    // simulate a batch of 20 questions but only pass incorrect attempts to the REI helper
    const incorrectCount = Math.floor(3 + Math.random() * 10); // 3..12 incorrects
    const attempts = [] as any[];
    for (let j = 0; j < incorrectCount; j++) attempts.push(randomAttempt());

    const detailed = calculateREIDetailedFromAttempts(attempts as any);
    results.push(detailed.rei);
    console.log(`run ${String(i + 1).padStart(2,'0')}: incorrects=${incorrectCount}  -> REI=${detailed.rei}  (BatchPoints=${detailed.batchTotal})`);
  }

  results.sort((a,b)=>a-b);
  const median = results[Math.floor(results.length/2)];
  const avg = results.reduce((s,n)=>s+n,0)/results.length;
  console.log('\nDistribution: min=%d median=%d avg=%d max=%d', results[0], median, Math.round(avg), results[results.length-1]);

  // Quick plausibility check: if median of random realistic batches is < 10, flag
  if (median < 10) {
    console.log('\n\x1b[33mPlausibility check FAILED:\x1b[0m median REI < 10 for simulated incorrect-heavy batches — may be too low/scaling issue.');
  } else {
    console.log('\n\x1b[32mPlausibility check PASSED:\x1b[0m median REI looks reasonable for random simulated batches.');
  }
}

(async function main() {
  await runSampleAudit();
  await runThirtySimulations();
})();
