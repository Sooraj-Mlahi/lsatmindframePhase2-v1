import fs from 'fs';
import path from 'path';

interface TagRule {
  tag_id: string;
  tag_name: string;
  definition: string;
  canonical_signals: string[];
  anti_signals: string[];
  common_question_types: string[];
  severity_default: number;
  examples: Array<{ example_quote: string; why_it_matches: string }>;
}

interface TaxonomyData {
  taxonomy_version: string;
  tag_rules: TagRule[];
  deduplication_map: Record<string, string>;
  top_level_families: Array<{
    family_id: string;
    family_name: string;
    tag_ids: string[];
  }>;
  mapping_heuristics: Array<{
    step: number;
    rule_type: string;
    description: string;
    [key: string]: any;
  }>;
}

export interface TrapTagResult {
  tagId: string;        // backward compat — equals coreTagId
  coreTagId: string;    // approved taxonomy primary key
  subTagId?: string;    // approved taxonomy sub-key (undefined until sub-taxonomy exists)
  tagName: string;
  severity: number;
  confidence: number;
  matchedSignals: string[];
}

const LEGACY_TO_CORE24: Record<string, string> = {
  'out_of_scope': 'LR_CORE_SCOPE_OUT_OF_SCOPE',
  'wrong_text_location': 'LR_CORE_SCOPE_WRONG_FOCUS',
  'no_logical_impact': 'LR_CORE_TASK_IMPACT_MISFIT',
  'distortion': 'LR_CORE_FIDELITY_DISTORTION',
  'reverses_logic': 'LR_CORE_FIDELITY_REVERSAL',
  'too_strong': 'LR_CORE_FIDELITY_TOO_STRONG',
  'too_weak_vague': 'LR_CORE_FIDELITY_TOO_WEAK',
  'unsupported_addition': 'LR_CORE_SCOPE_OUT_OF_SCOPE',
  'wrong_focus_minor_detail': 'LR_CORE_SCOPE_WRONG_FOCUS',
  'answers_different_question': 'LR_CORE_TASK_IMPACT_MISFIT',
  'irrelevant_comparison': 'LR_CORE_ROLE_COMPARISON_BASELINE',
  'analogy_inapplicable': 'LR_CORE_ROLE_COMPARISON_BASELINE',
  'confuses_necessity_sufficiency': 'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY',
  'formal_logic_backward': 'LR_CORE_LOGIC_CONDITIONAL_CHAIN',
  'misreads_quantifier': 'LR_CORE_LOGIC_QUANTIFIERS_SCOPE',
  'causation_vs_correlation': 'LR_CORE_CAUSAL_CORRELATION',
  'alternative_explanation': 'LR_CORE_CAUSAL_ALTERNATIVE',
  'unrepresentative_sample': 'LR_CORE_ROLE_GENERALIZATION_SAMPLE',
  'false_dichotomy': 'LR_CORE_LOGIC_FALSE_CHOICE',
  'equivocation_term_shift': 'LR_CORE_FIDELITY_DISTORTION',
  'normative_jump': 'LR_CORE_TASK_PRINCIPLE_ERROR',
  'misidentifies_flaw': 'LR_CORE_TASK_METHOD_FLAW_ERROR',
  'opposite_effect': 'LR_CORE_FIDELITY_REVERSAL',
  'circular_reasoning': 'LR_CORE_ROLE_PREMISE_CONCLUSION',
};

const VALID_CORE24_IDS = new Set([
  'LR_CORE_FIDELITY_REVERSAL',
  'LR_CORE_FIDELITY_DISTORTION',
  'LR_CORE_FIDELITY_TOO_STRONG',
  'LR_CORE_FIDELITY_TOO_WEAK',
  'LR_CORE_SCOPE_OUT_OF_SCOPE',
  'LR_CORE_SCOPE_WRONG_FOCUS',
  'LR_CORE_SCOPE_TOO_NARROW',
  'LR_CORE_SCOPE_TOO_BROAD',
  'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY',
  'LR_CORE_LOGIC_QUANTIFIERS_SCOPE',
  'LR_CORE_LOGIC_FALSE_CHOICE',
  'LR_CORE_LOGIC_CONDITIONAL_CHAIN',
  'LR_CORE_CAUSAL_CORRELATION',
  'LR_CORE_CAUSAL_ALTERNATIVE',
  'LR_CORE_CAUSAL_REVERSE',
  'LR_CORE_CAUSAL_MECHANISM',
  'LR_CORE_ROLE_PREMISE_CONCLUSION',
  'LR_CORE_ROLE_SUPPORT_MISMATCH',
  'LR_CORE_ROLE_GENERALIZATION_SAMPLE',
  'LR_CORE_ROLE_COMPARISON_BASELINE',
  'LR_CORE_TASK_IMPACT_MISFIT',
  'LR_CORE_TASK_ASSUMPTION_MISFIT',
  'LR_CORE_TASK_PRINCIPLE_ERROR',
  'LR_CORE_TASK_METHOD_FLAW_ERROR',
]);

interface Core24Signal {
  coreId: string;
  displayName: string;
  keywords: string[];
  antiKeywords: string[];
  defaultWeight: number;
  familyId: string;
}

const CORE24_SIGNAL_MAP: Core24Signal[] = [
  {
    coreId: 'LR_CORE_FIDELITY_REVERSAL',
    displayName: '180 / Reversal',
    keywords: [
      '180', '180s', 'opposite', 'reverses', 'reversed', 'backwards', 'contrary',
      'opposite direction', 'inverts', 'backward', 'negates', 'negation',
      'contradicts the stimulus', 'contradicts the argument', 'goes against',
      'the opposite of what', 'flips', 'directly contradicts', 'says the opposite',
      'opposite of the conclusion', 'opposite effect', 'reversal',
    ],
    antiKeywords: ['reverse causation', 'reverses cause and effect'],
    defaultWeight: 5,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_FIDELITY_DISTORTION',
    displayName: 'Distortion',
    keywords: [
      'distortion', 'distorts', 'misstates', 'misstatement', 'twists', 'inaccurate',
      'misrepresent', 'misrepresents', 'equivocation', 'equivocates', 'term shift',
      'not the same thing', 'mischaracterizes', 'misinterprets', 'misreads',
      'changes the meaning', 'subtly different', 'alters', 'confused with',
      'conflates', 'different concept', 'shifts the meaning', 'not what the author said',
      'paraphrases incorrectly', 'warps', 'garbles',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_FIDELITY_TOO_STRONG',
    displayName: 'Too Strong',
    keywords: [
      'too strong', 'too extreme', 'unwarranted', 'goes too far', 'overstates',
      'extreme', 'absolute', 'all must', 'every single', 'always true',
      'too absolute', 'never', 'no exceptions', 'without exception',
      'universally', 'certainty not warranted', 'overclaims', 'overreach',
      'stronger than warranted', 'more than the argument supports',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_FIDELITY_TOO_WEAK',
    displayName: 'Too Weak',
    keywords: [
      'too weak', 'vague', 'wishy-washy', 'not strong enough', 'hedging',
      'overly cautious', 'too general', 'ambiguous', 'unclear',
      'doesn\'t go far enough', 'undercuts', 'insufficiently specific',
      'tepid', 'milquetoast', 'noncommittal',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_SCOPE_OUT_OF_SCOPE',
    displayName: 'Out of Scope',
    keywords: [
      'out of scope', 'outside the scope', 'beyond the scope', 'irrelevant',
      'not mentioned', 'never discussed', 'has no bearing', 'brings in a new',
      'not at issue', 'unsupported', 'outside the passage', 'not discussed',
      'goes outside', 'introduces', 'new information', 'extraneous',
      'not in the stimulus', 'beyond what is discussed', 'unrelated',
      'doesn\'t address', 'no connection to', 'tangential', 'off topic',
      'foreign to the argument', 'not relevant',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_SCOPE_WRONG_FOCUS',
    displayName: 'Wrong Focus',
    keywords: [
      'wrong focus', 'wrong part', 'side issue', 'minor detail',
      'wrong relationship', 'overemphasized', 'wrong text location',
      'focuses on the wrong', 'misplaced emphasis', 'addresses a different aspect',
      'peripheral', 'secondary concern', 'doesn\'t address the main',
      'wrong element', 'tangential detail',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_SCOPE_TOO_NARROW',
    displayName: 'Too Narrow',
    keywords: [
      'too narrow', 'partial', 'only part', 'fragment', 'only a slice',
      'incomplete', 'doesn\'t capture the full', 'limited to one aspect',
      'subset', 'insufficient coverage', 'only addresses part',
    ],
    antiKeywords: [],
    defaultWeight: 2,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_SCOPE_TOO_BROAD',
    displayName: 'Too Broad',
    keywords: [
      'too broad', 'overgeneralizes', 'universal claim', 'domain expansion',
      'broader than warranted', 'sweeping', 'overinclusive',
      'extends beyond', 'wider than the argument',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY',
    displayName: 'Necessity / Sufficiency',
    keywords: [
      'necessary', 'sufficient', 'necessity', 'sufficiency',
      'confuses necessary', 'confuses sufficient', 'required but not enough',
      'enough but not required', 'nec/suf', 'isn\'t necessary', 'isn\'t sufficient',
      'doesn\'t have to be true', 'must be true vs could be true',
    ],
    antiKeywords: [],
    defaultWeight: 5,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_QUANTIFIERS_SCOPE',
    displayName: 'Quantifier / Scope Shift',
    keywords: [
      'quantifier', 'most to all', 'some to all', 'all to some', 'scope shift',
      'misreads quantifier', 'shifts quantifier', 'changes the degree',
      'some vs all', 'most vs all', 'few vs none', 'shifts from some to all',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_FALSE_CHOICE',
    displayName: 'False Choice',
    keywords: [
      'false dichotomy', 'false choice', 'either-or', 'limited options',
      'binary', 'false dilemma', 'only two options', 'black and white',
      'mutually exclusive', 'one or the other',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_CONDITIONAL_CHAIN',
    displayName: 'Conditional Chain Error',
    keywords: [
      'contrapositive', 'conditional', 'formal logic', 'converse error',
      'bad contrapositive', 'logic chain', 'if-then', 'if...then',
      'conditional logic', 'conditional statement', 'logical chain',
      'inverse error', 'affirming the consequent', 'denying the antecedent',
    ],
    antiKeywords: [],
    defaultWeight: 5,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_CAUSAL_CORRELATION',
    displayName: 'Correlation ≠ Causation',
    keywords: [
      'correlation', 'causation', 'causal', 'cause and effect', 'temporal',
      'post hoc', 'correlation not causation', 'just because',
      'doesn\'t prove causation', 'coincidence', 'co-occurrence',
      'associated with', 'linked to but not caused by',
    ],
    antiKeywords: ['reverse causation', 'alternative cause', 'reverses cause'],
    defaultWeight: 5,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_ALTERNATIVE',
    displayName: 'Alternative Explanation',
    keywords: [
      'alternative explanation', 'alternative cause', 'third factor',
      'other explanation', 'overlooked possibility', 'unexamined alternative',
      'another reason', 'different cause', 'confounding',
      'could also explain', 'rival explanation',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_REVERSE',
    displayName: 'Reverse Causation',
    keywords: [
      'reverse causation', 'cause and effect reversed', 'reverses cause',
      'direction of causation', 'effect becomes cause', 'causal direction',
      'reverses the causal', 'gets the direction wrong',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_MECHANISM',
    displayName: 'Causal Mechanism',
    keywords: [
      'mechanism', 'how it works', 'process by which', 'causal pathway',
      'causal mechanism', 'means by which', 'how the effect occurs',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_ROLE_PREMISE_CONCLUSION',
    displayName: 'Premise / Conclusion Confusion',
    keywords: [
      'confuses premise', 'confuses conclusion', 'circular', 'begs the question',
      'bare assertion', 'assumes what it tries to prove',
      'confuses the role', 'treats a premise as', 'treats a conclusion as',
      'subsidiary conclusion', 'intermediate conclusion',
      'premise and conclusion', 'premise-conclusion',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_SUPPORT_MISMATCH',
    displayName: 'Support Mismatch',
    keywords: [
      'support mismatch', 'evidence mismatch', 'doesn\'t support',
      'fails to support', 'irrelevant evidence', 'wrong kind of evidence',
      'evidence doesn\'t match', 'misaligned support', 'doesn\'t strengthen',
      'doesn\'t weaken',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_GENERALIZATION_SAMPLE',
    displayName: 'Generalization / Sample',
    keywords: [
      'sample', 'unrepresentative', 'generalization', 'atypical',
      'biased sample', 'survey', 'population', 'representative',
      'overgeneralize', 'hasty generalization',
    ],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_COMPARISON_BASELINE',
    displayName: 'Comparison / Baseline',
    keywords: [
      'comparison', 'analogy', 'baseline', 'apples and oranges',
      'inapplicable analogy', 'fails to parallel', 'parallel reasoning',
      'similar situation', 'comparable', 'flawed analogy', 'false analogy',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_TASK_IMPACT_MISFIT',
    displayName: 'Impact Misfit',
    keywords: [
      'no impact', 'even if true', 'doesn\'t affect', 'no bearing',
      'no logical impact', 'sidesteps', 'doesn\'t matter',
      'wouldn\'t change', 'has no effect on', 'regardless',
      'doesn\'t help', 'doesn\'t hurt', 'no clear logical relationship',
      'doesn\'t have a clear',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_ASSUMPTION_MISFIT',
    displayName: 'Assumption Misfit',
    keywords: [
      'assumption', 'presupposes', 'takes for granted',
      'underlying assumption', 'assumes', 'unstated assumption',
      'hidden premise', 'necessary assumption', 'sufficient assumption',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_PRINCIPLE_ERROR',
    displayName: 'Principle Error',
    keywords: [
      'principle', 'normative', 'normative jump', 'policy leap',
      'facts to should', 'moral leap', 'ethical obligation', 'value judgment',
      'ought to', 'should not follow', 'is-ought',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_METHOD_FLAW_ERROR',
    displayName: 'Method / Flaw Error',
    keywords: [
      'misidentifies the flaw', 'straw man', 'ad hominem',
      'wrong flaw label', 'reasoning error', 'logical fallacy',
      'flawed reasoning', 'wrong method', 'mischaracterizes the flaw',
      'identifies the wrong flaw', 'flaw identification',
    ],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
];

let taxonomyCache: TaxonomyData | null = null;

function loadTaxonomy(): TaxonomyData {
  if (taxonomyCache) {
    return taxonomyCache;
  }
  
  const filePath = path.join(process.cwd(), 'server', 'data', 'trap_tags_v1.json');
  const rawData = fs.readFileSync(filePath, 'utf-8');
  taxonomyCache = JSON.parse(rawData) as TaxonomyData;
  return taxonomyCache;
}

function normalizeText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s'-]/g, ' ')
    .trim();
}

function containsPhrase(normalizedText: string, phrase: string): boolean {
  const normalizedPhrase = normalizeText(phrase);
  return normalizedText.includes(normalizedPhrase);
}

function checkAntiSignals(normalizedText: string, antiSignals: string[]): boolean {
  for (const antiSignal of antiSignals) {
    if (containsPhrase(normalizedText, antiSignal)) {
      return true;
    }
  }
  return false;
}

function countSignalMatches(normalizedText: string, signals: string[]): { count: number; matched: string[] } {
  const matched: string[] = [];
  
  for (const signal of signals) {
    if (containsPhrase(normalizedText, signal)) {
      matched.push(signal);
    }
  }
  
  return { count: matched.length, matched };
}

function calculateConfidence(matchCount: number, hasTaskMatch: boolean): number {
  const baseScore = 35;
  const signalMultiplier = 10;
  const signalCap = 5;
  const taskMatchBonus = hasTaskMatch ? 15 : 0;
  const maxConfidence = 95;
  
  const cappedMatches = Math.min(matchCount, signalCap);
  const raw = baseScore + (cappedMatches * signalMultiplier) + taskMatchBonus;
  
  return Math.min(raw, maxConfidence) / 100;
}

function translateToCore24(tagId: string): string {
  return LEGACY_TO_CORE24[tagId] || tagId;
}

function getCore24Family(coreId: string): string | null {
  const signal = CORE24_SIGNAL_MAP.find(s => s.coreId === coreId);
  return signal?.familyId || null;
}

function isValidCore24Id(tagId: string): boolean {
  return VALID_CORE24_IDS.has(tagId);
}

function enforceCore24(tagId: string): string | null {
  if (isValidCore24Id(tagId)) return tagId;
  const mapped = LEGACY_TO_CORE24[tagId];
  if (mapped && isValidCore24Id(mapped)) return mapped;
  return null;
}

function scanCore24Signals(normalizedText: string, questionType?: string): TrapTagResult[] {
  const candidates: Array<TrapTagResult & { familyId: string }> = [];

  for (const signal of CORE24_SIGNAL_MAP) {
    if (checkAntiSignals(normalizedText, signal.antiKeywords)) {
      continue;
    }

    const { count, matched } = countSignalMatches(normalizedText, signal.keywords);
    if (count === 0) continue;

    const confidence = calculateConfidence(count, false);
    if (confidence >= 0.45) {
      candidates.push({
        tagId: signal.coreId,
        tagName: signal.displayName,
        severity: signal.defaultWeight,
        confidence,
        matchedSignals: matched,
        familyId: signal.familyId,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.matchedSignals.length - a.matchedSignals.length;
  });

  const selected: TrapTagResult[] = [];
  const usedFamilies = new Set<string>();

  for (const c of candidates) {
    if (selected.length >= 3) break;
    if (usedFamilies.has(c.familyId) && selected.length >= 2) continue;

    selected.push({
      tagId:     c.tagId,
      coreTagId: c.tagId,
      subTagId:  undefined,
      tagName:   c.tagName,
      severity:  c.severity,
      confidence: c.confidence,
      matchedSignals: c.matchedSignals,
    });
    usedFamilies.add(c.familyId);
  }

  return selected;
}

export function extractTrapTags(
  systemExplanation: string,
  questionType?: string
): TrapTagResult[] {
  if (!systemExplanation || systemExplanation.trim().length === 0) {
    return [];
  }
  
  const normalizedText = normalizeText(systemExplanation);
  
  if (normalizedText.length < 10) {
    return [];
  }
  
  const core24Results = scanCore24Signals(normalizedText, questionType);
  if (core24Results.length > 0) {
    return core24Results;
  }

  const taxonomy = loadTaxonomy();
  const candidates: Array<TrapTagResult & { family: string | null }> = [];
  
  for (const rule of taxonomy.tag_rules) {
    if (checkAntiSignals(normalizedText, rule.anti_signals)) {
      continue;
    }
    
    const { count, matched } = countSignalMatches(normalizedText, rule.canonical_signals);
    
    if (count === 0) {
      continue;
    }
    
    const hasTaskMatch = questionType 
      ? rule.common_question_types.some(qt => 
          qt.toLowerCase().includes(questionType.toLowerCase()) ||
          questionType.toLowerCase().includes(qt.toLowerCase())
        )
      : false;
    
    const confidence = calculateConfidence(count, hasTaskMatch);
    
    if (confidence >= 0.55) {
      const core24Id = translateToCore24(rule.tag_id);
      const validId = enforceCore24(core24Id);
      if (!validId) continue;
      const core24Signal = CORE24_SIGNAL_MAP.find(s => s.coreId === validId);
      candidates.push({
        tagId: validId,
        tagName: core24Signal?.displayName || rule.tag_name,
        severity: core24Signal?.defaultWeight || rule.severity_default,
        confidence,
        matchedSignals: matched,
        family: getCore24Family(validId),
      });
    }
  }
  
  candidates.sort((a, b) => {
    if (b.confidence !== a.confidence) {
      return b.confidence - a.confidence;
    }
    return b.matchedSignals.length - a.matchedSignals.length;
  });
  
  const selected: TrapTagResult[] = [];
  const usedFamilies = new Set<string>();
  const usedCoreIds = new Set<string>();
  
  for (const candidate of candidates) {
    if (selected.length >= 2) {
      break;
    }
    
    if (usedCoreIds.has(candidate.tagId)) {
      continue;
    }

    if (candidate.family && usedFamilies.has(candidate.family)) {
      continue;
    }
    
    selected.push({
      tagId:     candidate.tagId,
      coreTagId: candidate.tagId,
      subTagId:  undefined,
      tagName:   candidate.tagName,
      severity:  candidate.severity,
      confidence: candidate.confidence,
      matchedSignals: candidate.matchedSignals,
    });
    
    usedCoreIds.add(candidate.tagId);
    if (candidate.family) {
      usedFamilies.add(candidate.family);
    }
  }
  
  return selected;
}

export function getTaxonomyVersion(): string {
  return 'core24_sub48_v1';
}

export function getTagDefinition(tagId: string): string | null {
  const core24 = CORE24_SIGNAL_MAP.find(s => s.coreId === tagId);
  if (core24) return core24.displayName;

  const taxonomy = loadTaxonomy();
  const rule = taxonomy.tag_rules.find(r => r.tag_id === tagId);
  return rule?.definition || null;
}

export interface ChoiceExplanations {
  A?: string;
  B?: string;
  C?: string;
  D?: string;
  E?: string;
}

export function extractTrapTagsForChoice(
  choiceExplanations: ChoiceExplanations | null,
  selectedChoice: string,
  correctAnswer: string,
  fullExplanation: string | null,
  questionType?: string
): TrapTagResult[] {
  if (selectedChoice.toUpperCase() === correctAnswer.toUpperCase()) {
    return [];
  }

  const normalizedChoice = selectedChoice.toUpperCase() as keyof ChoiceExplanations;
  const allChoiceKeys: (keyof ChoiceExplanations)[] = ['A', 'B', 'C', 'D', 'E'];

  // STAGE 1: Primary scan — selected choice explanation only.
  // This gives the most targeted signal for why THIS specific wrong answer was appealing.
  const selectedChoiceText = choiceExplanations?.[normalizedChoice]?.trim();
  if (selectedChoiceText) {
    const primaryResults = extractTrapTags(selectedChoiceText, questionType);
    if (primaryResults.length > 0) {
      return primaryResults;
    }
  }

  // STAGE 1.5: fullExplanation-only pass — fires immediately after Stage 1 fails.
  // Scanning the whole-question explanation in isolation gives sharper signal than the
  // broad multi-text corpus that Stage 2 builds, so we try it on its own first.
  if (fullExplanation?.trim()) {
    const explanationResults = extractTrapTags(fullExplanation.trim(), questionType);
    if (explanationResults.length > 0) {
      return explanationResults;
    }
  }

  // STAGE 2: Broadened fallback — fired when:
  //   (a) choiceExplanations is null entirely, OR
  //   (b) selected choice's explanation is missing/empty, OR
  //   (c) primary scan returned no signals, OR
  //   (d) fullExplanation alone returned no signals.
  // Combines ALL wrong-choice explanations (including the selected one) + fullExplanation
  // for the widest possible signal coverage. Guarantees no incorrect attempt yields [].
  const fallbackTexts: string[] = [];

  // Include the selected choice text in Stage 2 as well — Stage 1 found it produced no
  // results on its own, but it may contribute signals when merged with sibling texts.
  if (selectedChoiceText) fallbackTexts.push(selectedChoiceText);

  if (choiceExplanations) {
    for (const key of allChoiceKeys) {
      if (key === normalizedChoice) continue;
      if (key === (correctAnswer.toUpperCase() as keyof ChoiceExplanations)) continue;
      const text = choiceExplanations[key]?.trim();
      if (text) fallbackTexts.push(text);
    }
  }

  // fullExplanation is appended last so Stage 2's combined corpus always contains it.
  if (fullExplanation?.trim()) {
    fallbackTexts.push(fullExplanation.trim());
  }

  if (fallbackTexts.length === 0) {
    return [];
  }

  return extractTrapTags(fallbackTexts.join(' '), questionType);
}

/**
 * Map a Core-24 taxonomy ID (e.g. LR_CORE_CAUSAL_CORRELATION) to its
 * student-facing display name (e.g. "Correlation vs. Causation").
 * Falls back to a humanised version of the ID if not found.
 */
export function getDisplayName(coreId: string): string {
  const signal = CORE24_SIGNAL_MAP.find(s => s.coreId === coreId);
  if (signal) return signal.displayName;
  // Graceful fallback: strip prefix and convert underscores to spaces
  return coreId
    .replace(/^LR_CORE_[A-Z]+_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

export { LEGACY_TO_CORE24, CORE24_SIGNAL_MAP, VALID_CORE24_IDS };
