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

function getTagFamily(tagId: string, taxonomy: TaxonomyData): string | null {
  for (const family of taxonomy.top_level_families) {
    if (family.tag_ids.includes(tagId)) {
      return family.family_id;
    }
  }
  return null;
}

export function extractTrapTags(
  systemExplanation: string,
  questionType?: string
): TrapTagResult[] {
  if (!systemExplanation || systemExplanation.trim().length === 0) {
    return [];
  }
  
  const taxonomy = loadTaxonomy();
  const normalizedText = normalizeText(systemExplanation);
  
  if (normalizedText.length < 10) {
    return [];
  }
  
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
      candidates.push({
        tagId: rule.tag_id,
        tagName: rule.tag_name,
        severity: rule.severity_default,
        confidence,
        matchedSignals: matched,
        family: getTagFamily(rule.tag_id, taxonomy),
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
  
  for (const candidate of candidates) {
    if (selected.length >= 2) {
      break;
    }
    
    if (candidate.family && usedFamilies.has(candidate.family)) {
      const allowedSameFamilyPairs = [
        ['misreads_quantifier', 'too_strong'],
        ['formal_logic_backward', 'confuses_necessity_sufficiency'],
      ];
      
      const isAllowed = allowedSameFamilyPairs.some(pair =>
        (pair.includes(candidate.tagId) && selected.some(s => pair.includes(s.tagId)))
      );
      
      if (!isAllowed) {
        continue;
      }
    }
    
    selected.push({
      tagId: candidate.tagId,
      tagName: candidate.tagName,
      severity: candidate.severity,
      confidence: candidate.confidence,
      matchedSignals: candidate.matchedSignals,
    });
    
    if (candidate.family) {
      usedFamilies.add(candidate.family);
    }
  }
  
  return selected;
}

export function getTaxonomyVersion(): string {
  const taxonomy = loadTaxonomy();
  return taxonomy.taxonomy_version;
}

export function getTagDefinition(tagId: string): string | null {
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
