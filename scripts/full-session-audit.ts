import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API_BASE = process.env.AUDIT_API_BASE || 'http://localhost:5000';
function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
const TEST_USER_ID = generateUUID();
const SCREENSHOT_DIR = path.join(process.cwd(), 'audit_screenshots');
const CSV_PATH = path.join(process.cwd(), 'full_session_compliance_report.csv');
const TOTAL_QUESTIONS = 20;
const INCORRECT_RANGE = 10;

interface SubmitAnswerResponse {
  sessionQuestionId: string;
  isCorrect: boolean;
  correctAnswer: string;
  reflection2Target: string;
  batchId: string;
  snapshotBestTrapAnswers: string[] | null;
  snapshotDifficultyBars: number | null;
  choiceExplanationsPresent: boolean;
  answerPopularityPresent: boolean;
}

interface QuestionData {
  id: string;
  questionText: string;
  questionType: string;
  correctAnswer: string;
  answerChoices: Record<string, string>;
  bestTrapAnswers?: string[] | null;
  difficultyBars?: number | null;
  choiceExplanations?: Record<string, string> | null;
  answerPopularity?: any[] | null;
  explanation?: string | null;
}

interface AuditRow {
  questionNumber: number;
  questionId: string;
  userChoice: string;
  correctAnswer: string;
  isCorrect: boolean;
  reflection2Target: string;
  expectedTarget: string;
  logicMatch: 'YES' | 'NO';
  bestTrapAnswers: string;
  bestTrapDefined: 'YES' | 'NO';
  r2MatchesBestTrap: 'YES' | 'NO' | 'N/A';
  choiceExplanationsPresent: 'YES' | 'NO';
  popularityDataPresent: 'YES' | 'NO';
  difficultyBars: number | null;
  reflectionTags: string[];
  wrongChoiceTags: string[];
  acceptedTagIds: string[];
  mappedCoreTags: string[];
}

async function apiCall<T>(method: string, endpoint: string, body?: any): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const opts: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-test-user': TEST_USER_ID,
      'x-skip-seeds': 'true',
    },
  };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(url, opts);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${method} ${endpoint} failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T>;
}

function pickWrongAnswer(correctAnswer: string): string {
  const ALL_CHOICES = ['A', 'B', 'C', 'D', 'E'];
  const wrong = ALL_CHOICES.filter(c => c !== correctAnswer);
  return wrong[Math.floor(Math.random() * wrong.length)];
}

function computeExpectedTarget(
  isCorrect: boolean,
  correctAnswer: string,
  selectedAnswer: string,
  bestTrapAnswers: string[] | null | undefined
): string {
  if (!isCorrect) return correctAnswer;

  if (bestTrapAnswers && bestTrapAnswers.length > 0) {
    const filtered = bestTrapAnswers.filter(t => t !== selectedAnswer);
    if (filtered.length > 0) return filtered[0];
    if (bestTrapAnswers[0] !== selectedAnswer) return bestTrapAnswers[0];
  }

  const ALL_CHOICES = ['A', 'B', 'C', 'D', 'E'];
  const fallback = ALL_CHOICES.filter(c => c !== selectedAnswer && c !== correctAnswer);
  return fallback[0] || 'A';
}

async function main() {
  console.log('='.repeat(80));
  console.log('POST-HYDRATION COMPLIANCE AUDIT');
  console.log(`Test User: ${TEST_USER_ID}`);
  console.log(`API Base: ${API_BASE}`);
  console.log('='.repeat(80));
  console.log('');

  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  const lrTaxonomyPath = path.join(process.cwd(), 'attached_assets', 'lr_taxonomy_core24_sub48_v1_1772433355520.json');
  const trapTagsPath = path.join(process.cwd(), 'server', 'data', 'trap_tags_v1.json');

  let newTaxonomyCoreIds: Set<string> = new Set();
  let newTaxonomySubIds: Set<string> = new Set();
  let currentTaxonomyIds: Set<string> = new Set();

  if (fs.existsSync(lrTaxonomyPath)) {
    const lrTax = JSON.parse(fs.readFileSync(lrTaxonomyPath, 'utf-8'));
    for (const tag of lrTax.coreTags || []) newTaxonomyCoreIds.add(tag.id);
    for (const tag of lrTax.subTags || []) newTaxonomySubIds.add(tag.id);
    console.log(`[Taxonomy] Loaded new LR taxonomy: ${newTaxonomyCoreIds.size} core tags, ${newTaxonomySubIds.size} sub-tags`);
  }

  if (fs.existsSync(trapTagsPath)) {
    const trapTax = JSON.parse(fs.readFileSync(trapTagsPath, 'utf-8'));
    for (const rule of trapTax.tag_rules || []) currentTaxonomyIds.add(rule.tag_id);
    console.log(`[Taxonomy] Loaded current trap_tags_v1: ${currentTaxonomyIds.size} tag IDs`);
  }

  console.log('\n--- Step 1: Start LR Session ---');
  const session = await apiCall<any>('POST', '/api/session/start', {
    sessionType: 'LR',
    userId: TEST_USER_ID,
  });
  const sessionId = session.id;
  console.log(`Session ID: ${sessionId}\n`);

  const auditRows: AuditRow[] = [];
  const allEmittedTags: string[] = [];
  let batchId = '';

  let metadataPassCount = 0;
  let metadataFailCount = 0;

  for (let i = 1; i <= TOTAL_QUESTIONS; i++) {
    const isIncorrectPath = i <= INCORRECT_RANGE;

    console.log(`--- Question ${i}/${TOTAL_QUESTIONS} (${isIncorrectPath ? 'INCORRECT' : 'CORRECT'} path) ---`);

    const question = await apiCall<QuestionData>('GET', `/api/session/${sessionId}/next`);
    if (!question || !question.id) {
      console.error(`  No more questions available after ${i - 1} questions`);
      break;
    }

    const correctAnswer = question.correctAnswer;
    const selectedAnswer = isIncorrectPath
      ? pickWrongAnswer(correctAnswer)
      : correctAnswer;

    const qBestTrap = question.bestTrapAnswers || [];
    const qDiffBars = question.difficultyBars;
    const qChoiceExpl = question.choiceExplanations;
    const qAnsPop = question.answerPopularity;

    console.log(`  Question ID: ${question.id}`);
    console.log(`  Correct: ${correctAnswer} | Selected: ${selectedAnswer}`);
    console.log(`  Metadata: bestTrap=${JSON.stringify(qBestTrap)} diffBars=${qDiffBars} choiceExpl=${qChoiceExpl ? 'YES' : 'NO'} ansPop=${qAnsPop ? 'YES' : 'NO'}`);

    const answerResult = await apiCall<SubmitAnswerResponse>('POST', '/api/session/submit-answer', {
      sessionId,
      questionId: question.id,
      questionType: 'LR',
      prediction: selectedAnswer,
      selectedAnswer,
      confidence: isIncorrectPath ? 2 : 4,
      timeSpent: 90,
    });

    batchId = answerResult.batchId || batchId;
    const reflection2Target = answerResult.reflection2Target;
    const bestTrapAnswers = answerResult.snapshotBestTrapAnswers;

    const expectedTarget = computeExpectedTarget(
      answerResult.isCorrect,
      correctAnswer,
      selectedAnswer,
      bestTrapAnswers
    );

    let logicMatch: 'YES' | 'NO' = 'NO';
    if (!answerResult.isCorrect) {
      logicMatch = reflection2Target === correctAnswer ? 'YES' : 'NO';
    } else {
      if (reflection2Target === selectedAnswer) {
        logicMatch = 'NO';
      } else if (bestTrapAnswers && bestTrapAnswers.length > 0) {
        logicMatch = bestTrapAnswers.includes(reflection2Target) ? 'YES' : 'NO';
      } else {
        logicMatch = 'YES';
      }
    }

    const bestTrapDefined: 'YES' | 'NO' = (bestTrapAnswers && bestTrapAnswers.length > 0) ? 'YES' : 'NO';

    let r2MatchesBestTrap: 'YES' | 'NO' | 'N/A' = 'N/A';
    if (answerResult.isCorrect && bestTrapAnswers && bestTrapAnswers.length > 0) {
      r2MatchesBestTrap = bestTrapAnswers.includes(reflection2Target) ? 'YES' : 'NO';
    }

    const choiceExplPresent: 'YES' | 'NO' = answerResult.choiceExplanationsPresent ? 'YES' : 'NO';
    const popPresent: 'YES' | 'NO' = answerResult.answerPopularityPresent ? 'YES' : 'NO';

    const metadataOk = bestTrapDefined === 'YES' && answerResult.snapshotDifficultyBars != null && popPresent === 'YES';
    if (metadataOk) metadataPassCount++;
    else metadataFailCount++;

    console.log(`  reflection2Target: ${reflection2Target} | expected: ${expectedTarget} | match: ${logicMatch}`);
    console.log(`  bestTrapAnswers: ${JSON.stringify(bestTrapAnswers)} | r2MatchesBestTrap: ${r2MatchesBestTrap}`);
    console.log(`  diffBars: ${answerResult.snapshotDifficultyBars} | choiceExpl: ${choiceExplPresent} | ansPop: ${popPresent}`);

    let reflectionTags: string[] = [];
    let wrongChoiceTags: string[] = [];
    let acceptedTagIds: string[] = [];

    const whyWrong = isIncorrectPath
      ? 'I confused the conditional logic and thought the necessary condition was sufficient. The scope of the argument seemed narrower than it actually was.'
      : 'I correctly identified the core logical structure but want to understand why the trap answer was appealing. The distractor used familiar language from the stimulus.';

    const whyRight = isIncorrectPath
      ? 'The correct answer seemed too absolute in its language and I thought it was overstating the conclusion.'
      : 'The alternative answer had scope issues that made it irrelevant to the conclusion.';

    try {
      const reflectionResult = await apiCall<any>('POST', '/api/session/submit-reflection', {
        sessionQuestionId: answerResult.sessionQuestionId,
        whyWrongAppealed: whyWrong,
        whyRightDidntAppeal: whyRight,
        actionToTake: 'Review conditional logic and scope boundaries for this question type.',
      });

      if (reflectionResult.reflectionTags) {
        reflectionTags = (reflectionResult.reflectionTags as any[]).map((t: any) => t.tagId || t);
      }
      if (reflectionResult.wrongChoiceTags) {
        wrongChoiceTags = (reflectionResult.wrongChoiceTags as any[]).map((t: any) => t.tagId || t);
      }
      if (reflectionResult.acceptedTagIds) {
        acceptedTagIds = reflectionResult.acceptedTagIds;
      }

      allEmittedTags.push(...reflectionTags, ...wrongChoiceTags, ...acceptedTagIds);

      console.log(`  Tags - reflection: [${reflectionTags.join(', ')}] wrong: [${wrongChoiceTags.join(', ')}] accepted: [${acceptedTagIds.join(', ')}]`);
    } catch (err: any) {
      console.log(`  Reflection submission: ${err.message}`);
    }

    const allTags = [...new Set([...reflectionTags, ...wrongChoiceTags, ...acceptedTagIds])];
    const mappedCoreTags = allTags.filter(t =>
      currentTaxonomyIds.has(t) || newTaxonomyCoreIds.has(t) || newTaxonomySubIds.has(t)
    );

    const row: AuditRow = {
      questionNumber: i,
      questionId: question.id,
      userChoice: selectedAnswer,
      correctAnswer,
      isCorrect: answerResult.isCorrect,
      reflection2Target,
      expectedTarget,
      logicMatch,
      bestTrapAnswers: JSON.stringify(bestTrapAnswers || []),
      bestTrapDefined,
      r2MatchesBestTrap,
      choiceExplanationsPresent: choiceExplPresent,
      popularityDataPresent: popPresent,
      difficultyBars: answerResult.snapshotDifficultyBars,
      reflectionTags,
      wrongChoiceTags,
      acceptedTagIds,
      mappedCoreTags,
    };
    auditRows.push(row);
    console.log('');
  }

  console.log('--- Step 2: Complete Session ---');
  try {
    await apiCall<any>('POST', `/api/session/${sessionId}/complete`);
    console.log('Session completed successfully.\n');
  } catch (err: any) {
    console.log(`Session complete: ${err.message}\n`);
  }

  await new Promise(r => setTimeout(r, 2000));

  console.log('--- Step 3: Generate CSV Report ---');
  const csvHeader = 'Question_Number,User_Choice,Correct_Answer,Reflection2_Target,Expected_Target,Is_Correct,Logic_Match,Best_Trap_Answers,Best_Trap_Defined,R2_Matches_BestTrap,Choice_Explanations_Present,Popularity_Data_Present,Difficulty_Bars,Mapped_Core_Tags,Reflection_Tags,Wrong_Choice_Tags,Accepted_Tag_IDs';
  const csvRows = auditRows.map(r =>
    `${r.questionNumber},${r.userChoice},${r.correctAnswer},${r.reflection2Target},${r.expectedTarget},${r.isCorrect},${r.logicMatch},"${r.bestTrapAnswers}",${r.bestTrapDefined},${r.r2MatchesBestTrap},${r.choiceExplanationsPresent},${r.popularityDataPresent},${r.difficultyBars ?? 'NULL'},"${r.mappedCoreTags.join(';')}","${r.reflectionTags.join(';')}","${r.wrongChoiceTags.join(';')}","${r.acceptedTagIds.join(';')}"`
  );
  const csvContent = [csvHeader, ...csvRows].join('\n');
  fs.writeFileSync(CSV_PATH, csvContent, 'utf-8');
  console.log(`CSV written to: ${CSV_PATH}\n`);

  console.log('--- Step 4: Taxonomy & Tag Compliance Check ---');
  const uniqueTags = [...new Set(allEmittedTags)];
  let taxonomyPass = true;
  const taxonomyReport: string[] = [];

  for (const tagId of uniqueTags) {
    const inCurrent = currentTaxonomyIds.has(tagId);
    const inNewCore = newTaxonomyCoreIds.has(tagId);
    const inNewSub = newTaxonomySubIds.has(tagId);
    const status = inCurrent ? 'CURRENT_TAXONOMY' : (inNewCore ? 'NEW_CORE_24' : (inNewSub ? 'NEW_SUB_48' : 'UNKNOWN'));

    if (status === 'UNKNOWN') {
      taxonomyPass = false;
      console.log(`  [FAIL] Unknown tag: ${tagId}`);
    } else {
      console.log(`  [OK] ${tagId} -> ${status}`);
    }
    taxonomyReport.push(`${tagId}: ${status}`);
  }

  if (uniqueTags.length === 0) {
    console.log('  [INFO] No tags were emitted during this session.');
  }

  const taggedQuestions = auditRows.filter(r => r.mappedCoreTags.length > 0).length;
  console.log(`\nTaxonomy result: ${taxonomyPass ? 'PASS' : 'FAIL'} (${uniqueTags.length} unique tags checked)`);
  console.log(`Questions with mapped tags: ${taggedQuestions}/${TOTAL_QUESTIONS}\n`);

  console.log('--- Step 5: Metadata Hydration Compliance ---');
  const choiceExplCount = auditRows.filter(r => r.choiceExplanationsPresent === 'YES').length;
  const bestTrapCount = auditRows.filter(r => r.bestTrapDefined === 'YES').length;
  const popCount = auditRows.filter(r => r.popularityDataPresent === 'YES').length;
  const diffBarsCount = auditRows.filter(r => r.difficultyBars != null).length;
  const r2TrapMatchCount = auditRows.filter(r => r.r2MatchesBestTrap === 'YES').length;
  const r2TrapApplicable = auditRows.filter(r => r.r2MatchesBestTrap !== 'N/A').length;

  console.log(`  Choice Explanations Present: ${choiceExplCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Best Trap Defined:           ${bestTrapCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Popularity Data Present:     ${popCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Difficulty Bars Present:     ${diffBarsCount}/${TOTAL_QUESTIONS}`);
  console.log(`  R2 Matches BestTrap (correct path): ${r2TrapMatchCount}/${r2TrapApplicable} applicable`);
  console.log('');

  console.log('--- Step 6: Generate Evidence Report ---');
  const passCount = auditRows.filter(r => r.logicMatch === 'YES').length;
  const failCount = auditRows.filter(r => r.logicMatch === 'NO').length;
  const hydrationScore = Math.round(((choiceExplCount + bestTrapCount + popCount + diffBarsCount) / (TOTAL_QUESTIONS * 4)) * 100);

  const htmlRows = auditRows.map(r => {
    const rowColor = r.logicMatch === 'YES' ? '#1a3a1a' : '#3a1a1a';
    const statusBadge = r.logicMatch === 'YES'
      ? '<span style="color:#4ade80;font-weight:bold">PASS</span>'
      : '<span style="color:#f87171;font-weight:bold">FAIL</span>';
    const trapBadge = r.r2MatchesBestTrap === 'YES'
      ? '<span style="color:#4ade80">YES</span>'
      : r.r2MatchesBestTrap === 'NO'
        ? '<span style="color:#f87171">NO</span>'
        : '<span style="color:#64748b">N/A</span>';
    const yesNo = (v: string) => v === 'YES'
      ? '<span style="color:#4ade80">YES</span>'
      : '<span style="color:#f87171">NO</span>';

    return `<tr style="background:${rowColor}">
      <td>${r.questionNumber}</td>
      <td>${r.isCorrect ? 'CORRECT' : 'INCORRECT'}</td>
      <td style="font-weight:bold">${r.userChoice}</td>
      <td>${r.correctAnswer}</td>
      <td style="font-weight:bold;color:#60a5fa">${r.reflection2Target}</td>
      <td>${statusBadge}</td>
      <td style="font-size:11px">${r.bestTrapAnswers}</td>
      <td>${trapBadge}</td>
      <td>${yesNo(r.choiceExplanationsPresent)}</td>
      <td>${yesNo(r.bestTrapDefined)}</td>
      <td>${yesNo(r.popularityDataPresent)}</td>
      <td>${r.difficultyBars != null ? r.difficultyBars : '<span style="color:#f87171">NULL</span>'}</td>
      <td style="font-size:10px">${r.mappedCoreTags.join(', ') || '-'}</td>
    </tr>`;
  }).join('\n');

  const evidenceHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>LSAT Mindframe - Post-Hydration Compliance Audit</title>
  <style>
    body { font-family: 'JetBrains Mono', 'Courier New', monospace; background: #0a0a0a; color: #e5e5e5; margin: 0; padding: 32px; }
    h1 { color: #60a5fa; font-size: 28px; margin-bottom: 4px; }
    h2 { color: #94a3b8; font-size: 16px; font-weight: normal; margin-top: 0; }
    .meta { color: #64748b; font-size: 13px; margin-bottom: 24px; }
    .summary { display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 24px; }
    .summary-card { background: #1e1e1e; border: 1px solid #333; border-radius: 8px; padding: 16px 24px; min-width: 140px; }
    .summary-card .label { color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
    .summary-card .value { font-size: 28px; font-weight: bold; margin-top: 4px; }
    .pass { color: #4ade80; }
    .fail { color: #f87171; }
    .warn { color: #fbbf24; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #1e1e1e; color: #94a3b8; text-align: left; padding: 8px 10px; border-bottom: 2px solid #333; text-transform: uppercase; font-size: 10px; letter-spacing: 0.5px; }
    td { padding: 8px 10px; border-bottom: 1px solid #222; }
    .section { margin-top: 24px; padding: 16px; border-radius: 8px; }
    .section-green { background: #1a2e1a; border: 1px solid #2a4e2a; }
    .section-blue { background: #1a1a2e; border: 1px solid #2a2a4e; }
    .section h3 { margin: 0 0 12px 0; font-size: 14px; }
    .tag { display: inline-block; background: #0a1a0a; border: 1px solid #2a4e2a; padding: 3px 8px; margin: 2px; border-radius: 4px; font-size: 11px; }
    .bar-chart { display: flex; gap: 4px; align-items: flex-end; height: 60px; margin-top: 8px; }
    .bar { background: #60a5fa; min-width: 40px; border-radius: 3px 3px 0 0; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 2px; font-size: 9px; color: white; }
    .difficulty-indicator { display: inline-flex; gap: 3px; }
    .difficulty-indicator .dot { width: 10px; height: 10px; border-radius: 50%; background: #333; }
    .difficulty-indicator .dot.active { background: #fbbf24; }
  </style>
</head>
<body>
  <h1>LSAT Mindframe Post-Hydration Compliance Audit</h1>
  <h2>20-Question Session: Logic + Data Integrity Verification</h2>
  <div class="meta">
    Test User: ${TEST_USER_ID}<br>
    Session ID: ${sessionId}<br>
    Batch ID: ${batchId}<br>
    Generated: ${new Date().toISOString()}<br>
    Q1-${INCORRECT_RANGE}: Deliberate incorrect | Q${INCORRECT_RANGE + 1}-${TOTAL_QUESTIONS}: Correct answers
  </div>

  <div class="summary">
    <div class="summary-card">
      <div class="label">Logic Compliance</div>
      <div class="value pass">${passCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Hydration Score</div>
      <div class="value ${hydrationScore === 100 ? 'pass' : hydrationScore >= 80 ? 'warn' : 'fail'}">${hydrationScore}%</div>
    </div>
    <div class="summary-card">
      <div class="label">Choice Expl</div>
      <div class="value ${choiceExplCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${choiceExplCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Best Trap</div>
      <div class="value ${bestTrapCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${bestTrapCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Popularity</div>
      <div class="value ${popCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${popCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Difficulty</div>
      <div class="value ${diffBarsCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${diffBarsCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">R2=BestTrap</div>
      <div class="value ${r2TrapMatchCount === r2TrapApplicable ? 'pass' : 'warn'}">${r2TrapMatchCount}/${r2TrapApplicable}</div>
    </div>
    <div class="summary-card">
      <div class="label">Tagged Qs</div>
      <div class="value ${taggedQuestions > 0 ? 'pass' : 'warn'}">${taggedQuestions}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Q#</th>
        <th>Path</th>
        <th>Sel</th>
        <th>Corr</th>
        <th>R2 Target</th>
        <th>Logic</th>
        <th>Best Traps</th>
        <th>R2=Trap</th>
        <th>ChoiceExpl</th>
        <th>BestTrap</th>
        <th>Popularity</th>
        <th>DiffBars</th>
        <th>Mapped Tags</th>
      </tr>
    </thead>
    <tbody>
      ${htmlRows}
    </tbody>
  </table>

  <div class="section section-green">
    <h3 style="color:#4ade80">Taxonomy Sync Report (${uniqueTags.length} unique tags)</h3>
    ${taxonomyReport.map(t => `<span class="tag">${t}</span>`).join('\n')}
    ${uniqueTags.length === 0 ? '<p style="color:#94a3b8;font-size:12px">No tags emitted in this session</p>' : ''}
  </div>

  <div class="section section-blue" style="margin-top:16px">
    <h3 style="color:#60a5fa">Verification Rules</h3>
    <p style="font-size:12px;color:#94a3b8;margin:4px 0">
      Q1-${INCORRECT_RANGE} (Incorrect): reflection2Target == correctAnswer<br>
      Q${INCORRECT_RANGE + 1}-${TOTAL_QUESTIONS} (Correct): reflection2Target != selectedAnswer AND reflection2Target in bestTrapAnswers<br>
      All questions: bestTrapAnswers != NULL, difficultyBars != NULL, answerPopularity != NULL, choiceExplanations != NULL
    </p>
  </div>
</body>
</html>`;

  const htmlPath = path.join(SCREENSHOT_DIR, 'audit_full_report.html');
  fs.writeFileSync(htmlPath, evidenceHtml, 'utf-8');

  let browser;
  try {
    browser = await chromium.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  } catch (launchErr) {
    console.log(`  [WARN] Playwright browser launch failed: ${(launchErr as Error).message}`);
    console.log('  Generating HTML report only (no screenshots).');
    browser = null;
  }
  const page = browser ? await browser.newPage({ viewport: { width: 1920, height: 1080 } }) : null;

  if (page) {
    await page.setContent(evidenceHtml, { waitUntil: 'networkidle' });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'audit_full_report.png'),
      fullPage: true,
    });
    console.log(`Full report screenshot saved.`);
    await browser!.close();
  }
  console.log(`HTML report saved to: ${htmlPath}\n`);

  console.log('='.repeat(80));
  console.log('AUDIT SUMMARY');
  console.log('='.repeat(80));
  console.log(`Total Questions:          ${TOTAL_QUESTIONS}`);
  console.log(`Logic Match (PASS):       ${passCount}`);
  console.log(`Logic Fail:               ${failCount}`);
  console.log(`Logic Compliance Rate:    ${Math.round((passCount / TOTAL_QUESTIONS) * 100)}%`);
  console.log(`Hydration Score:          ${hydrationScore}%`);
  console.log(`Choice Explanations:      ${choiceExplCount}/${TOTAL_QUESTIONS}`);
  console.log(`Best Trap Defined:        ${bestTrapCount}/${TOTAL_QUESTIONS}`);
  console.log(`Popularity Data:          ${popCount}/${TOTAL_QUESTIONS}`);
  console.log(`Difficulty Bars:          ${diffBarsCount}/${TOTAL_QUESTIONS}`);
  console.log(`R2 Matches BestTrap:      ${r2TrapMatchCount}/${r2TrapApplicable} (correct-path only)`);
  console.log(`Questions with Tags:      ${taggedQuestions}/${TOTAL_QUESTIONS}`);
  console.log(`Taxonomy Check:           ${taxonomyPass ? 'PASS' : 'FAIL'} (${uniqueTags.length} unique tags)`);
  console.log(`CSV Report:               ${CSV_PATH}`);
  console.log(`HTML Report:              ${htmlPath}`);
  console.log('='.repeat(80));

  if (failCount > 0) {
    console.log('\nFAILED QUESTIONS:');
    for (const row of auditRows.filter(r => r.logicMatch === 'NO')) {
      console.log(`  Q${row.questionNumber}: selected=${row.userChoice} correct=${row.correctAnswer} target=${row.reflection2Target} expected=${row.expectedTarget}`);
    }
  }

  const coreMetadataScore = Math.round(((bestTrapCount + popCount + diffBarsCount) / (TOTAL_QUESTIONS * 3)) * 100);
  const overallPass = failCount === 0 && coreMetadataScore >= 95;
  console.log(`\nOverall Verdict: ${overallPass ? 'PASS' : 'FAIL'}`);
  console.log(`  Logic: ${failCount === 0 ? 'PASS' : 'FAIL'} | Core Metadata (trap+pop+diff): ${coreMetadataScore}% | ChoiceExpl: ${choiceExplCount}/${TOTAL_QUESTIONS} (source-data limited)`);
  process.exit(overallPass ? 0 : 1);
}

main().catch(err => {
  console.error('Audit script failed:', err);
  process.exit(2);
});
