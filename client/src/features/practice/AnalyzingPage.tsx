import { useEffect, useState, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { analyzeSession, type AnalyzeSessionResponse } from "@/lib/api";

interface AnalyzingState {
  aiInsight?: string;
  errorTag?: string;
  sessionId?: string;
  sessionType?: string;
  questionType?: string;
  timestamp?: number;
}

export default function AnalyzingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState<AnalyzingState | null>(location.state as AnalyzingState | null);
  const [analysisResult, setAnalysisResult] = useState<AnalyzeSessionResponse | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const analysisTriggered = useRef(false);

  // Try to restore from localStorage if no state passed via navigation
  useEffect(() => {
    if (!state || (!state.aiInsight && !state.sessionId)) {
      try {
        const sessionComplete = localStorage.getItem('sessionComplete');
        if (sessionComplete) {
          const parsed = JSON.parse(sessionComplete) as AnalyzingState;
          if (parsed.timestamp && Date.now() - parsed.timestamp < 5 * 60 * 1000) {
            setState(parsed);
            return;
          }
        }
        const stored = localStorage.getItem('lastAIInsight');
        if (stored) {
          const parsed = JSON.parse(stored) as AnalyzingState;
          if (parsed.timestamp && Date.now() - parsed.timestamp < 5 * 60 * 1000) {
            setState(parsed);
          }
        }
      } catch (e) {
        console.error("Failed to restore state from localStorage:", e);
      }
    }
  }, [state]);

  // Run batch analysis when we have a sessionId
  useEffect(() => {
    if (state?.sessionId && !analyzing && !analysisResult && !analysisTriggered.current) {
      analysisTriggered.current = true;
      setAnalyzing(true);
      analyzeSession(state.sessionId)
        .then((result) => {
          setAnalysisResult(result);
          setAnalyzing(false);
          // Clear localStorage after successful analysis
          localStorage.removeItem('sessionComplete');
        })
        .catch((error) => {
          console.error("Failed to analyze session:", error);
          setAnalyzing(false);
          // Navigate to feedback anyway after error
          setTimeout(() => {
            navigate("/practice/feedback", { 
              state: {
                sessionId: state.sessionId,
                sessionType: state.sessionType,
                error: true,
              }
            });
          }, 1000);
        });
    }
  }, [state, analyzing, analysisResult, navigate]);

  // Navigate to feedback after analysis completes
  useEffect(() => {
    if (analysisResult) {
      const timer = setTimeout(() => {
        navigate("/practice/feedback", { 
          state: {
            sessionId: state?.sessionId,
            sessionType: state?.sessionType,
            analysisResult,
          }
        });
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [analysisResult, navigate, state]);

  // Fallback: If no sessionId, navigate after timeout
  useEffect(() => {
    if (!state?.sessionId) {
      const timer = setTimeout(() => {
        navigate("/practice/feedback", { 
          state: {
            aiInsight: state?.aiInsight,
            errorTag: state?.errorTag,
            sessionId: state?.sessionId,
            sessionType: state?.sessionType,
            questionType: state?.questionType,
          }
        });
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [navigate, state]);

  const statusText = analysisResult
    ? `Analyzed ${analysisResult.questionsAnalyzed} question${analysisResult.questionsAnalyzed !== 1 ? 's' : ''}`
    : analyzing
    ? "Running AI analysis..."
    : "Preparing analysis...";

  return (
    <div className="h-[calc(100vh-80px)] flex items-center justify-center relative overflow-hidden">
      
      <div className="absolute inset-0 flex flex-col h-full w-full opacity-20 filter blur-[3px] grayscale pointer-events-none select-none transition-all duration-700">
        
        <div className="flex-shrink-0 flex justify-between items-center mb-6 pb-4 border-b border-border-subtle opacity-60">
            <div className="flex items-center gap-6">
                <div className="flex flex-col gap-0.5">
                    <span className="font-mono text-[10px] text-text-faint tracking-widest uppercase">Analyzing Session</span>
                    <span className="text-xs text-text-secondary font-medium">{state?.sessionType || state?.questionType || "Session Review"}</span>
                </div>
                <div className="h-8 w-px bg-border-subtle mx-2"></div>
                <div className="px-2 py-1 bg-surface-highlight rounded border border-border-subtle/50 text-[10px] text-text-faint font-mono">
                    {analysisResult ? "Complete" : "Processing"}
                </div>
            </div>
            <div className="flex items-center gap-8">
                <div className="flex items-center gap-2 text-text-secondary opacity-70 cursor-default">
                    <span className="material-symbols-outlined text-[18px]">psychology</span>
                    <span className="font-mono text-sm tracking-wide">AI Processing</span>
                </div>
            </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-12 flex-grow overflow-hidden pb-4">
            <div className="lg:w-1/2 flex flex-col gap-8 overflow-y-auto custom-scroll pr-4 pb-12">
                <div className="prose prose-invert max-w-none">
                    <p className="text-[17px] leading-8 font-light text-text-main/90">
                        Your responses are being analyzed by Mindframe AI to identify reasoning patterns and potential areas for improvement.
                    </p>
                </div>
            </div>
        </div>

      </div>

      <div className="relative p-px bg-gradient-to-b from-accent-blue/20 to-transparent rounded-2xl w-full max-w-sm mx-auto shadow-2xl z-10">
        <div className="bg-surface/90 backdrop-blur-xl p-10 rounded-2xl border border-border-subtle flex flex-col items-center text-center">
          
          <div className="mb-8 relative w-16 h-16 flex items-center justify-center">
            <div className="absolute inset-0 bg-accent-blue/20 blur-2xl rounded-full animate-pulse-slow"></div>
            <span className="material-symbols-outlined text-4xl text-accent-blue relative z-10">
              {analysisResult ? "check_circle" : "psychology_alt"}
            </span>
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="45" fill="none" stroke="#1e293b" strokeWidth="2"></circle>
                <circle cx="50" cy="50" r="45" fill="none" stroke="#38BDF8" strokeWidth="2" className="opacity-30 animate-pulse-slow"></circle>
            </svg>
          </div>

          <h2 className="text-xl font-medium text-text-main mb-3 tracking-tight">
            {analysisResult ? "Analysis Complete" : "Analyzing Reasoning"}
          </h2>
          <p className="text-[13px] text-text-secondary font-light leading-relaxed mb-8 max-w-[260px]">
             {statusText}
          </p>

          <div className="h-[2px] w-48 bg-surface-highlight overflow-hidden rounded-full relative">
            {!analysisResult && (
              <div className="absolute top-0 left-0 h-full w-full bg-gradient-to-r from-transparent via-accent-blue/80 to-transparent animate-shimmer"></div>
            )}
            {analysisResult && (
              <div className="absolute top-0 left-0 h-full w-full bg-accent-blue/80"></div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
