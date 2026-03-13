import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { getDashboardMetrics, getErrorPatterns, type DashboardMetrics, type DashboardReviewItem, type ErrorPattern, type TrapTag } from "@/lib/api";
import { useActiveSession } from "@/hooks/useActiveSession";
import { format } from "date-fns";

function CircularMetric({ label, color, percentage }: { label: string; color: string; percentage: number }) {
  // Calculate offset: 113 is the circumference (2 * PI * 18), offset = circumference * (1 - percentage/100)
  const circumference = 113;
  const offset = circumference * (1 - percentage / 100);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-10 h-10 flex items-center justify-center">
        <svg className="transform -rotate-90 w-10 h-10">
          <circle cx="20" cy="20" fill="transparent" r="18" stroke="#1e2532" strokeWidth="2"></circle>
          <circle
            className="opacity-80"
            cx="20"
            cy="20"
            fill="transparent"
            r="18"
            stroke={color}
            strokeDasharray="113"
            strokeDashoffset={offset}
            strokeWidth="2"
          ></circle>
        </svg>
      </div>
      <span className="font-mono text-[9px] text-text-faint uppercase tracking-widest">{label}</span>
    </div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [insights, setInsights] = useState<{ patterns: ErrorPattern[]; trapTags: TrapTag[] }>({ patterns: [], trapTags: [] });
  const [loading, setLoading] = useState(true);
  const { activeSession } = useActiveSession();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [metricsData, insightsData] = await Promise.all([
          getDashboardMetrics(),
          getErrorPatterns().catch(() => ({ patterns: [], trapTags: [] }))
        ]);
        setMetrics(metricsData);
        setInsights(insightsData);
      } catch (error) {
        console.error("Failed to fetch dashboard data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handlePracticeClick = () => {
    if (activeSession?.active && activeSession.sessionId) {
      const isRC = activeSession.sessionType === 'RC';
      const count = isRC ? activeSession.completedPassageCount : activeSession.completedQuestionCount;
      const countParam = count ? `&completedCount=${count}` : '';
      const route = isRC
        ? `/practice/rc-session?sessionId=${activeSession.sessionId}${countParam}`
        : `/practice/session?sessionId=${activeSession.sessionId}${countParam}`;
      navigate(route);
    } else {
      navigate('/practice');
    }
  };

  return (
    <div className="pb-24">
      <header className="mb-16">
        <div className="flex flex-col items-center justify-center text-center relative">

          <div className="mb-4 flex items-center gap-2 tooltip-trigger cursor-help relative z-20 group">
            <span className="flex h-1.5 w-1.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-blue opacity-50"></span>
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-accent-blue"></span>
            </span>
            <span className="font-mono text-[11px] text-accent-blue/80 uppercase tracking-widest">
              Reasoning Error Index (REI)
            </span>
            <span className="material-symbols-outlined text-[14px] text-text-faint">info</span>

            <div className="opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 absolute top-full left-1/2 -translate-x-1/2 mt-3 w-48 p-3 bg-surface border border-border-subtle rounded-md shadow-2xl text-left z-50">
              <div className="space-y-2">
                <div className="flex justify-between text-[10px]"><span className="text-accent-red">80-100</span> <span className="text-text-secondary">Trap-Prone</span></div>
                <div className="flex justify-between text-[10px]"><span className="text-accent-orange">60-79</span> <span className="text-text-secondary">Vulnerable</span></div>
                <div className="flex justify-between text-[10px]"><span className="text-text-main">40-59</span> <span className="text-text-secondary">Inconsistent</span></div>
                <div className="flex justify-between text-[10px]"><span className="text-accent-blue">20-39</span> <span className="text-text-secondary">Disciplined</span></div>
                <div className="flex justify-between text-[10px]"><span className="text-accent-green">0-19</span> <span className="text-text-secondary">Stable</span></div>
              </div>
            </div>
          </div>

          <h1 className="text-7xl md:text-[9rem] leading-none font-extralight text-white tracking-tighter mb-4 font-sans drop-shadow-2xl">
            {loading ? "—" : (metrics?.rei !== null && metrics?.rei !== undefined) ?
              <span className="bg-clip-text text-transparent bg-gradient-to-b from-white to-white/70">{metrics.rei}</span> :
              <span className="text-4xl md:text-6xl text-text-faint/60 font-light animate-pulse tracking-tight">REI pending</span>
            }
          </h1>
          <p className="text-[10px] text-text-faint uppercase font-bold tracking-[0.2em] font-mono mb-10">
            LOWER IS BETTER
          </p>

          {/* Hidden debug info for support */}
          <div className="hidden">UserID: {metrics?.reiPending ? 'Pending' : 'Active'} - ID_REF: {localStorage.getItem('userId')}</div>

          <div className="flex flex-wrap justify-center gap-x-8 gap-y-8 max-w-5xl mx-auto border-t border-white/5 pt-8 w-full">
            {loading ? (
              <>
                {["Comprehension", "Strategic Skills", "Decision Skills", "Reasoning Discipline", "Confidence Calibration"].map((label) => (
                  <div key={label} className="flex flex-col items-center gap-3" data-testid={`skeleton-metric-${label.toLowerCase().replace(/\s+/g, '-')}`}>
                    <div className="w-10 h-10 rounded-full bg-border-subtle animate-pulse" />
                    <span className="font-mono text-[9px] text-text-faint uppercase tracking-widest">{label}</span>
                  </div>
                ))}
              </>
            ) : (
              <>
                <CircularMetric label="Comprehension" color="#38BDF8" percentage={metrics?.skillMetrics?.comprehension ?? 50} />
                <CircularMetric label="Strategic Skills" color="#818CF8" percentage={metrics?.skillMetrics?.strategicSkills ?? 50} />
                <CircularMetric label="Decision Skills" color="#10B981" percentage={metrics?.skillMetrics?.decisionSkills ?? 50} />
                <CircularMetric label="Reasoning Discipline" color="#F59E0B" percentage={metrics?.skillMetrics?.reasoningDiscipline ?? 50} />
                <CircularMetric label="Confidence Calibration" color="#EF4444" percentage={metrics?.skillMetrics?.confidenceCalibration ?? 50} />
              </>
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
        <div className="bg-surface border border-border-subtle rounded-lg p-6 flex items-center justify-between" data-testid="card-global-accuracy">
          <div>
            <h3 className="font-mono text-[10px] text-text-faint uppercase tracking-widest mb-1">Global Accuracy</h3>
            <div className="text-2xl text-text-main font-light">
              {loading ? <div className="h-7 w-16 bg-border-subtle rounded animate-pulse" /> : `${metrics?.globalAccuracy ?? 0}%`}
            </div>
          </div>
          <div className="w-16 h-1 bg-border-subtle rounded-full overflow-hidden">
            {loading ? (
              <div className="h-full w-full bg-border-subtle animate-pulse" />
            ) : (
              <div className="h-full bg-accent-blue" style={{ width: `${metrics?.globalAccuracy ?? 0}%` }}></div>
            )}
          </div>
        </div>
        <div className="bg-surface border border-border-subtle rounded-lg p-6 flex flex-col justify-center gap-3" data-testid="card-section-accuracy">
          <div className="flex items-center gap-4">
            <span className="font-mono text-[10px] text-text-faint w-6">LR</span>
            <div className="flex-1 h-1 bg-border-subtle rounded-full overflow-hidden">
              {loading ? (
                <div className="h-full w-full bg-border-subtle animate-pulse" />
              ) : (
                <div className="h-full bg-accent-indigo" style={{ width: `${metrics?.lrAccuracy ?? 0}%` }}></div>
              )}
            </div>
            <span className="font-mono text-[10px] text-text-main">
              {loading ? <div className="h-3 w-8 bg-border-subtle rounded animate-pulse" /> : `${metrics?.lrAccuracy ?? 0}%`}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span className="font-mono text-[10px] text-text-faint w-6">RC</span>
            <div className="flex-1 h-1 bg-border-subtle rounded-full overflow-hidden">
              {loading ? (
                <div className="h-full w-full bg-border-subtle animate-pulse" />
              ) : (
                <div className="h-full bg-accent-blue" style={{ width: `${metrics?.rcAccuracy ?? 0}%` }}></div>
              )}
            </div>
            <span className="font-mono text-[10px] text-text-main">
              {loading ? <div className="h-3 w-8 bg-border-subtle rounded animate-pulse" /> : `${metrics?.rcAccuracy ?? 0}%`}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        <div className="lg:col-span-8 space-y-16">
          <section>
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-mono text-[11px] text-text-faint uppercase tracking-widest flex items-center gap-2">
                <span className="material-symbols-outlined text-[14px]">psychology</span>
                Diagnostic Session
              </h2>
            </div>
            <div className="relative group overflow-hidden rounded-lg border border-border-subtle hover:border-accent-blue/30 transition-colors duration-700 bg-surface">
              <div className="absolute inset-0 bg-gradient-to-r from-accent-blue/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none"></div>
              <div className="p-8 md:p-10 flex flex-col md:flex-row gap-8 justify-between relative z-10">
                <div className="flex-1">
                  <h3 className="text-2xl font-normal text-white mb-3 tracking-tight">Diagnostic Session</h3>
                  <p className="text-text-secondary text-sm leading-relaxed mb-6 font-light max-w-lg">
                    Begin a focused drill designed to surface remaining gaps in your reasoning and to evaluate how your reasoning performs after recent changes. The goal is to close unresolved gaps by revealing what still needs refinement.
                  </p>
                  <div className="flex items-center gap-6 text-[11px] font-mono text-text-faint">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[12px]">timer</span>
                      ~35m
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[12px]">quiz</span>
                      20+ Questions
                    </span>
                  </div>
                </div>
                <div className="flex items-center">
                  <button
                    onClick={handlePracticeClick}
                    data-testid="button-start-practice"
                    className="w-full md:w-auto h-12 px-8 bg-surface-highlight text-text-main hover:bg-white hover:text-black border border-border-subtle hover:border-white transition-all duration-300 font-mono text-xs font-medium tracking-wide flex items-center justify-center gap-3 rounded-sm"
                  >
                    {activeSession?.active ? (
                      <>
                        Resume Practice
                        <span className="material-symbols-outlined text-[16px]">play_arrow</span>
                      </>
                    ) : (
                      <>
                        Continue the Repair Cycle
                        <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-8 border-b border-border-subtle pb-4">
              <h2 className="font-mono text-[11px] text-text-faint uppercase tracking-widest">Recent Tracker Entries</h2>
              <p className="text-[11px] font-mono text-text-faint hidden sm:block">
                Log of your reasoning reflections.
              </p>
            </div>
            <div className="bg-surface border border-border-subtle rounded-md overflow-hidden relative">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-highlight/30">
                    <tr>
                      <th className="p-4 pl-6 font-mono text-[10px] text-text-secondary uppercase tracking-wider">Date</th>
                      <th className="p-4 font-mono text-[10px] text-text-secondary uppercase tracking-wider">Type</th>
                      <th className="p-4 font-mono text-[10px] text-text-secondary uppercase tracking-wider">PT / Sec / Q</th>
                      <th className="p-4 font-mono text-[10px] text-text-secondary uppercase tracking-wider">Why Wrong Appealed</th>
                      <th className="p-4 font-mono text-[10px] text-text-secondary uppercase tracking-wider">Why Right Didn't Appeal</th>
                      <th className="p-4 font-mono text-[10px] text-text-secondary uppercase tracking-wider">Action To Take</th>
                      <th className="p-4 pr-6 text-right font-mono text-[10px] text-text-secondary uppercase tracking-wider">AI Insights</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/30">
                    {metrics?.recentReviewItems && metrics.recentReviewItems.length > 0 ? (
                      metrics.recentReviewItems.slice(0, 1).map((item) => (
                        <tr key={item.id} className="hover:bg-surface-highlight/20 transition-colors group cursor-default">
                          <td className="p-4 pl-6 text-xs text-text-faint font-mono">
                            {format(new Date(item.createdAt), "MMM d")}
                          </td>
                          <td className="p-4 text-xs text-text-main">{item.questionType}</td>
                          <td className="p-4 text-xs text-text-main font-mono">
                            {item.prepTest ? `PT ${item.prepTest}` : 'In-system'} / {item.questionType === 'RC' ? 'RC' : `S${item.section}`} / Q{item.questionNumber}
                          </td>
                          <td className="p-4 text-[11px] text-text-secondary leading-snug font-light max-w-xs">
                            {item.whyWrongAppealed || "—"}
                          </td>
                          <td className="p-4 text-[11px] text-text-secondary leading-snug font-light max-w-xs">
                            {item.whyRightDidntAppeal || "—"}
                          </td>
                          <td className="p-4 text-[11px] text-accent-blue">
                            {item.actionToTake || "—"}
                          </td>
                          <td className="p-4 pr-6 text-right max-w-xs">
                            {item.aiInsight ? (
                              <p className="text-[10px] font-mono text-text-main leading-relaxed text-right whitespace-normal break-words">
                                "{item.aiInsight}"
                              </p>
                            ) : (
                              <span className="text-[10px] font-mono text-text-faint italic">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-text-faint text-sm">
                          No review items yet. Complete practice sessions to populate your review queue.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="p-4 bg-surface-highlight/20 border-t border-border-subtle flex justify-center">
                <button
                  onClick={() => handleProtectedAction("/review")}
                  className="text-[11px] font-mono text-text-secondary hover:text-white transition-colors flex items-center gap-2 group"
                >
                  Open Review Tracker
                  <span className="material-symbols-outlined text-[12px] group-hover:translate-x-0.5 transition-transform">
                    arrow_right_alt
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>

        <div className="lg:col-span-4 space-y-12">
          <section>
            <h2 className="font-mono text-[11px] text-text-faint uppercase tracking-widest mb-6 border-b border-border-subtle pb-4">
              Deep Insights
            </h2>
            <div className="space-y-4">
              {loading ? (
                <div className="p-5 bg-surface border border-border-subtle rounded-md">
                  <div className="animate-pulse space-y-3">
                    <div className="h-4 bg-border-subtle rounded w-1/2"></div>
                    <div className="h-3 bg-border-subtle rounded w-3/4"></div>
                  </div>
                </div>
              ) : (() => {
                const resolveSev = (sev?: string) => {
                  if (sev === 'high')        return { label: 'HIGH',        color: 'accent-red',    icon: 'warning' };
                  if (sev === 'medium')      return { label: 'MEDIUM',      color: 'accent-orange', icon: 'priority_high' };
                  return                           { label: 'STABILIZING',  color: 'accent-green',  icon: 'trending_up' };
                };

                const combinedInsights = [
                  ...insights.patterns.map(p => ({ label: p.errorTag, occurrences: p.occurrences, severity: p.severity })),
                  ...insights.trapTags.map(t => ({ label: t.tagName, occurrences: t.occurrences, severity: t.severity })),
                ].sort((a, b) => b.occurrences - a.occurrences).slice(0, 6);

                if (combinedInsights.length === 0) {
                  return (
                    <div className="p-5 bg-surface border border-border-subtle rounded-md text-center">
                      <span className="material-symbols-outlined text-3xl text-text-faint mb-2 block">psychology</span>
                      <p className="text-sm text-text-secondary">Complete practice sessions to see your patterns here.</p>
                    </div>
                  );
                }

                return combinedInsights.map((item, index) => {
                  const sev = resolveSev(item.severity);
                  return (
                    <div key={`insight-${index}`} className="p-4 bg-surface border border-border-subtle rounded-md hover:border-text-faint/50 transition-colors">
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`material-symbols-outlined text-[14px] text-${sev.color}`}>
                          {sev.icon}
                        </span>
                        <span className={`text-[10px] font-mono uppercase text-${sev.color}`}>
                          {sev.label}
                        </span>
                      </div>
                      <p className="text-sm text-text-main font-light leading-relaxed mb-3 line-clamp-2">
                        {item.label}
                      </p>
                      <Link
                        to="/insights"
                        className="text-[10px] font-mono text-text-secondary hover:text-white flex items-center gap-1 group"
                      >
                        VIEW <span className="material-symbols-outlined text-[11px] group-hover:translate-x-0.5 transition-transform">arrow_forward</span>
                      </Link>
                    </div>
                  );
                });
              })()}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
