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
  tagId: string;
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
    keywords: ['180', 'opposite', 'reverses', 'reversed', 'backwards', 'contrary', 'opposite direction', 'inverts', 'backward'],
    antiKeywords: ['reverse causation'],
    defaultWeight: 5,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_FIDELITY_DISTORTION',
    displayName: 'Distortion',
    keywords: ['distortion', 'distorts', 'misstates', 'misstatement', 'twists', 'inaccurate', 'misrepresent', 'equivocation', 'equivocates', 'term shift', 'not the same thing'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_SCOPE_OUT_OF_SCOPE',
    displayName: 'Out of Scope',
    keywords: ['out of scope', 'outside the scope', 'beyond the scope', 'irrelevant', 'not mentioned', 'never discussed', 'has no bearing', 'brings in a new', 'not at issue', 'unsupported'],
    antiKeywords: ['too strong', 'addresses the same'],
    defaultWeight: 4,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_FIDELITY_TOO_STRONG',
    displayName: 'Too Strong',
    keywords: ['too strong', 'unwarranted', 'goes too far', 'overstates', 'extreme', 'absolute', 'all must', 'every single', 'always true'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_FIDELITY_TOO_WEAK',
    displayName: 'Too Weak',
    keywords: ['too weak', 'vague', 'wishy-washy', 'not strong enough', 'hedging', 'overly cautious', 'too general', 'ambiguous'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_FIDELITY',
  },
  {
    coreId: 'LR_CORE_LOGIC_NECESSITY_SUFFICIENCY',
    displayName: 'Necessity / Sufficiency',
    keywords: ['necessary', 'sufficient', 'necessity', 'sufficiency', 'confuses necessary', 'confuses sufficient', 'required but not enough', 'enough but not required'],
    antiKeywords: [],
    defaultWeight: 5,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_QUANTIFIERS_SCOPE',
    displayName: 'Quantifier / Scope Shift',
    keywords: ['quantifier', 'most to all', 'some to all', 'all to some', 'scope shift', 'misreads quantifier', 'shifts quantifier'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_FALSE_CHOICE',
    displayName: 'False Choice',
    keywords: ['false dichotomy', 'false choice', 'either-or', 'limited options', 'binary', 'false dilemma'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_LOGIC_CONDITIONAL_CHAIN',
    displayName: 'Conditional Chain Error',
    keywords: ['contrapositive', 'conditional', 'formal logic', 'converse error', 'bad contrapositive', 'logic chain', 'if-then'],
    antiKeywords: [],
    defaultWeight: 5,
    familyId: 'LR_FAM_LOGIC',
  },
  {
    coreId: 'LR_CORE_CAUSAL_CORRELATION',
    displayName: 'Correlation ≠ Causation',
    keywords: ['correlation', 'causation', 'causal', 'cause and effect', 'temporal', 'post hoc', 'correlation not causation', 'just because'],
    antiKeywords: ['reverse causation', 'alternative cause'],
    defaultWeight: 5,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_ALTERNATIVE',
    displayName: 'Alternative Explanation',
    keywords: ['alternative explanation', 'alternative cause', 'third factor', 'other explanation', 'overlooked possibility', 'unexamined alternative'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_REVERSE',
    displayName: 'Reverse Causation',
    keywords: ['reverse causation', 'cause and effect reversed', 'reverses cause', 'direction of causation'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_CAUSAL_MECHANISM',
    displayName: 'Causal Mechanism',
    keywords: ['mechanism', 'how it works', 'process by which', 'causal pathway'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_CAUSAL',
  },
  {
    coreId: 'LR_CORE_SCOPE_WRONG_FOCUS',
    displayName: 'Wrong Focus',
    keywords: ['wrong focus', 'wrong part', 'side issue', 'minor detail', 'wrong relationship', 'overemphasized'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_SCOPE_TOO_NARROW',
    displayName: 'Too Narrow',
    keywords: ['too narrow', 'partial', 'only part', 'fragment', 'only a slice', 'incomplete'],
    antiKeywords: [],
    defaultWeight: 2,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_SCOPE_TOO_BROAD',
    displayName: 'Too Broad',
    keywords: ['too broad', 'overgeneralizes', 'universal claim', 'domain expansion'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_SCOPE',
  },
  {
    coreId: 'LR_CORE_ROLE_PREMISE_CONCLUSION',
    displayName: 'Premise / Conclusion Confusion',
    keywords: ['premise', 'conclusion', 'circular', 'begs the question', 'bare assertion', 'assumes what it tries to prove'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_SUPPORT_MISMATCH',
    displayName: 'Support Mismatch',
    keywords: ['support mismatch', 'evidence mismatch', "doesn't support", 'fails to support', 'irrelevant evidence'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_GENERALIZATION_SAMPLE',
    displayName: 'Generalization / Sample',
    keywords: ['sample', 'unrepresentative', 'generalization', 'atypical', 'biased sample'],
    antiKeywords: [],
    defaultWeight: 4,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_ROLE_COMPARISON_BASELINE',
    displayName: 'Comparison / Baseline',
    keywords: ['comparison', 'analogy', 'baseline', 'apples and oranges', 'inapplicable analogy', 'fails to parallel'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_ROLE',
  },
  {
    coreId: 'LR_CORE_TASK_IMPACT_MISFIT',
    displayName: 'Impact Misfit',
    keywords: ['no impact', 'even if true', "doesn't affect", 'no bearing', 'no logical impact', 'sidesteps'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_ASSUMPTION_MISFIT',
    displayName: 'Assumption Misfit',
    keywords: ['assumption', 'presupposes', 'takes for granted', 'underlying assumption'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_PRINCIPLE_ERROR',
    displayName: 'Principle Error',
    keywords: ['principle', 'normative', 'should', 'ought', 'policy leap', 'facts to should'],
    antiKeywords: [],
    defaultWeight: 3,
    familyId: 'LR_FAM_TASK',
  },
  {
    coreId: 'LR_CORE_TASK_METHOD_FLAW_ERROR',
    displayName: 'Method / Flaw Error',
    keywords: ['method', 'flaw', 'misidentifies', 'straw man', 'ad hominem', 'wrong flaw label'],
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
  const baseScore = 0.35;
  const signalMultiplier = 0.1;
  const signalCap = 5;
  const taskMatchBonus = hasTaskMatch ? 0.15 : 0;
  const maxConfidence = 0.95;
  
  const cappedMatches = Math.min(matchCount, signalCap);
  const confidence = baseScore + (cappedMatches * signalMultiplier) + taskMatchBonus;
  
  return Math.min(confidence, maxConfidence);
}

function translateToCore24(tagId: string): string {
  return LEGACY_TO_CORE24[tagId] || tagId;
}

function getCore24Family(coreId: string): string | null {
  const signal = CORE24_SIGNAL_MAP.find(s => s.coreId === coreId);
  return signal?.familyId || null;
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
      tagId: c.tagId,
      tagName: c.tagName,
      severity: c.severity,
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
      const core24Signal = CORE24_SIGNAL_MAP.find(s => s.coreId === core24Id);
      candidates.push({
        tagId: core24Id,
        tagName: core24Signal?.displayName || rule.tag_name,
        severity: core24Signal?.defaultWeight || rule.severity_default,
        confidence,
        matchedSignals: matched,
        family: getCore24Family(core24Id),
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
      tagId: candidate.tagId,
      tagName: candidate.tagName,
      severity: candidate.severity,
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
  
  let explanationToUse: string | null = null;
  
  if (choiceExplanations && choiceExplanations[normalizedChoice]) {
    explanationToUse = choiceExplanations[normalizedChoice] || null;
  }
  
  if (!explanationToUse && fullExplanation) {
    explanationToUse = fullExplanation;
  }
  
  if (!explanationToUse) {
    return [];
  }
  
  return extractTrapTags(explanationToUse, questionType);
}

export { LEGACY_TO_CORE24, CORE24_SIGNAL_MAP };
