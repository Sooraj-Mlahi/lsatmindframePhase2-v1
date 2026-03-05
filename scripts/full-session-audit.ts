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
}

interface QuestionData {
  id: string;
  questionText: string;
  questionType: string;
  correctAnswer: string;
  answerChoices: Record<string, string>;
  bestTrapAnswers?: string[] | null;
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
  reflectionTags: string[];
  wrongChoiceTags: string[];
  acceptedTagIds: string[];
}

async function apiCall<T>(method: string, endpoint: string, body?: any): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const opts: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-test-user': TEST_USER_ID,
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
  console.log('FULL SESSION COMPLIANCE AUDIT');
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

    console.log(`  Question ID: ${question.id}`);
    console.log(`  Correct: ${correctAnswer} | Selected: ${selectedAnswer}`);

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
      logicMatch = reflection2Target !== selectedAnswer ? 'YES' : 'NO';
    }

    console.log(`  reflection2Target: ${reflection2Target} | expected: ${expectedTarget} | match: ${logicMatch}`);
    console.log(`  bestTrapAnswers: ${JSON.stringify(bestTrapAnswers)}`);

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
      reflectionTags,
      wrongChoiceTags,
      acceptedTagIds,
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
  const csvHeader = 'Question_Number,User_Choice,Correct_Answer,Reflection2_Target,Expected_Target,Is_Correct,Logic_Match,Best_Trap_Answers,Reflection_Tags,Wrong_Choice_Tags,Accepted_Tag_IDs';
  const csvRows = auditRows.map(r =>
    `${r.questionNumber},${r.userChoice},${r.correctAnswer},${r.reflection2Target},${r.expectedTarget},${r.isCorrect},${r.logicMatch},"${r.bestTrapAnswers}","${r.reflectionTags.join(';')}","${r.wrongChoiceTags.join(';')}","${r.acceptedTagIds.join(';')}"`
  );
  const csvContent = [csvHeader, ...csvRows].join('\n');
  fs.writeFileSync(CSV_PATH, csvContent, 'utf-8');
  console.log(`CSV written to: ${CSV_PATH}\n`);

  console.log('--- Step 4: Taxonomy Compliance Check ---');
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
    console.log('  [INFO] No tags were emitted during this session (questions may lack explanations for trap tag extraction).');
  }

  console.log(`\nTaxonomy result: ${taxonomyPass ? 'PASS' : 'FAIL'} (${uniqueTags.length} unique tags checked)\n`);

  console.log('--- Step 5: Generate Evidence Screenshots ---');
  let browser;
  try {
    browser = await chromium.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  } catch (launchErr) {
    console.log(`  [WARN] Playwright browser launch failed: ${(launchErr as Error).message}`);
    console.log('  Generating HTML report only (no screenshots).');
    browser = null;
  }
  const page = browser ? await browser.newPage({ viewport: { width: 1920, height: 1080 } }) : null;

  const passCount = auditRows.filter(r => r.logicMatch === 'YES').length;
  const failCount = auditRows.filter(r => r.logicMatch === 'NO').length;

  const htmlRows = auditRows.map(r => {
    const rowColor = r.logicMatch === 'YES' ? '#1a3a1a' : '#3a1a1a';
    const statusBadge = r.logicMatch === 'YES'
      ? '<span style="color:#4ade80;font-weight:bold">PASS</span>'
      : '<span style="color:#f87171;font-weight:bold">FAIL</span>';

    return `<tr style="background:${rowColor}">
      <td>${r.questionNumber}</td>
      <td>${r.isCorrect ? 'CORRECT' : 'INCORRECT'}</td>
      <td style="font-weight:bold">${r.userChoice}</td>
      <td>${r.correctAnswer}</td>
      <td style="font-weight:bold;color:#60a5fa">${r.reflection2Target}</td>
      <td>${r.expectedTarget}</td>
      <td>${statusBadge}</td>
      <td style="font-size:11px">${r.bestTrapAnswers}</td>
      <td style="font-size:11px">${r.acceptedTagIds.join(', ') || '-'}</td>
    </tr>`;
  }).join('\n');

  const evidenceHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>LSAT Mindframe - Full Session Compliance Audit</title>
  <style>
    body { font-family: 'JetBrains Mono', 'Courier New', monospace; background: #0a0a0a; color: #e5e5e5; margin: 0; padding: 32px; }
    h1 { color: #60a5fa; font-size: 28px; margin-bottom: 4px; }
    h2 { color: #94a3b8; font-size: 16px; font-weight: normal; margin-top: 0; }
    .meta { color: #64748b; font-size: 13px; margin-bottom: 24px; }
    .summary { display: flex; gap: 32px; margin-bottom: 24px; }
    .summary-card { background: #1e1e1e; border: 1px solid #333; border-radius: 8px; padding: 16px 24px; }
    .summary-card .label { color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
    .summary-card .value { font-size: 32px; font-weight: bold; margin-top: 4px; }
    .pass { color: #4ade80; }
    .fail { color: #f87171; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { background: #1e1e1e; color: #94a3b8; text-align: left; padding: 10px 12px; border-bottom: 2px solid #333; text-transform: uppercase; font-size: 11px; letter-spacing: 0.5px; }
    td { padding: 10px 12px; border-bottom: 1px solid #222; }
    .rule { margin-top: 24px; padding: 16px; background: #1a1a2e; border: 1px solid #2a2a4e; border-radius: 8px; font-size: 12px; color: #94a3b8; }
    .rule strong { color: #60a5fa; }
    .taxonomy { margin-top: 24px; padding: 16px; background: #1a2e1a; border: 1px solid #2a4e2a; border-radius: 8px; }
    .taxonomy h3 { color: #4ade80; font-size: 14px; margin: 0 0 8px 0; }
    .taxonomy .tag { display: inline-block; background: #0a1a0a; border: 1px solid #2a4e2a; padding: 3px 8px; margin: 2px; border-radius: 4px; font-size: 11px; }
  </style>
</head>
<body>
  <h1>LSAT Mindframe Compliance Audit</h1>
  <h2>Reflection 2 Target Logic - Full 20-Question Session</h2>
  <div class="meta">
    Test User: ${TEST_USER_ID}<br>
    Session ID: ${sessionId}<br>
    Batch ID: ${batchId}<br>
    Generated: ${new Date().toISOString()}<br>
    Questions 1-${INCORRECT_RANGE}: Deliberate incorrect answers | Questions ${INCORRECT_RANGE + 1}-${TOTAL_QUESTIONS}: Correct answers
  </div>

  <div class="summary">
    <div class="summary-card">
      <div class="label">Logic Matches</div>
      <div class="value pass">${passCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Logic Failures</div>
      <div class="value ${failCount > 0 ? 'fail' : 'pass'}">${failCount}</div>
    </div>
    <div class="summary-card">
      <div class="label">Compliance Rate</div>
      <div class="value ${passCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${Math.round((passCount / TOTAL_QUESTIONS) * 100)}%</div>
    </div>
    <div class="summary-card">
      <div class="label">Taxonomy</div>
      <div class="value ${taxonomyPass ? 'pass' : 'fail'}">${taxonomyPass ? 'PASS' : 'FAIL'}</div>
    </div>
  </div>

  <div class="rule">
    <strong>Verification Rules:</strong><br>
    Q1-${INCORRECT_RANGE} (Incorrect Path): reflection2Target must equal correctAnswer<br>
    Q${INCORRECT_RANGE + 1}-${TOTAL_QUESTIONS} (Correct Path): reflection2Target must NOT equal selectedAnswer
  </div>

  <table>
    <thead>
      <tr>
        <th>Q#</th>
        <th>Path</th>
        <th>Selected</th>
        <th>Correct</th>
        <th>R2 Target</th>
        <th>Expected</th>
        <th>Logic</th>
        <th>Best Traps</th>
        <th>Tags</th>
      </tr>
    </thead>
    <tbody>
      ${htmlRows}
    </tbody>
  </table>

  <div class="taxonomy">
    <h3>Taxonomy Sync Report (${uniqueTags.length} unique tags)</h3>
    ${taxonomyReport.map(t => `<span class="tag">${t}</span>`).join('\n')}
    ${uniqueTags.length === 0 ? '<p style="color:#94a3b8;font-size:12px">No tags emitted (questions may lack choice-level explanations)</p>' : ''}
  </div>
</body>
</html>`;

  const htmlPath = path.join(SCREENSHOT_DIR, 'audit_full_report.html');
  fs.writeFileSync(htmlPath, evidenceHtml, 'utf-8');

  if (page) {
    await page.setContent(evidenceHtml, { waitUntil: 'networkidle' });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'audit_full_report.png'),
      fullPage: true,
    });
    console.log(`Full report screenshot saved.`);

    for (const row of auditRows) {
      const status = row.logicMatch === 'YES' ? 'PASS' : 'FAIL';
      const filename = `audit_Q${String(row.questionNumber).padStart(2, '0')}_${status}_${row.reflection2Target}.png`;

      const qHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: 'JetBrains Mono', monospace; background: #0a0a0a; color: #e5e5e5; margin: 0; padding: 32px; }
    h1 { color: #60a5fa; font-size: 22px; }
    .badge { display: inline-block; padding: 4px 16px; border-radius: 4px; font-size: 18px; font-weight: bold; margin-bottom: 16px; }
    .badge-pass { background: #052e16; color: #4ade80; border: 1px solid #166534; }
    .badge-fail { background: #2a0a0a; color: #f87171; border: 1px solid #7f1d1d; }
    .field { margin: 8px 0; }
    .label { color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
    .value { font-size: 20px; margin-top: 2px; }
    .highlight { color: #60a5fa; font-weight: bold; }
    .grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; margin-top: 16px; }
    .card { background: #1e1e1e; border: 1px solid #333; border-radius: 8px; padding: 16px; }
  </style>
</head>
<body>
  <h1>Question ${row.questionNumber} / ${TOTAL_QUESTIONS}</h1>
  <div class="badge ${status === 'PASS' ? 'badge-pass' : 'badge-fail'}">${status}</div>
  <div class="field">
    <div class="label">Path</div>
    <div class="value">${row.isCorrect ? 'CORRECT' : 'INCORRECT'} answer selected</div>
  </div>
  <div class="grid">
    <div class="card">
      <div class="label">User Selected</div>
      <div class="value highlight">${row.userChoice}</div>
    </div>
    <div class="card">
      <div class="label">Correct Answer</div>
      <div class="value">${row.correctAnswer}</div>
    </div>
    <div class="card">
      <div class="label">Reflection 2 Target</div>
      <div class="value highlight">${row.reflection2Target}</div>
    </div>
  </div>
  <div class="grid" style="grid-template-columns:1fr 1fr">
    <div class="card">
      <div class="label">Expected Target</div>
      <div class="value">${row.expectedTarget}</div>
    </div>
    <div class="card">
      <div class="label">Best Trap Answers</div>
      <div class="value" style="font-size:14px">${row.bestTrapAnswers}</div>
    </div>
  </div>
  <div class="card" style="margin-top:16px">
    <div class="label">Verification Rule</div>
    <div class="value" style="font-size:14px">${!row.isCorrect
        ? `Target (${row.reflection2Target}) == Correct (${row.correctAnswer}) -> ${row.reflection2Target === row.correctAnswer ? 'PASS' : 'FAIL'}`
        : `Target (${row.reflection2Target}) != Selected (${row.userChoice}) -> ${row.reflection2Target !== row.userChoice ? 'PASS' : 'FAIL'}`
      }</div>
  </div>
  <div class="card" style="margin-top:16px">
    <div class="label">Tags Emitted</div>
    <div class="value" style="font-size:12px">
      Reflection: ${row.reflectionTags.join(', ') || 'none'}<br>
      Wrong Choice: ${row.wrongChoiceTags.join(', ') || 'none'}<br>
      Accepted: ${row.acceptedTagIds.join(', ') || 'none'}
    </div>
  </div>
</body>
</html>`;

      await page.setContent(qHtml, { waitUntil: 'networkidle' });
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, filename),
        fullPage: true,
      });
    }

    await browser!.close();
    console.log(`Individual question screenshots saved to: ${SCREENSHOT_DIR}/`);
  }
  console.log(`HTML report saved to: ${htmlPath}\n`);

  console.log('='.repeat(80));
  console.log('AUDIT SUMMARY');
  console.log('='.repeat(80));
  console.log(`Total Questions:     ${TOTAL_QUESTIONS}`);
  console.log(`Logic Match (PASS):  ${passCount}`);
  console.log(`Logic Fail:          ${failCount}`);
  console.log(`Compliance Rate:     ${Math.round((passCount / TOTAL_QUESTIONS) * 100)}%`);
  console.log(`Taxonomy Check:      ${taxonomyPass ? 'PASS' : 'FAIL'} (${uniqueTags.length} unique tags)`);
  console.log(`CSV Report:          ${CSV_PATH}`);
  console.log(`Screenshots:         ${SCREENSHOT_DIR}/`);
  console.log('='.repeat(80));

  if (failCount > 0) {
    console.log('\nFAILED QUESTIONS:');
    for (const row of auditRows.filter(r => r.logicMatch === 'NO')) {
      console.log(`  Q${row.questionNumber}: selected=${row.userChoice} correct=${row.correctAnswer} target=${row.reflection2Target} expected=${row.expectedTarget}`);
    }
  }

  process.exit(failCount > 0 ? 1 : 0);
}

main().catch(err => {
  console.error('Audit script failed:', err);
  process.exit(2);
});
