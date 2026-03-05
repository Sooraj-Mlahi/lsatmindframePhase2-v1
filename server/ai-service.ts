import axios from 'axios';
import { prisma } from './db';
import { captureEvent } from './services/posthog-service';

const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY;
const DASHSCOPE_ENDPOINT = 'https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/text-generation/generation';

// AI logging context - stored per-request to handle parallel calls
interface AiLogContext {
  userId: string;
  endpoint: string;
  batchId?: string;
  attemptId?: string;
}

let currentLogContext: AiLogContext | null = null;

export function setAiLogContext(userId: string | null | undefined, endpoint: string, opts?: { batchId?: string; attemptId?: string }) {
  currentLogContext = {
    userId: userId || 'anonymous',
    endpoint,
    batchId: opts?.batchId,
    attemptId: opts?.attemptId,
  };
}

// Get context without clearing (for parallel calls)
function getLogContext(): AiLogContext | null {
  return currentLogContext;
}

// Clear context after all parallel calls complete
export function clearAiLogContext() {
  currentLogContext = null;
}

interface DashScopeMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface DashScopeRequest {
  model: string;
  input: {
    messages: DashScopeMessage[];
  };
  parameters?: {
    result_format?: 'message';
    max_tokens?: number;
    temperature?: number;
  };
}

interface DashScopeResponse {
  output: {
    text?: string;
    choices?: Array<{
      message: {
        content: string;
      };
    }>;
  };
  usage: {
    total_tokens: number;
  };
}

/**
 * Generate AI insight for a student's reflection on an incorrect answer
 * Uses qwen-turbo for fast, tactical feedback (inline insights)
 */
export async function generateInlineInsight(params: {
  questionType: string;
  questionText: string;
  stimulus?: string;
  correctAnswer: string;
  selectedAnswer: string;
  whyWrongAppealed: string;
  whyRightDidntAppeal?: string;
}): Promise<string> {
  const {
    questionType,
    questionText,
    stimulus,
    correctAnswer,
    selectedAnswer,
    whyWrongAppealed,
    whyRightDidntAppeal,
  } = params;

  const systemPrompt = `You are an elite LSAT diagnostician speaking directly to the student. Every insight must be COMPLETELY UNIQUE and use second-person language.

ABSOLUTE PROHIBITIONS - NEVER use these openings:
❌ "The student [any verb]..."
❌ "Misreading..." (overused)
❌ "The argument [any verb]..."
❌ "The reasoning [any verb]..."
❌ "There was confusion..."
❌ "Treats..." (overused)

REQUIRED: Use VARIED second-person openings like:
✓ "You conflated X with Y, which..."
✓ "Your reasoning overlooked the distinction between..."
✓ "You failed to recognize that..."
✓ "You treated X as if it were Y when..."
✓ "You equated correlation with causation by..."
✓ "You ignored the gap between..."
✓ "You confused necessary with sufficient conditions..."
✓ "You overextended from limited evidence..."
✓ "Your error was assuming that..."
✓ "You reversed the conditional by..."
✓ "You missed that..."
✓ "Your selection ignored..."

Under 50 words. Direct, diagnostic, and student-facing. EVERY insight must start with a DIFFERENT opening.`;

  const userPrompt = `
Type: ${questionType}
${stimulus ? `Stimulus: ${stimulus}\n` : ''}
Question: ${questionText}

Wrong: ${selectedAnswer}
Correct: ${correctAnswer}

Student said: "${whyWrongAppealed}"
${whyRightDidntAppeal ? `"${whyRightDidntAppeal}"` : ''}

Write a 50-word diagnosis. START WITH A UNIQUE OPENING - do NOT use any prohibited patterns. Be surgical and specific to THIS error.`;

  try {
    const response = await callDashScope('qwen-turbo', systemPrompt, userPrompt, 120);
    return response.trim();
  } catch (error) {
    console.error('Error generating inline insight:', error);
    return 'Unable to generate insight at this time.';
  }
}

/**
 * Generate error tag/classification for a question attempt
 * Uses qwen-max for deep reasoning analysis
 */
export async function generateErrorTag(params: {
  questionType: string;
  questionText: string;
  stimulus?: string;
  whyWrongAppealed: string;
}): Promise<string> {
  const { questionType, questionText, stimulus, whyWrongAppealed } = params;

  const systemPrompt = `You are an LSAT logic expert. You MUST categorize user reflections ONLY into the following 24 Family IDs. Return ONLY the ID, nothing else.

LR_CORE_SCOPE_OUT_OF_SCOPE - Introduces entities, times, or domains not in the stimulus
LR_CORE_SCOPE_WRONG_FOCUS - Uses correct entities but addresses wrong relationship
LR_CORE_SCOPE_TOO_NARROW - Captures only a slice of the required target
LR_CORE_SCOPE_TOO_BROAD - Overgeneralizes beyond what the argument supports
LR_CORE_FIDELITY_DISTORTION - Misstates, twists, or equivocates a key term
LR_CORE_FIDELITY_TOO_STRONG - Uses unwarranted absolutes (all, every, always)
LR_CORE_FIDELITY_TOO_WEAK - Hedges or is too vague to matter
LR_CORE_FIDELITY_REVERSAL - Gets the relationship backwards (180)
LR_CORE_LOGIC_NECESSITY_SUFFICIENCY - Confuses necessary and sufficient conditions
LR_CORE_LOGIC_QUANTIFIERS_SCOPE - Shifts quantifiers (some→all, most→every)
LR_CORE_LOGIC_FALSE_CHOICE - Creates a false dichotomy or either-or framing
LR_CORE_LOGIC_CONDITIONAL_CHAIN - Bad contrapositive or converse error
LR_CORE_CAUSAL_CORRELATION - Treats correlation as causation
LR_CORE_CAUSAL_ALTERNATIVE - Overlooks alternative explanations
LR_CORE_CAUSAL_REVERSE - Reverses cause and effect direction
LR_CORE_CAUSAL_MECHANISM - Confuses causal mechanism or pathway
LR_CORE_ROLE_PREMISE_CONCLUSION - Confuses premise and conclusion roles
LR_CORE_ROLE_SUPPORT_MISMATCH - Evidence doesn't match the claim type
LR_CORE_ROLE_GENERALIZATION_SAMPLE - Uses unrepresentative or biased sample
LR_CORE_ROLE_COMPARISON_BASELINE - Inapplicable analogy or flawed comparison
LR_CORE_TASK_IMPACT_MISFIT - No logical impact even if true
LR_CORE_TASK_ASSUMPTION_MISFIT - Wrong kind of assumption for this task
LR_CORE_TASK_PRINCIPLE_ERROR - Normative leap (facts to "should")
LR_CORE_TASK_METHOD_FLAW_ERROR - Misidentifies the flaw or method

Do not use any other labels.`;

  const userPrompt = `
Question Type: ${questionType}
${stimulus ? `Stimulus: ${stimulus.substring(0, 500)}...\n` : ''}
Question: ${questionText}

Student's reasoning for wrong answer:
"${whyWrongAppealed}"

Return ONLY the Core-24 ID (e.g., "LR_CORE_FIDELITY_REVERSAL" or "LR_CORE_LOGIC_NECESSITY_SUFFICIENCY").`;

  try {
    const response = await callDashScope('qwen-max', systemPrompt, userPrompt, 50);
    return response.trim();
  } catch (error) {
    console.error('Error generating error tag:', error);
    return 'Reasoning Error';
  }
}

/**
 * Generate actionable suggestion based on error type
 * Uses qwen-turbo for quick response
 */
export async function generateActionSuggestion(params: {
  questionType: string;
  errorTag: string;
  whyWrongAppealed: string;
}): Promise<string> {
  const { questionType, errorTag, whyWrongAppealed } = params;

  const systemPrompt = `You are an authoritative LSAT study coach. Given an error type and student reflection, provide a specific, actionable study prescription. Keep it under 10 words. Start with an imperative action verb. Be direct and definitive. Examples: "Drill conditional logic with negation exercises", "Practice identifying author tone in comparative passages", "Master necessary vs sufficient condition distinctions".`;

  const userPrompt = `
Question Type: ${questionType}
Error Category: ${errorTag}
Student's reasoning: "${whyWrongAppealed}"

Prescribe a specific action (max 10 words). Use imperative voice. Start with an action verb. Be definitive.`;

  try {
    const response = await callDashScope('qwen-turbo', systemPrompt, userPrompt, 30);
    return response.trim().replace(/^["']|["']$/g, ''); // Remove quotes if present
  } catch (error) {
    console.error('Error generating action suggestion:', error);
    // Fallback based on error tag
    const fallbacks: Record<string, string> = {
      'Conditional Reversal': 'Drill conditional logic with negation exercises',
      'Shell Game': 'Practice identifying term substitution in arguments',
      'Causal Confusion': 'Review causal vs correlational reasoning patterns',
      'Negation Error': 'Practice necessary/sufficient negation rules',
      'Scope Shift': 'Focus on conclusion scope vs premise scope',
      'Inference Chain Break': 'Map multi-step inference chains explicitly',
      'Necessary vs. Sufficient Confusion': 'Review conditional logic fundamentals',
      'Passage Density Overload': 'Practice active reading with annotations',
      'Inference Overreach': 'Check inferences against explicit text support',
      'Author Tone Misread': 'Identify tone markers and qualifying language',
      'Comparative Analysis Error': 'Compare passage positions systematically',
      'Detail Confusion': 'Create passage structure outlines before questions',
    };
    return fallbacks[errorTag] || `Review ${questionType} ${errorTag} patterns`;
  }
}

/**
 * Generate aggregate insights/patterns for the Insights page
 * Uses qwen-max for deep pattern analysis
 */
export async function generatePatternInsight(params: {
  patternName: string;
  occurrences: number;
  sampleReflections: string[];
}): Promise<{
  description: string;
  severity: string;
  explanation?: string; // WHAT THIS IS
  whyThisHappens?: {
    logicBreakdown?: string; // Logic breakdown
    mindHabit?: string;      // Mind habit (psychological tendency)
  };
  lsatExploitation?: string; // HOW LSAT EXPLOITS THIS
  prescription?: string;    // PRESCRIPTION
}> {
  const { patternName, occurrences, sampleReflections } = params;

  const systemPrompt = `You are an elite LSAT diagnostician and cognitive psychologist. Return structured JSON ONLY. Use second-person voice ("you") when giving prescriptions or describing tendencies. Keep every section concise (1–3 sentences). Vary opening phrasing across cards.`;

  const userPrompt = `
Error Pattern: ${patternName}
Occurrences: ${occurrences}

Sample student reflections showing this pattern:
${sampleReflections.slice(0, 3).map((r, i) => `${i + 1}. "${r}"`).join('\n')}

Return JSON with these fields exactly:
{
  "description": "Short one-line summary under the title (1 sentence)",
  "explanation": "WHAT THIS IS — 1–3 sentences describing the pattern",
  "whyThisHappens": {
    "logicBreakdown": "Logic breakdown: what structural reasoning error occurs (1–3 sentences)",
    "mindHabit": "Mind habit: the cognitive tendency under time/complexity that causes this (1–3 sentences, use 'you' where appropriate)"
  },
  "lsatExploitation": "HOW LSAT EXPLOITS THIS (1–3 sentences)",
  "prescription": "PRESCRIPTION — a short, practical action (1–3 sentences)",
  "severity": "high|medium|stabilizing"
}

Constraints: each field must be concise (max 3 sentences). Use second-person phrasing ("you") in the "mindHabit" and "prescription" sections. Avoid repetitive openers across different cards.`;

  try {
    const response = await callDashScope('qwen-max', systemPrompt, userPrompt, 400);
    let parsed: any;
    try {
      parsed = JSON.parse(response);
    } catch (parseError) {
      // PostHog: Track schema validation failure
      const context = getLogContext();
      captureEvent('ai_schema_invalid', context?.userId || 'anonymous', {
        endpoint: 'generatePatternInsight',
        model: 'qwen-max',
        raw_output_preview: response.substring(0, 200),
        timestamp: new Date().toISOString(),
      });
      throw parseError;
    }
    // Normalize severity from model when provided (but backend should be source-of-truth)
    const normalizedSeverity = (parsed.severity || '').toString().toLowerCase();
    const finalSeverity = (normalizedSeverity === 'high' || normalizedSeverity === 'medium' || normalizedSeverity === 'stabilizing')
      ? normalizedSeverity
      : 'medium';

    return {
      description: parsed.description || 'Pattern identified in your reasoning.',
      severity: finalSeverity,
      explanation: parsed.explanation,
      whyThisHappens: parsed.whyThisHappens,
      lsatExploitation: parsed.lsatExploitation,
      prescription: parsed.prescription,
    };
  } catch (error) {
    console.error('Error generating pattern insight:', error);
    // PostHog: Track fallback used
    const context = getLogContext();
    captureEvent('ai_fallback_used', context?.userId || 'anonymous', {
      endpoint: 'generatePatternInsight',
      reason: error instanceof SyntaxError ? 'json_parse_failed' : 'api_error',
      timestamp: new Date().toISOString(),
    });

    // Fallback MUST follow deterministic mapping: 1→stabilizing, 2-3→medium, 4+→high
    const fallbackSeverity = occurrences >= 4 ? 'high' : (occurrences >= 2 ? 'medium' : 'stabilizing');

    return {
      description: `This pattern has appeared ${occurrences} times in your recent sessions, indicating a systemic reasoning tendency that may benefit from targeted review.`,
      severity: fallbackSeverity,
    };
  }
}

// Short, single-line Review Tracker insight (follow the user's exact rules)
export async function generateReviewTrackerInsight(params: {
  questionType: string;
  questionDifficultyBars: number;
  selectedAnswer: string;
  correctAnswer: string;
  bestTrapAnswers?: string[] | null;
  reflection1Text: string;
  reflection2Text?: string | null;
  whyWrongAppeal?: string | null;
  whyRightAppeal?: string | null;
}): Promise<string> {
  const {
    questionType,
    questionDifficultyBars,
    selectedAnswer,
    correctAnswer,
    bestTrapAnswers,
    reflection1Text,
    reflection2Text,
    whyWrongAppeal,
    whyRightAppeal,
  } = params;

  const systemPrompt = `You are an elite LSAT diagnostician speaking directly to the student. Every insight must be COMPLETELY UNIQUE and use second-person language.

OUTPUT RULES
- Output only the insight text. No JSON, no labels.
- 1 to 2 sentences only.
- Max 45 words.
- Include at least ONE concrete anchor from the input (choose at least one): a quantifier (all, most, some), a conditional indicator (only if, unless), causation language (cause, lead to), a comparison (more, less), scope (some vs all), premise vs conclusion role, sufficient vs necessary.

ABSOLUTE PROHIBITIONS
- NEVER use these openings:
  ❌ "The student [any verb]..."
  ❌ "Misreading..." (overused)
  ❌ "The argument [any verb]..."
  ❌ "The reasoning [any verb]..."
  ❌ "There was confusion..."
  ❌ "Treats..." (overused)

- Avoid generic filler endings like:
  ❌ "which led to the wrong answer"
  ❌ "as a result you chose X"
  ❌ "this is why you got it wrong"
  ❌ "therefore the answer is..."

REQUIRED
- Use VARIED second-person openings like:
  ✓ "You conflated X with Y, which..."
  ✓ "Your reasoning overlooked the distinction between..."
  ✓ "You failed to recognize that..."
  ✓ "You treated X as if it were Y when..."
  ✓ "You equated correlation with causation by..."
  ✓ "You ignored the gap between..."
  ✓ "You confused necessary with sufficient conditions..."
  ✓ "You overextended from limited evidence..."
  ✓ "Your error was assuming that..."
  ✓ "You reversed the conditional by..."
  ✓ "You missed that..."
  ✓ "Your selection ignored..."

QUALITY BAR
- Be diagnostic and specific. Do not moralize. Do not tutor step-by-step.
- If the reflections are thin, still produce a concise, grounded diagnosis using the concrete anchors available.`;

  const userPrompt = `
Generate ONE Review Tracker AI insight using the rules above.

Context:
- questionType: ${questionType}
- difficultyBars (1-5): ${questionDifficultyBars}
- selectedAnswer: ${selectedAnswer}
- correctAnswer: ${correctAnswer}
- bestTrapAnswers (if known): ${bestTrapAnswers ? bestTrapAnswers.join(', ') : ''}

Student reflections:
1) ${reflection1Text}
2) ${reflection2Text ?? ''}

Optional notes (if available):
- whyWrongAppeal (student): ${whyWrongAppeal ?? ''}
- whyRightAppeal (student): ${whyRightAppeal ?? ''}

Return only the insight text.`;

  try {
    const response = await callDashScope('qwen-turbo', systemPrompt, userPrompt, 120);
    return response.trim();
  } catch (error) {
    console.error('Error generating review-tracker insight:', error);
    return 'Unable to generate insight at this time.';
  }
}

// Structured Insights Card (JSON) — returns a validated object matching the requested schema
export interface InsightCard {
  title: string;
  summary: string;
  whatThisIs: string;
  whyThisHappens: {
    logicBreakdown: string;
    mindHabit: string;
  };
  lsatExploitation: string;
  prescription: string;
  evidenceMeta: {
    avgConfidence: number | null;
    difficultyConcentration: Record<string, number> | null;
    dominantTrapRate: number | null;
  };
  severity: 'high' | 'medium' | 'stabilizing';
  severitySource: 'backend' | 'model_inferred' | 'model_default';
}

export async function generateInsightCard(params: {
  patternName: string;
  occurrences: number;
  sampleReflections: string[];
  avgConfidence?: number | null;
  difficultyConcentration?: Record<string, number> | null;
  dominantTrapRate?: number | null;
  severityHint?: 'high' | 'medium' | 'stabilizing' | null;
}): Promise<InsightCard> {
  const { patternName, occurrences, sampleReflections, avgConfidence = null, difficultyConcentration = null, dominantTrapRate = null, severityHint = null } = params;

  const systemPrompt = `You are an elite LSAT diagnostician and cognitive psychologist speaking directly to the student in second-person ("you").
For each error pattern, provide a concise, multi-layered analysis with mechanism clarity.

HARD RULES
- Never use "the student" anywhere.
- Avoid repetitive openings like "This pattern occurs when..." across cards.
- Keep language diagnostic and grounded in LSAT reasoning (premise, conclusion, conditional, quantifier, scope, causation, comparison).
- WHY_THIS_HAPPENS must include exactly two bullets: (1) Logic breakdown (2) Mind habit.
- Do not guess metrics. If a metric is not provided by the backend, set it to null.
- Return valid JSON only. No markdown, no commentary.`;

  const userPrompt = `
Error Pattern: ${patternName}
Occurrences: ${occurrences}

Sample student reflections showing this pattern:
${sampleReflections.slice(0, 3).map((r, i) => `${i + 1}. "${r}"`).join('\n')}

Optional computed metadata (if your backend has these, pass them in; otherwise pass null):
- avgConfidence: ${avgConfidence ?? null}
- difficultyConcentration: ${difficultyConcentration ?? null}
- dominantTrapRate: ${dominantTrapRate ?? null}

Optional severity hint (recommended if you compute severity deterministically):
- severityHint: ${severityHint ?? null}

Return JSON with all required fields and constraints:
{
  "title": "${patternName}",
  "summary": "1 sentence, 18-24 words, second-person. Must not start with 'This pattern occurs when'.",
  "whatThisIs": "1-2 sentences, second-person. Define the pattern in LSAT terms.",
  "whyThisHappens": {
    "logicBreakdown": "1 bullet, max 22 words. The structural reasoning mistake.",
    "mindHabit": "1 bullet, max 22 words. The cognitive tendency under time/complexity."
  },
  "lsatExploitation": "1-2 sentences, max 40 words. How LSAT wrong answers exploit this tendency.",
  "prescription": "1 sentence, max 22 words. A conceptual rule the student can apply.",
  "evidenceMeta": {
    "avgConfidence": ${avgConfidence ?? null},
    "difficultyConcentration": ${difficultyConcentration ?? null},
    "dominantTrapRate": ${dominantTrapRate ?? null}
  },
  "severity": "high|medium|stabilizing",
  "severitySource": "backend|model_inferred|model_default"
}

Severity rule:
- If severityHint is provided, set "severity" = severityHint and "severitySource" = "backend".
- If severityHint is null, infer severity cautiously from occurrences and reflections, or default to "medium" with "severitySource" = "model_default".

Constraints:
- Use second-person voice throughout.
- Keep every field within the word limits.
- Output JSON only.`;

  try {
    const response = await callDashScope('qwen-max', systemPrompt, userPrompt, 600);
    let parsed: any;
    try {
      parsed = JSON.parse(response);
    } catch (parseError) {
      // PostHog: Track schema validation failure
      const context = getLogContext();
      captureEvent('ai_schema_invalid', context?.userId || 'anonymous', {
        endpoint: 'generateInsightCard',
        model: 'qwen-max',
        raw_output_preview: response.substring(0, 200),
        timestamp: new Date().toISOString(),
      });
      throw parseError;
    }

    const severity = severityHint ?? (parsed.severity ?? (occurrences > 5 ? 'high' : 'medium'));
    const severitySource: InsightCard['severitySource'] = severityHint ? 'backend' : (parsed.severity ? 'model_inferred' : 'model_default');

    return {
      title: parsed.title || patternName,
      summary: parsed.summary || parsed.description || '',
      whatThisIs: parsed.whatThisIs || parsed.whatThisIs || parsed.explanation || '',
      whyThisHappens: parsed.whyThisHappens || { logicBreakdown: (parsed.whyThisHappens && parsed.whyThisHappens.logicBreakdown) || '', mindHabit: (parsed.whyThisHappens && parsed.whyThisHappens.mindHabit) || '' },
      lsatExploitation: parsed.lsatExploitation || parsed.lsatExploitation || '',
      prescription: parsed.prescription || parsed.prescription || '',
      evidenceMeta: {
        avgConfidence: (parsed.evidenceMeta && (typeof parsed.evidenceMeta.avgConfidence === 'number' ? parsed.evidenceMeta.avgConfidence : null)) ?? avgConfidence ?? null,
        difficultyConcentration: (parsed.evidenceMeta && parsed.evidenceMeta.difficultyConcentration) ?? difficultyConcentration ?? null,
        dominantTrapRate: (parsed.evidenceMeta && (typeof parsed.evidenceMeta.dominantTrapRate === 'number' ? parsed.evidenceMeta.dominantTrapRate : null)) ?? dominantTrapRate ?? null,
      },
      severity: severity,
      severitySource,
    } as InsightCard;
  } catch (error) {
    console.error('Error generating insight card:', error);
    // PostHog: Track fallback used
    const context = getLogContext();
    captureEvent('ai_fallback_used', context?.userId || 'anonymous', {
      endpoint: 'generateInsightCard',
      reason: error instanceof SyntaxError ? 'json_parse_failed' : 'api_error',
      timestamp: new Date().toISOString(),
    });
    return {
      title: patternName,
      summary: `A recurring reasoning pattern seen ${occurrences} times; review targeted practice for this tendency.`,
      whatThisIs: 'A repeated structural reasoning error related to LSAT argument/passage reasoning.',
      whyThisHappens: {
        logicBreakdown: 'Structural misapplication of scope/conditional logic.',
        mindHabit: 'You over-rely on heuristics under time pressure.',
      },
      lsatExploitation: 'LSAT answer choices exploit scope shifts and conditional reversals to lure quick heuristics-based selection.',
      prescription: 'Slow down to map premises vs conclusion and test conditional directionality.',
      evidenceMeta: {
        avgConfidence: avgConfidence ?? null,
        difficultyConcentration: difficultyConcentration ?? null,
        dominantTrapRate: dominantTrapRate ?? null,
      },
      severity: occurrences > 5 ? 'high' : 'medium',
      severitySource: 'model_default',
    };
  }
}

/**
 * Call DashScope API with specified model and log to AiLog table
 */
async function callDashScope(
  model: 'qwen-max' | 'qwen-turbo',
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number = 200
): Promise<string> {
  if (!DASHSCOPE_API_KEY) {
    throw new Error('DASHSCOPE_API_KEY is not configured');
  }

  const startTime = Date.now();
  let outputText = '';
  let status = 'success';

  const requestData: DashScopeRequest = {
    model,
    input: {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    },
    parameters: {
      result_format: 'message',
      max_tokens: maxTokens,
      temperature: 0.9,
    },
  };

  // Normalize endpoint names (map internal contexts to explicit API-like path strings)
  function normalizeEndpointName(ep: string | undefined | null) {
    if (!ep) return 'unspecified';
    const name = ep.toString().toLowerCase();
    switch (name) {
      case 'analysesession':
      case 'sessioncomplete':
      case 'manualreviewitem':
      case 'backfillanalysis':
        return '/analyze-reasoning';
      case 'pattern-mine':
      case 'patternmine':
        return '/pattern-mine';
      case 'revisionfeedback':
        return '/revision-feedback';
      default:
        return `/${name}`.replace(/[^a-z0-9_\/-]/g, '');
    }
  }

  // Simple call wrapper with a single retry for transient errors
  let attempts = 0;
  const maxAttempts = 2;
  let lastError: any = null;

  while (attempts < maxAttempts) {
    attempts += 1;
    const context = getLogContext();
    const logUserId = context?.userId || 'anonymous';
    const normalizedEndpoint = normalizeEndpointName(context?.endpoint);

    // PostHog: Track AI request sent (include retry_count + schema_valid placeholder)
    captureEvent('ai_request_sent', logUserId, {
      model,
      endpoint: normalizedEndpoint,
      retry_count: attempts - 1,
      schema_valid: true,
      batchId: context?.batchId || undefined,
      attemptId: context?.attemptId || undefined,
      timestamp: new Date().toISOString(),
    });

    try {
      const response = await axios.post<DashScopeResponse>(
        DASHSCOPE_ENDPOINT,
        requestData,
        {
          headers: {
            'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
            'Content-Type': 'application/json',
          },
          timeout: 30000, // 30 second timeout
        }
      );

      // Extract response text
      const choices = response.data.output.choices;
      if (choices && choices.length > 0) {
        outputText = choices[0].message.content;
      } else {
        outputText = response.data.output.text || '';
      }

      // PostHog: Track AI request succeeded (include schema_valid & retry_count)
      const latencyMs = Date.now() - startTime;
      captureEvent('ai_request_succeeded', logUserId, {
        model,
        endpoint: normalizedEndpoint,
        latencyMs,
        schema_valid: true,
        retry_count: attempts - 1,
        batchId: context?.batchId || undefined,
        attemptId: context?.attemptId || undefined,
        timestamp: new Date().toISOString(),
      });

      // Persist call log (with retry count)
      prisma.aiCallLog.create({
        data: {
          userId: logUserId,
          endpoint: normalizedEndpoint,
          model,
          inputPayload: { systemPrompt, userPrompt },
          outputPayload: { text: outputText },
          latencyMs,
          status: 'success',
          schemaValid: true,
          retryCount: attempts - 1,
          httpStatus: 200,
          batchId: context?.batchId || null,
          attemptId: context?.attemptId || null,
        },
      }).catch((logError: Error) => {
        console.error('Failed to log AI call:', logError);
      });

      return outputText;
    } catch (error: any) {
      lastError = error;
      const isTransient = error?.code === 'ECONNABORTED' || error?.response?.status >= 500;
      const latencyMs = Date.now() - startTime;
      const context = getLogContext();
      const logUserId = context?.userId || 'anonymous';
      const normalizedEndpoint = normalizeEndpointName(context?.endpoint);

      // PostHog: Track AI request failed (include schema_valid=false + retry_count)
      captureEvent('ai_request_failed', logUserId, {
        model,
        endpoint: normalizedEndpoint,
        error: error?.message || String(error),
        latencyMs,
        schema_valid: false,
        retry_count: attempts - 1,
        batchId: context?.batchId || undefined,
        attemptId: context?.attemptId || undefined,
        timestamp: new Date().toISOString(),
      });

      // Persist failed call log
      prisma.aiCallLog.create({
        data: {
          userId: logUserId,
          endpoint: normalizedEndpoint,
          model,
          inputPayload: { systemPrompt, userPrompt },
          outputPayload: { text: outputText || '' },
          latencyMs,
          status: 'failed',
          schemaValid: false,
          retryCount: attempts - 1,
          httpStatus: error?.response?.status || 500,
          errorType: error?.code === 'ECONNABORTED' ? 'timeout' : 'provider_error',
          batchId: context?.batchId || null,
          attemptId: context?.attemptId || null,
        },
      }).catch((logError: Error) => {
        console.error('Failed to log AI call (failed):', logError);
      });

      // Emit ai_retry if we're going to retry
      if (isTransient && attempts < maxAttempts) {
        captureEvent('ai_retry', logUserId, {
          endpoint: normalizedEndpoint,
          attempt: attempts,
          reason: error?.message || 'transient',
          batchId: context?.batchId || undefined,
          attemptId: context?.attemptId || undefined,
          timestamp: new Date().toISOString(),
        });
        // small backoff
        await new Promise(r => setTimeout(r, 100 * attempts));
        continue; // retry
      }

      // No more retries - rethrow
      throw error;
    }
  }

  // If we escaped the loop, throw last error
  throw lastError;
}
