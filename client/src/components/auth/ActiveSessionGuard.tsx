import { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api, { abandonSession } from "@/lib/api";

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

function isExemptPath(pathname: string) {
  return (
    EXEMPT_ROUTES.some((r) => pathname === r) ||
    pathname.startsWith("/auth/")
  );
}

function isSessionPath(pathname: string) {
  return SESSION_ROUTES.some((r) => pathname.startsWith(r));
}

function isPostSessionPath(pathname: string) {
  return POST_SESSION_ROUTES.some((r) => pathname.startsWith(r));
}

function needsCheck(pathname: string) {
  return !isSessionPath(pathname) && !isPostSessionPath(pathname) && !isExemptPath(pathname);
}

export function ActiveSessionGuard({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);
  const [checking, setChecking] = useState(() => needsCheck(location.pathname));
  const [sessionInfo, setSessionInfo] = useState<ActiveSessionInfo | null>(null);
  const [ending, setEnding] = useState(false);
  const prevPathnameRef = useRef(location.pathname);

  useEffect(() => {
    const pathname = location.pathname;

    if (!needsCheck(pathname)) {
      setShowModal(false);
      setChecking(false);
      prevPathnameRef.current = pathname;
      return;
    }

    const isSubmitting = sessionStorage.getItem("is_submitting") === "true";
    if (isSubmitting) {
      sessionStorage.removeItem("is_submitting");
      setShowModal(false);
      setChecking(false);
      prevPathnameRef.current = pathname;
      return;
    }

    setChecking(true);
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
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    };

    checkActiveSession();
    prevPathnameRef.current = pathname;

    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  const handleResume = () => {
    if (!sessionInfo) return;
    const isRC = sessionInfo.sessionType === "RC";
    const count = isRC
      ? sessionInfo.completedPassageCount
      : sessionInfo.completedQuestionCount;
    const countParam = count ? `&completedCount=${count}` : "";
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
      await abandonSession(sessionInfo.sessionId);
    } catch {}
    setShowModal(false);
    setSessionInfo(null);
    setEnding(false);
  };

  return (
    <>
      {children}

      {checking && !showModal && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-[90]" aria-hidden="true">
          <div className="w-6 h-6 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[100]">
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <span className="material-symbols-outlined text-accent-blue text-2xl">play_circle</span>
              <h3 className="text-lg font-medium text-text-main">Active Session Detected</h3>
            </div>
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              You have an active {sessionInfo?.sessionType || "practice"} session in progress
              {sessionInfo?.completedQuestionCount
                ? ` (${sessionInfo.completedQuestionCount} question${sessionInfo.completedQuestionCount !== 1 ? "s" : ""} completed)`
                : ""}
              . Would you like to resume where you left off, or end the session?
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
