import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "@/lib/api";

const SESSION_ROUTES = ["/practice/session", "/practice/rc-session"];
const EXEMPT_ROUTES = ["/auth/login", "/auth/signup", "/auth/reset-password", "/"];
const POST_SESSION_ROUTES = ["/practice/analyzing", "/practice/feedback"];

interface ActiveSessionInfo {
  active: boolean;
  sessionId?: string;
  sessionType?: string;
  completedQuestionCount?: number;
  completedPassageCount?: number;
}

export function ActiveSessionGuard({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);
  const [sessionInfo, setSessionInfo] = useState<ActiveSessionInfo | null>(null);
  const [ending, setEnding] = useState(false);

  const isOnSessionRoute = SESSION_ROUTES.some((r) => location.pathname.startsWith(r));
  const isPostSessionRoute = POST_SESSION_ROUTES.some((r) => location.pathname.startsWith(r));
  const isExemptRoute = EXEMPT_ROUTES.some((r) => location.pathname === r) ||
    location.pathname.startsWith("/auth/");

  useEffect(() => {
    if (isOnSessionRoute || isExemptRoute || isPostSessionRoute) {
      setShowModal(false);
      return;
    }

    const isSubmitting = sessionStorage.getItem('is_submitting') === 'true';
    if (isSubmitting) {
      sessionStorage.removeItem('is_submitting');
      setShowModal(false);
      return;
    }

    let cancelled = false;

    const checkActiveSession = async () => {
      try {
        const res = await api.get<ActiveSessionInfo>("/session/active");
        if (cancelled) return;
        if (res.data.active) {
          setSessionInfo(res.data);
          setShowModal(true);
        } else {
          setShowModal(false);
          setSessionInfo(null);
        }
      } catch {
        if (!cancelled) {
          setShowModal(false);
        }
      }
    };

    checkActiveSession();

    return () => {
      cancelled = true;
    };
  }, [location.pathname, isOnSessionRoute, isExemptRoute, isPostSessionRoute]);

  const handleResume = () => {
    if (!sessionInfo) return;
    const isRC = sessionInfo.sessionType === "RC";
    const count = isRC ? sessionInfo.completedPassageCount : sessionInfo.completedQuestionCount;
    const countParam = count ? `&completedCount=${count}` : '';
    const route = isRC
      ? `/practice/rc-session?sessionId=${sessionInfo.sessionId}${countParam}`
      : `/practice/session?sessionId=${sessionInfo.sessionId}${countParam}`;
    setShowModal(false);
    navigate(route);
  };

  const handleEnd = async () => {
    if (!sessionInfo?.sessionId) return;
    setEnding(true);
    try {
      await api.post(`/session/${sessionInfo.sessionId}/complete`);
    } catch {
    }
    setShowModal(false);
    setSessionInfo(null);
    setEnding(false);
  };

  return (
    <>
      {children}
      {showModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[100]">
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <span className="material-symbols-outlined text-accent-blue text-2xl">play_circle</span>
              <h3 className="text-lg font-medium text-text-main">Active Session Detected</h3>
            </div>
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              You have an active {sessionInfo?.sessionType || "practice"} session in progress
              {sessionInfo?.completedQuestionCount ? ` (${sessionInfo.completedQuestionCount} question${sessionInfo.completedQuestionCount !== 1 ? 's' : ''} completed)` : ''}. 
              Would you like to resume where you left off, or end the session?
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleEnd}
                disabled={ending}
                className="flex-1 py-2.5 border border-accent-red text-accent-red text-sm font-medium rounded hover:bg-accent-red/10 transition-colors disabled:opacity-50"
                data-testid="button-end-active-session"
              >
                {ending ? "Ending..." : "End Session"}
              </button>
              <button
                onClick={handleResume}
                className="flex-1 py-2.5 bg-accent-blue text-background text-sm font-medium rounded hover:bg-accent-blue/90 transition-colors"
                data-testid="button-resume-active-session"
              >
                Resume Session
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
