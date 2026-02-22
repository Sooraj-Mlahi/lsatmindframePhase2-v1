import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { AnalyzeSessionResponse } from "@/lib/api";

interface FeedbackState {
  aiInsight?: string;
  errorTag?: string;
  sessionId?: string;
  sessionType?: string;
  questionType?: string;
  analysisResult?: AnalyzeSessionResponse;
  error?: boolean;
  timestamp?: number;
}

export default function AIFeedbackPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<FeedbackState | null>(location.state as FeedbackState | null);

  useEffect(() => {
    if (!state || (!state.aiInsight && !state.analysisResult)) {
      try {
        const stored = localStorage.getItem('lastAIInsight');
        if (stored) {
          const parsed = JSON.parse(stored) as FeedbackState;
          if (parsed.timestamp && Date.now() - parsed.timestamp < 5 * 60 * 1000) {
            setState(parsed);
            localStorage.removeItem('lastAIInsight');
          }
        }
      } catch (e) {
        console.error("Failed to restore insight from localStorage:", e);
      }
    } else if (state?.aiInsight) {
      localStorage.removeItem('lastAIInsight');
    }
  }, [state]);

  const analysisResult = state?.analysisResult;
  const analyzedCount = analysisResult?.questionsAnalyzed || 0;

  return (
    <div className="flex-grow pt-24 md:pt-32 px-4 md:px-6 lg:px-12 max-w-4xl mx-auto w-full">
      <section className="mb-8 md:mb-12 border-b border-border-subtle pb-6 md:pb-8">
        <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-4">
          <div className="px-2 py-1 bg-accent-blue/10 border border-accent-blue/20 rounded text-[10px] font-mono text-accent-blue uppercase tracking-widest">
            Analysis Complete
          </div>
          {state?.sessionId && (
            <span className="text-[10px] font-mono text-text-faint uppercase tracking-widest">
              Batch ID: #{state.sessionId.slice(0, 4).toUpperCase()}-X
            </span>
          )}
        </div>
        <h1 className="text-2xl md:text-3xl font-light text-white tracking-tight">
          Session Diagnostics
        </h1>
        <p className="text-sm text-text-secondary mt-3 max-w-xl leading-relaxed font-light">
          Patterns extracted from <strong className="text-text-main font-medium">{analyzedCount} question{analyzedCount !== 1 ? 's' : ''}</strong>. 
          This feedback reflects systemic reasoning behaviors rather than single-question correctness.
        </p>
      </section>

      <section className="mb-12 md:mb-20">
        <div className="bg-surface border border-border-subtle rounded-2xl p-6 md:p-10 space-y-8 shadow-lg relative overflow-hidden text-center md:text-left">
          
          <div className="absolute top-0 right-0 w-64 h-64 bg-accent-indigo/5 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>

          <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6 md:gap-8">
              
              <div className="space-y-4 max-w-lg">
                  <div className="flex items-center justify-center md:justify-start gap-3">
                      <span className="material-symbols-outlined text-accent-indigo">auto_awesome</span>
                      <h2 className="text-lg font-medium text-white tracking-tight">Pattern Analysis Ready</h2>
                  </div>
                  <p className="text-sm md:text-[15px] leading-relaxed text-text-secondary font-light">
                      We have identified <strong className="text-text-main">{analyzedCount} recurring logic pattern{analyzedCount !== 1 ? 's' : ''}</strong> from this session. 
                      Detailed breakdowns, severity rankings, and conceptual prescriptions are now available in your Insights library.
                  </p>
              </div>

              <div className="flex flex-col gap-3 w-full md:w-auto">
                  <Link 
                    to="/insights" 
                    className="bg-text-main text-black px-6 md:px-8 py-3 md:py-3.5 rounded font-mono text-xs font-bold uppercase tracking-wider hover:bg-white transition-all shadow-glow hover:shadow-glow-strong flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                      View Insights <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </Link>
                  <button
                    onClick={() => navigate('/dashboard')}
                    className="px-6 py-2 rounded text-[11px] font-mono font-medium text-text-faint hover:text-text-secondary transition-colors text-center"
                  >
                      Return to Dashboard
                  </button>
              </div>

          </div>

        </div>
      </section>
    </div>
  );
}
