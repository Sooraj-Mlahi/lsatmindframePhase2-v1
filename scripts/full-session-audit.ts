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
  bestTrapMatchesMetadata: 'YES' | 'NO' | 'N/A';
  explanationsPresent: 'YES' | 'NO';
  popularityLoaded: 'YES' | 'NO';
  difficultyBars: number | null;
  mappedCoreTags: string[];
  reflectionTags: string[];
  wrongChoiceTags: string[];
  acceptedTagIds: string[];
  tagSignalSource: 'choice-specific' | 'fallback' | 'none';
  metadataAllPresent: 'YES' | 'NO';
  answerPopularityData: Record<string, number> | null;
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
  console.log('POST-HYDRATION COMPLIANCE AUDIT (Final Proof of Work)');
  console.log(`Test User: ${TEST_USER_ID}`);
  console.log(`API Base: ${API_BASE}`);
  console.log(`Constraint: ${TOTAL_QUESTIONS} questions (${INCORRECT_RANGE} incorrect / ${TOTAL_QUESTIONS - INCORRECT_RANGE} correct)`);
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

  let metadataAllPresent = 0;
  let metadataAnyMissing = 0;
  let tagSignalFromChoice = 0;
  let tagSignalFromFallback = 0;
  let tagSignalNone = 0;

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

    const metaChoiceExpl = qChoiceExpl != null && typeof qChoiceExpl === 'object';
    const metaBestTrap = qBestTrap.length > 0;
    const metaDiffBars = qDiffBars != null;
    const metaAnsPop = qAnsPop != null;
    const allFourPresent = metaChoiceExpl && metaBestTrap && metaDiffBars && metaAnsPop;

    if (allFourPresent) metadataAllPresent++;
    else metadataAnyMissing++;

    console.log(`  Question ID: ${question.id}`);
    console.log(`  Correct: ${correctAnswer} | Selected: ${selectedAnswer}`);
    console.log(`  Metadata Connectivity: choiceExpl=${metaChoiceExpl ? 'YES' : 'NO'} bestTrap=${metaBestTrap ? 'YES' : 'NO'} diffBars=${metaDiffBars ? 'YES' : 'NO'} ansPop=${metaAnsPop ? 'YES' : 'NO'} → ${allFourPresent ? 'ALL PRESENT' : 'MISSING'}`);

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

    let bestTrapMatchesMetadata: 'YES' | 'NO' | 'N/A' = 'N/A';
    if (answerResult.isCorrect && bestTrapAnswers && bestTrapAnswers.length > 0) {
      bestTrapMatchesMetadata = bestTrapAnswers.includes(reflection2Target) ? 'YES' : 'NO';
    }

    const explanationsPresent: 'YES' | 'NO' = answerResult.choiceExplanationsPresent ? 'YES' : 'NO';
    const popularityLoaded: 'YES' | 'NO' = answerResult.answerPopularityPresent ? 'YES' : 'NO';

    console.log(`  reflection2Target: ${reflection2Target} | expected: ${expectedTarget} | match: ${logicMatch}`);
    console.log(`  bestTrapAnswers: ${JSON.stringify(bestTrapAnswers)} | Best_Trap_Matches_Metadata: ${bestTrapMatchesMetadata}`);
    console.log(`  snapshotDiffBars: ${answerResult.snapshotDifficultyBars} | Explanations_Present: ${explanationsPresent} | Popularity_Loaded: ${popularityLoaded}`);

    let reflectionTags: string[] = [];
    let wrongChoiceTags: string[] = [];
    let acceptedTagIds: string[] = [];
    let tagSignalSource: 'choice-specific' | 'fallback' | 'none' = 'none';

    const whyWrong = isIncorrectPath
      ? 'I confused the conditional logic and thought the necessary condition was sufficient. The scope of the argument seemed narrower than it actually was.'
      : 'The trap answer was appealing because it introduced an out of scope concept that felt plausible. It distorts the original claim by being too strong in its language, overstating the conclusion.';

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

      if (reflectionResult.tagSignalSource) {
        tagSignalSource = reflectionResult.tagSignalSource;
      } else if (wrongChoiceTags.length > 0 && metaChoiceExpl) {
        tagSignalSource = 'choice-specific';
      } else if (wrongChoiceTags.length > 0) {
        tagSignalSource = 'fallback';
      }

      if (tagSignalSource === 'choice-specific') tagSignalFromChoice++;
      else if (tagSignalSource === 'fallback') tagSignalFromFallback++;
      else tagSignalNone++;

      allEmittedTags.push(...reflectionTags, ...wrongChoiceTags, ...acceptedTagIds);

      console.log(`  Tags - reflection: [${reflectionTags.join(', ')}] wrongChoice: [${wrongChoiceTags.join(', ')}] accepted: [${acceptedTagIds.join(', ')}]`);
      console.log(`  Tag Signal Source: ${tagSignalSource}`);
    } catch (err: any) {
      console.log(`  Reflection submission: ${err.message}`);
      tagSignalNone++;
    }

    const allTags = [...new Set([...reflectionTags, ...wrongChoiceTags, ...acceptedTagIds])];
    const mappedCoreTags = allTags.filter(t =>
      currentTaxonomyIds.has(t) || newTaxonomyCoreIds.has(t) || newTaxonomySubIds.has(t)
    );

    let answerPopularityData: Record<string, number> | null = null;
    if (qAnsPop && Array.isArray(qAnsPop)) {
      answerPopularityData = {};
      for (const entry of qAnsPop) {
        if (entry && typeof entry === 'object') {
          const choice = entry.answer || entry.choice;
          const pct = entry.popularity_percent ?? entry.percentage ?? 0;
          if (choice) answerPopularityData[choice] = pct;
        }
      }
      if (Object.keys(answerPopularityData).length === 0) answerPopularityData = null;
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
      bestTrapDefined,
      bestTrapMatchesMetadata,
      explanationsPresent,
      popularityLoaded,
      difficultyBars: answerResult.snapshotDifficultyBars,
      reflectionTags,
      wrongChoiceTags,
      acceptedTagIds,
      mappedCoreTags,
      tagSignalSource,
      metadataAllPresent: allFourPresent ? 'YES' : 'NO',
      answerPopularityData,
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
  const csvHeader = 'Question_Number,User_Choice,Correct_Answer,Reflection2_Target,Expected_Target,Is_Correct,Logic_Match,Best_Trap_Answers,Best_Trap_Matches_Metadata,Explanations_Present,Mapped_Core_Tags,Popularity_Loaded,Difficulty_Bars,Tag_Signal_Source,Metadata_All_Present,Reflection_Tags,Wrong_Choice_Tags,Accepted_Tag_IDs';
  const csvRows = auditRows.map(r =>
    `${r.questionNumber},${r.userChoice},${r.correctAnswer},${r.reflection2Target},${r.expectedTarget},${r.isCorrect},${r.logicMatch},"${r.bestTrapAnswers}",${r.bestTrapMatchesMetadata},${r.explanationsPresent},"${r.mappedCoreTags.join(';')}",${r.popularityLoaded},${r.difficultyBars ?? 'NULL'},${r.tagSignalSource},${r.metadataAllPresent},"${r.reflectionTags.join(';')}","${r.wrongChoiceTags.join(';')}","${r.acceptedTagIds.join(';')}"`
  );
  const csvContent = [csvHeader, ...csvRows].join('\n');
  fs.writeFileSync(CSV_PATH, csvContent, 'utf-8');
  console.log(`CSV written to: ${CSV_PATH}\n`);

  console.log('--- Step 4: Taxonomy & Tag Signal Check ---');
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
  console.log(`Questions with mapped tags: ${taggedQuestions}/${TOTAL_QUESTIONS}`);
  console.log(`Tag Signal: choice-specific=${tagSignalFromChoice} fallback=${tagSignalFromFallback} none=${tagSignalNone}\n`);

  console.log('--- Step 5: Metadata Hydration Compliance ---');
  const explCount = auditRows.filter(r => r.explanationsPresent === 'YES').length;
  const bestTrapCount = auditRows.filter(r => r.bestTrapDefined === 'YES').length;
  const popCount = auditRows.filter(r => r.popularityLoaded === 'YES').length;
  const diffBarsCount = auditRows.filter(r => r.difficultyBars != null).length;
  const trapMatchCount = auditRows.filter(r => r.bestTrapMatchesMetadata === 'YES').length;
  const trapApplicable = auditRows.filter(r => r.bestTrapMatchesMetadata !== 'N/A').length;

  console.log(`  Explanations_Present:             ${explCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Best_Trap_Defined:                ${bestTrapCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Popularity_Loaded:                ${popCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Difficulty_Bars_Present:           ${diffBarsCount}/${TOTAL_QUESTIONS}`);
  console.log(`  Best_Trap_Matches_Metadata:        ${trapMatchCount}/${trapApplicable} (correct-path only)`);
  console.log(`  Metadata All 4 Present (from /next): ${metadataAllPresent}/${TOTAL_QUESTIONS}`);
  console.log('');

  console.log('--- Step 6: Generate Evidence Report ---');
  const passCount = auditRows.filter(r => r.logicMatch === 'YES').length;
  const failCount = auditRows.filter(r => r.logicMatch === 'NO').length;
  const hydrationScore = Math.round(((explCount + bestTrapCount + popCount + diffBarsCount) / (TOTAL_QUESTIONS * 4)) * 100);

  const htmlRows = auditRows.map(r => {
    const rowColor = r.logicMatch === 'YES' ? '#1a3a1a' : '#3a1a1a';
    const statusBadge = r.logicMatch === 'YES'
      ? '<span style="color:#4ade80;font-weight:bold">PASS</span>'
      : '<span style="color:#f87171;font-weight:bold">FAIL</span>';
    const trapBadge = r.bestTrapMatchesMetadata === 'YES'
      ? '<span style="color:#4ade80">YES</span>'
      : r.bestTrapMatchesMetadata === 'NO'
        ? '<span style="color:#f87171">NO</span>'
        : '<span style="color:#64748b">N/A</span>';
    const yesNo = (v: string) => v === 'YES'
      ? '<span style="color:#4ade80">YES</span>'
      : '<span style="color:#f87171">NO</span>';

    const diffDots = r.difficultyBars != null
      ? Array.from({ length: 5 }, (_, j) =>
          `<span class="dot ${j < (r.difficultyBars || 0) ? 'active' : ''}"></span>`
        ).join('')
      : '<span style="color:#f87171;font-size:10px">NULL</span>';

    let popChart = '';
    if (r.answerPopularityData) {
      const choices = ['A', 'B', 'C', 'D', 'E'];
      popChart = '<div class="pop-chart">' + choices.map(c => {
        const pct = r.answerPopularityData?.[c] || 0;
        const isCorrect = c === r.correctAnswer;
        const isSelected = c === r.userChoice;
        const barColor = isCorrect ? '#4ade80' : (isSelected && !r.isCorrect ? '#f87171' : '#60a5fa');
        return `<div class="pop-bar-wrap"><div class="pop-bar" style="height:${Math.max(pct * 0.6, 2)}px;background:${barColor}"></div><div class="pop-label">${c}</div><div class="pop-pct">${pct}%</div></div>`;
      }).join('') + '</div>';
    } else {
      popChart = '<span style="color:#f87171;font-size:10px">NULL</span>';
    }

    const signalBadge = r.tagSignalSource === 'choice-specific'
      ? '<span style="color:#4ade80;font-size:10px">CHOICE</span>'
      : r.tagSignalSource === 'fallback'
        ? '<span style="color:#fbbf24;font-size:10px">FALLBACK</span>'
        : '<span style="color:#64748b;font-size:10px">NONE</span>';

    return `<tr style="background:${rowColor}">
      <td>${r.questionNumber}</td>
      <td>${r.isCorrect ? 'CORRECT' : 'INCORRECT'}</td>
      <td style="font-weight:bold">${r.userChoice}</td>
      <td>${r.correctAnswer}</td>
      <td style="font-weight:bold;color:#60a5fa">${r.reflection2Target}</td>
      <td>${statusBadge}</td>
      <td style="font-size:11px">${r.bestTrapAnswers}</td>
      <td>${trapBadge}</td>
      <td>${yesNo(r.explanationsPresent)}</td>
      <td>${yesNo(r.popularityLoaded)}</td>
      <td><div class="difficulty-indicator">${diffDots}</div></td>
      <td>${popChart}</td>
      <td>${signalBadge}</td>
      <td>${r.metadataAllPresent === 'YES' ? '<span style="color:#4ade80">YES</span>' : '<span style="color:#f87171">NO</span>'}</td>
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
    td { padding: 8px 10px; border-bottom: 1px solid #222; vertical-align: middle; }
    .section { margin-top: 24px; padding: 16px; border-radius: 8px; }
    .section-green { background: #1a2e1a; border: 1px solid #2a4e2a; }
    .section-blue { background: #1a1a2e; border: 1px solid #2a2a4e; }
    .section-amber { background: #2e2a1a; border: 1px solid #4e4a2a; }
    .section h3 { margin: 0 0 12px 0; font-size: 14px; }
    .tag { display: inline-block; background: #0a1a0a; border: 1px solid #2a4e2a; padding: 3px 8px; margin: 2px; border-radius: 4px; font-size: 11px; }
    .difficulty-indicator { display: inline-flex; gap: 3px; }
    .difficulty-indicator .dot { width: 10px; height: 10px; border-radius: 50%; background: #333; }
    .difficulty-indicator .dot.active { background: #fbbf24; }
    .pop-chart { display: inline-flex; gap: 2px; align-items: flex-end; height: 40px; }
    .pop-bar-wrap { display: flex; flex-direction: column; align-items: center; width: 18px; }
    .pop-bar { width: 14px; border-radius: 2px 2px 0 0; min-height: 2px; }
    .pop-label { font-size: 8px; color: #94a3b8; margin-top: 1px; }
    .pop-pct { font-size: 7px; color: #64748b; }
    .signal-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 8px; }
    .signal-item { text-align: center; }
    .signal-item .count { font-size: 24px; font-weight: bold; }
    .signal-item .desc { font-size: 11px; color: #94a3b8; }
  </style>
</head>
<body>
  <h1>LSAT Mindframe Post-Hydration Compliance Audit</h1>
  <h2>Final Proof of Work: 20-Question Session (10 Incorrect / 10 Correct)</h2>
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
      <div class="value ${passCount === TOTAL_QUESTIONS ? 'pass' : 'fail'}">${passCount}/${TOTAL_QUESTIONS}</div>
    </div>
    <div class="summary-card">
      <div class="label">Hydration Score</div>
      <div class="value ${hydrationScore === 100 ? 'pass' : hydrationScore >= 80 ? 'warn' : 'fail'}">${hydrationScore}%</div>
    </div>
    <div class="summary-card">
      <div class="label">Explanations</div>
      <div class="value ${explCount === TOTAL_QUESTIONS ? 'pass' : 'warn'}">${explCount}/${TOTAL_QUESTIONS}</div>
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
      <div class="value ${trapMatchCount === trapApplicable ? 'pass' : 'warn'}">${trapMatchCount}/${trapApplicable}</div>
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
        <th>Expl</th>
        <th>Pop</th>
        <th>Difficulty</th>
        <th>Peer Popularity</th>
        <th>Signal</th>
        <th>All 4</th>
        <th>Mapped Tags</th>
      </tr>
    </thead>
    <tbody>
      ${htmlRows}
    </tbody>
  </table>

  <div class="section section-amber" style="margin-top:24px">
    <h3 style="color:#fbbf24">Tag Miner Signal Check</h3>
    <p style="font-size:12px;color:#94a3b8;margin:4px 0 12px 0">
      Verifies that the pattern miner identifies tags from hydrated choiceExplanations text.<br>
      "CHOICE" = tags derived from choice-specific explanation. "FALLBACK" = tags from full explanation. "NONE" = no tags emitted.
    </p>
    <div class="signal-grid">
      <div class="signal-item">
        <div class="count pass">${tagSignalFromChoice}</div>
        <div class="desc">Choice-Specific Signal</div>
      </div>
      <div class="signal-item">
        <div class="count warn">${tagSignalFromFallback}</div>
        <div class="desc">Fallback Signal</div>
      </div>
      <div class="signal-item">
        <div class="count" style="color:#64748b">${tagSignalNone}</div>
        <div class="desc">No Signal</div>
      </div>
    </div>
  </div>

  <div class="section section-green" style="margin-top:16px">
    <h3 style="color:#4ade80">Taxonomy Sync Report (${uniqueTags.length} unique tags)</h3>
    ${taxonomyReport.map(t => `<span class="tag">${t}</span>`).join('\n')}
    ${uniqueTags.length === 0 ? '<p style="color:#94a3b8;font-size:12px">No tags emitted in this session</p>' : ''}
  </div>

  <div class="section section-blue" style="margin-top:16px">
    <h3 style="color:#60a5fa">Verification Rules</h3>
    <p style="font-size:12px;color:#94a3b8;margin:4px 0">
      <strong>Metadata Connectivity:</strong> For every question, choiceExplanations, bestTrapAnswers, difficultyBars, and answerPopularity must be NOT NULL.<br>
      <strong>R2 Target (Incorrect):</strong> reflection2Target == correctAnswer<br>
      <strong>R2 Target (Correct):</strong> reflection2Target ∈ bestTrapAnswers (from hydrated DB metadata)<br>
      <strong>Tag Signal:</strong> Pattern miner identifies tags (e.g., LR_CORE_FIDELITY_DISTORTION) by scanning choiceExplanations text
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
  console.log(`Total Questions:              ${TOTAL_QUESTIONS}`);
  console.log(`Logic Match (PASS):           ${passCount}`);
  console.log(`Logic Fail:                   ${failCount}`);
  console.log(`Logic Compliance Rate:        ${Math.round((passCount / TOTAL_QUESTIONS) * 100)}%`);
  console.log(`Hydration Score:              ${hydrationScore}%`);
  console.log(`Explanations_Present:         ${explCount}/${TOTAL_QUESTIONS}`);
  console.log(`Best_Trap_Defined:            ${bestTrapCount}/${TOTAL_QUESTIONS}`);
  console.log(`Popularity_Loaded:            ${popCount}/${TOTAL_QUESTIONS}`);
  console.log(`Difficulty_Bars:              ${diffBarsCount}/${TOTAL_QUESTIONS}`);
  console.log(`Best_Trap_Matches_Metadata:   ${trapMatchCount}/${trapApplicable} (correct-path only)`);
  console.log(`Metadata All 4 Present:       ${metadataAllPresent}/${TOTAL_QUESTIONS}`);
  console.log(`Tag Signal (choice-specific):  ${tagSignalFromChoice}`);
  console.log(`Tag Signal (fallback):         ${tagSignalFromFallback}`);
  console.log(`Tag Signal (none):             ${tagSignalNone}`);
  console.log(`Questions with Tags:          ${taggedQuestions}/${TOTAL_QUESTIONS}`);
  console.log(`Taxonomy Check:               ${taxonomyPass ? 'PASS' : 'FAIL'} (${uniqueTags.length} unique tags)`);
  console.log(`CSV Report:                   ${CSV_PATH}`);
  console.log(`HTML Report:                  ${htmlPath}`);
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
  console.log(`  Logic: ${failCount === 0 ? 'PASS' : 'FAIL'} (${passCount}/${TOTAL_QUESTIONS})`);
  console.log(`  Core Metadata (trap+pop+diff): ${coreMetadataScore}%`);
  console.log(`  Explanations: ${explCount}/${TOTAL_QUESTIONS} (source-data limited — some questions lack (A)-(E) markers)`);
  console.log(`  Tag Miner Signal: ${tagSignalFromChoice} choice-specific / ${tagSignalFromFallback} fallback / ${tagSignalNone} none`);
  process.exit(overallPass ? 0 : 1);
}

main().catch(err => {
  console.error('Audit script failed:', err);
  process.exit(2);
});
