import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { getErrorPatterns, type ErrorPattern, type TrapTag, type BatchContext } from "@/lib/api";
import { cn } from "@/lib/utils";
import { posthog } from "@/lib/posthog";

export default function InsightsPage() {
  const [patterns, setPatterns] = useState<ErrorPattern[]>([]);
  const [trapTags, setTrapTags] = useState<TrapTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasTrackedView, setHasTrackedView] = useState(false);
  const [batchContext, setBatchContext] = useState<BatchContext | null>(null);

  useEffect(() => {
    const fetchPatterns = async () => {
      try {
        setError(null);
        const data = await getErrorPatterns();
        setPatterns(data.patterns || []);
        setTrapTags(data.trapTags || []);
        setBatchContext(data.batchContext || null);
      } catch (err) {
        console.error("Failed to fetch patterns:", err);
        setError("Failed to load your patterns. Please try again.");
      } finally {
        setLoading(false);
      }
    };

    fetchPatterns();
  }, []);

  useEffect(() => {
    if (!loading && !error && patterns.length > 0 && !hasTrackedView) {
      posthog.capture('insights_viewed', {
        user_id: posthog.get_distinct_id() || undefined,
        pattern_count: patterns.length,
        trap_tag_count: trapTags.length,
        batchId: batchContext?.batchId || undefined,
        batch_number: batchContext?.batch_number || undefined,
        section_type: batchContext?.section_type || undefined,
        pilot_cohort: 'pilot_1',
        app_version: batchContext?.app_version || '1.0.0',
        env: import.meta.env.MODE === 'production' ? 'prod' : (import.meta.env.MODE === 'staging' ? 'staging' : 'dev'),
      });

      setHasTrackedView(true);
    }
  }, [loading, error, patterns, trapTags, hasTrackedView, batchContext]);

  const stripParenthetical = (name: string): string =>
    name.replace(/\s*\([^)]*\)\s*$/, '').trim();

  const groupPatterns = (raw: ErrorPattern[]): ErrorPattern[] => {
    const map = new Map<string, ErrorPattern>();
    for (const p of raw) {
      const base = stripParenthetical(p.errorTag);
      const existing = map.get(base);
      if (!existing) {
        map.set(base, { ...p, errorTag: base });
      } else {
        existing.occurrences += p.occurrences;
        existing.totalAttempts = (existing.totalAttempts ?? existing.occurrences) + (p.totalAttempts ?? p.occurrences);
        existing.nonDefaultConfidenceCount = (existing.nonDefaultConfidenceCount ?? 0) + (p.nonDefaultConfidenceCount ?? 0);
        const severityRank: Record<string, number> = { high: 3, medium: 2, stabilizing: 1 };
        if ((severityRank[p.severity ?? ''] ?? 0) > (severityRank[existing.severity ?? ''] ?? 0)) {
          existing.severity = p.severity;
        }
        const combinedTypes = new Set([...(existing.questionTypes || []), ...(p.questionTypes || [])]);
        existing.questionTypes = Array.from(combinedTypes);
        if (p.aiInsight && p.aiInsight !== existing.aiInsight) {
          existing.aiInsight = existing.aiInsight
            ? `${existing.aiInsight} ${p.aiInsight}`
            : p.aiInsight;
        }
        if (!existing.explanation && p.explanation) existing.explanation = p.explanation;
        if (!existing.prescription && p.prescription) existing.prescription = p.prescription;
        if (!existing.lsatExploitation && p.lsatExploitation) existing.lsatExploitation = p.lsatExploitation;
        if (!existing.whyThisHappens && p.whyThisHappens) existing.whyThisHappens = p.whyThisHappens;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.occurrences - a.occurrences);
  };

  const groupTrapTags = (raw: TrapTag[]): TrapTag[] => {
    const map = new Map<string, TrapTag>();
    for (const t of raw) {
      const base = stripParenthetical(t.tagName);
      const existing = map.get(base);
      if (!existing) {
        map.set(base, { ...t, tagName: base });
      } else {
        existing.occurrences += t.occurrences;
        existing.totalAttempts = (existing.totalAttempts ?? existing.occurrences) + (t.totalAttempts ?? t.occurrences);
        existing.nonDefaultConfidenceCount = (existing.nonDefaultConfidenceCount ?? 0) + (t.nonDefaultConfidenceCount ?? 0);
        const severityRank: Record<string, number> = { high: 3, medium: 2, stabilizing: 1 };
        if ((severityRank[t.severity ?? ''] ?? 0) > (severityRank[existing.severity ?? ''] ?? 0)) {
          existing.severity = t.severity;
        }
        const combinedTypes = new Set([...(existing.questionTypes || []), ...(t.questionTypes || [])]);
        existing.questionTypes = Array.from(combinedTypes);
        const combinedSignals = new Set([...(existing.matchedSignals || []), ...(t.matchedSignals || [])]);
        existing.matchedSignals = Array.from(combinedSignals);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.occurrences - a.occurrences);
  };

  const groupedPatterns = groupPatterns(patterns);
  const groupedTrapTags = groupTrapTags(trapTags);

  // Prefer server-provided severity (backend is source-of-truth). Fallback to count-based mapping.
  const resolveSeverity = (serverSeverity: string | undefined | null, occurrences?: number) => {
    const sev = (serverSeverity || '').toString().toLowerCase();

    if (sev === 'high') return { label: 'HIGH', color: 'accent-red', icon: 'warning' };
    if (sev === 'medium') return { label: 'MEDIUM', color: 'accent-orange', icon: 'priority_high' };
    if (sev === 'stabilizing') return { label: 'STABILIZING', color: 'accent-green', icon: 'trending_up' };

    // Fallback: deterministic count-based mapping (1→stabilizing, 2-3→medium, 4+→high)
    const occ = occurrences ?? 0;
    if (occ >= 4) return { label: 'HIGH', color: 'accent-red', icon: 'warning' };
    if (occ >= 2) return { label: 'MEDIUM', color: 'accent-orange', icon: 'priority_high' };
    return { label: 'STABILIZING', color: 'accent-green', icon: 'trending_up' };
  };

  return (
    <div className="flex-grow overflow-y-auto custom-scroll pb-12">
      <div className="mb-8">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-[10px] font-mono text-text-faint hover:text-accent-blue transition-colors uppercase tracking-widest"
          data-testid="link-back-dashboard"
        >
          <span className="material-symbols-outlined text-[14px]">arrow_back</span>
          Return to Dashboard
        </Link>
      </div>

      <div className="flex flex-col items-start justify-start mb-16 border-b border-border-subtle pb-12">
        <h1 className="text-4xl md:text-5xl font-light text-white tracking-tight mb-4 font-sans">
          Personalized Feedback Library
        </h1>
        <p className="text-text-secondary font-light text-sm max-w-2xl leading-relaxed">
          A catalog of your identified reasoning behaviors, ranked by frequency and severity. Review these{" "}
          <strong className="text-white">conceptual prescriptions</strong> to correct systemic errors before your next
          diagnostic session.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="text-center">
            <div className="w-8 h-8 border-2 border-accent-blue border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
            <p className="text-text-secondary text-sm">Analyzing patterns...</p>
          </div>
        </div>
      ) : error ? (
        <div className="text-center py-16">
          <span className="material-symbols-outlined text-5xl text-accent-red mb-4 block">error</span>
          <h3 className="text-lg text-text-main mb-2">Failed to Load Patterns</h3>
          <p className="text-text-secondary text-sm max-w-md mx-auto mb-6">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-accent-blue text-background rounded text-sm font-medium hover:bg-accent-blue/90"
          >
            Try Again
          </button>
        </div>
      ) : patterns.length === 0 && trapTags.length === 0 ? (
        <div className="text-center py-16">
          <span className="material-symbols-outlined text-5xl text-text-faint mb-4 block">psychology</span>
          <h3 className="text-lg text-text-main mb-2">No Patterns Detected Yet</h3>
          <p className="text-text-secondary text-sm max-w-md mx-auto">
            Complete practice sessions and submit reflections on incorrect answers to identify your reasoning patterns.
          </p>
          <Link
            to="/practice"
            className="inline-flex items-center gap-2 mt-6 px-6 py-3 bg-accent-blue hover:bg-accent-blue/90 text-background text-sm font-medium rounded transition-colors"
          >
            Start Practice Session
            <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-8">
          <h2 className="font-mono text-[11px] text-text-faint uppercase tracking-widest mb-6 border-b border-border-subtle pb-2">
            Active Patterns (Ranked by Frequency)
          </h2>

          {groupedPatterns.map((pattern, index) => {
            const severity = resolveSeverity(pattern.severity, pattern.occurrences);

            return (
              <div
                key={pattern.errorTag}
                className="bg-surface border border-border-subtle rounded-lg p-8"
                data-testid={`pattern-${index}`}
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <span className={cn(
                      "p-2 rounded text-[18px] material-symbols-outlined",
                      `bg-${severity.color}/10 text-${severity.color}`
                    )}>
                      {severity.icon}
                    </span>
                    <h3 className="text-lg font-light text-text-main">{pattern.errorTag}</h3>
                  </div>
                  <span className={cn(
                    "text-[10px] font-mono px-2 py-1 rounded",
                    `text-${severity.color} border border-${severity.color}/20 bg-${severity.color}/5`
                  )}>
                    {severity.label}
                  </span>
                </div>
                <div className="pl-12 space-y-4">
                  <div className="flex items-center gap-6 text-sm text-text-secondary">
                    <span className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[14px]">category</span>
                      {pattern.questionTypes?.join(", ") || "Unknown"}
                    </span>
                    {/* Show avg confidence only if: ≥5 attempts AND ≥40% of attempts have confidence ≠ 3 */}
                    {(() => {
                      const total = pattern.totalAttempts ?? pattern.occurrences;
                      const nonDefault = pattern.nonDefaultConfidenceCount ?? 0;
                      const showConfidence = total >= 5 && (nonDefault / total) >= 0.4;
                      return showConfidence ? (
                        <span className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[14px]">speed</span>
                          Avg confidence: {pattern.avgConfidence ?? 0}/5
                        </span>
                      ) : null;
                    })()}
                  </div>

                  {/* Pattern Description */}
                  <p className="text-sm text-text-main font-light leading-relaxed">
                    {pattern.aiInsight || `This pattern has appeared ${pattern.occurrences} times in your recent sessions.`}
                  </p>

                  {/* Expanded Content */}
                  {pattern.explanation && (
                    <div className="space-y-3 pt-2 border-t border-border-subtle">
                      <div>
                        <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-indigo mb-1">What This Is</h4>
                        <p className="text-sm text-text-secondary font-light leading-relaxed">{pattern.explanation}</p>
                      </div>

                      {(pattern.whyThisHappens?.logicBreakdown || pattern.whyThisHappens?.mindHabit) && (
                        <div>
                          <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-indigo mb-1">Why This Happens</h4>
                          {pattern.whyThisHappens?.logicBreakdown && (
                            <p className="text-sm text-text-secondary font-light leading-relaxed"><strong>Logic breakdown:</strong> {pattern.whyThisHappens.logicBreakdown}</p>
                          )}
                          {pattern.whyThisHappens?.mindHabit && (
                            <p className="text-sm text-text-secondary font-light leading-relaxed"><strong>Mind habit:</strong> {pattern.whyThisHappens.mindHabit}</p>
                          )}
                        </div>
                      )}

                      {pattern.lsatExploitation && (
                        <div>
                          <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-orange mb-1">How LSAT Exploits This</h4>
                          <p className="text-sm text-text-secondary font-light leading-relaxed">{pattern.lsatExploitation}</p>
                        </div>
                      )}

                      {pattern.prescription && (
                        <div className="bg-accent-indigo/5 border border-accent-indigo/20 rounded p-3">
                          <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-indigo mb-1">Prescription</h4>
                          <p className="text-sm text-white font-medium leading-relaxed">{pattern.prescription}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Confidence calibration note */}
                  {!pattern.explanation && (
                    <>
                      {(pattern.avgConfidence ?? 0) >= 4 && <p className="text-sm text-text-secondary font-light leading-relaxed">Your high confidence on these errors suggests overconfidence—slow down and verify your reasoning.</p>}
                      {(pattern.avgConfidence ?? 0) <= 2 && <p className="text-sm text-text-secondary font-light leading-relaxed">Your low confidence indicates awareness of uncertainty—trust your instincts more.</p>}
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {groupedTrapTags.length > 0 && (
            <>
              <h2 className="font-mono text-[11px] text-text-faint uppercase tracking-widest mb-6 border-b border-border-subtle pb-2 mt-12">
                Trap Patterns (Deterministic Analysis)
              </h2>

              <div className="grid gap-4">
                {groupedTrapTags.map((tag, index) => {
                  const severity = resolveSeverity(tag.severity, tag.occurrences);

                  return (
                    <div
                      key={tag.tagId}
                      className="bg-surface/50 border border-border-subtle rounded-lg p-6"
                      data-testid={`trap-tag-${index}`}
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <span className="p-1.5 rounded bg-accent-indigo/10 text-accent-indigo">
                            <span className="material-symbols-outlined text-[16px]">target</span>
                          </span>
                          <h3 className="text-base font-light text-text-main">{tag.tagName}</h3>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "text-[10px] font-mono px-2 py-0.5 rounded",
                            `text-${severity.color} border border-${severity.color}/20 bg-${severity.color}/5`
                          )}>
                            {tag.occurrences}x
                          </span>
                        </div>
                      </div>

                      <div className="pl-9 space-y-2">
                        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
                          <span className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[12px]">category</span>
                            {tag.questionTypes?.join(", ") || "Unknown"}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[12px]">speed</span>
                            Avg confidence: {tag.avgConfidence ?? 0}/5
                          </span>
                        </div>

                        {tag.matchedSignals && tag.matchedSignals.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {tag.matchedSignals.slice(0, 4).map((signal, i) => (
                              <span
                                key={i}
                                className="text-[10px] font-mono px-2 py-0.5 bg-background border border-border-subtle rounded text-text-faint"
                              >
                                {signal}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
