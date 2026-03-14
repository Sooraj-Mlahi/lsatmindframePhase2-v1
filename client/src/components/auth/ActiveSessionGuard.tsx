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

interface StoredSession {
  sessionId: string;
  sessionType: string;
  count: number;
}

function getStoredSession(): StoredSession | null {
  try {
    const id = sessionStorage.getItem("active_session_id");
    const type = sessionStorage.getItem("active_session_type");
    const count = parseInt(sessionStorage.getItem("active_session_count") || "0", 10);
    if (id) return { sessionId: id, sessionType: type || "LR", count: isNaN(count) ? 0 : count };
  } catch {}
  return null;
}

export function clearStoredSession() {
  try {
    sessionStorage.removeItem("active_session_id");
    sessionStorage.removeItem("active_session_type");
    sessionStorage.removeItem("active_session_count");
  } catch {}
}

export function storeActiveSession(sessionId: string, sessionType: string) {
  try {
    sessionStorage.setItem("active_session_id", sessionId);
    sessionStorage.setItem("active_session_type", sessionType);
  } catch {}
}

export function updateStoredSessionCount(count: number) {
  try {
    sessionStorage.setItem("active_session_count", String(count));
  } catch {}
}

export function ActiveSessionGuard({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const prevPathnameRef = useRef(location.pathname);

  // Each lazy initializer is fully self-contained: reads sessionStorage synchronously
  // at the very first render, before any paint. No variables captured from the outer
  // scope so there is no risk of stale closure or Strict Mode double-evaluation issues.

  const [showModal, setShowModal] = useState<boolean>(() => {
    try {
      if (!needsCheck(window.location.pathname)) return false;
      if (sessionStorage.getItem("is_submitting") === "true") return false;
      return !!sessionStorage.getItem("active_session_id");
    } catch {
      return false;
    }
  });

  const [checking, setChecking] = useState<boolean>(() => {
    try {
      if (!needsCheck(window.location.pathname)) return false;
      if (sessionStorage.getItem("is_submitting") === "true") return false;
      // Need API check only when there is no instant sessionStorage signal
      return !sessionStorage.getItem("active_session_id");
    } catch {
      return false;
    }
  });

  const [sessionInfo, setSessionInfo] = useState<ActiveSessionInfo | null>(() => {
    try {
      if (!needsCheck(window.location.pathname)) return null;
      if (sessionStorage.getItem("is_submitting") === "true") return null;
      const id = sessionStorage.getItem("active_session_id");
      if (!id) return null;
      const type = sessionStorage.getItem("active_session_type") || "LR";
      const rawCount = parseInt(sessionStorage.getItem("active_session_count") || "0", 10);
      const count = isNaN(rawCount) ? 0 : rawCount;
      const isRC = type === "RC";
      return {
        active: true,
        sessionId: id,
        sessionType: type,
        completedQuestionCount: isRC ? undefined : count || undefined,
        completedPassageCount: isRC ? count || undefined : undefined,
      };
    } catch {
      return null;
    }
  });

  const [ending, setEnding] = useState(false);

  useEffect(() => {
    const pathname = location.pathname;
    const prevPathname = prevPathnameRef.current;
    prevPathnameRef.current = pathname;

    if (!needsCheck(pathname)) {
      setShowModal(false);
      setChecking(false);
      return;
    }

    const isSubmitting = sessionStorage.getItem("is_submitting") === "true";
    if (isSubmitting) {
      sessionStorage.removeItem("is_submitting");
      clearStoredSession();
      setShowModal(false);
      setChecking(false);
      return;
    }

    const stored = getStoredSession();

    if (stored) {
      const isRC = stored.sessionType === "RC";
      setSessionInfo({
        active: true,
        sessionId: stored.sessionId,
        sessionType: stored.sessionType,
        completedQuestionCount: isRC ? undefined : stored.count || undefined,
        completedPassageCount: isRC ? stored.count || undefined : undefined,
      });
      setShowModal(true);
      setChecking(false);
    } else if (isSessionPath(prevPathname)) {
      setChecking(true);
    } else {
      setChecking(false);
    }

    let cancelled = false;

    const checkActiveSession = async () => {
      try {
        const res = await api.get<ActiveSessionInfo>("/session/active");
        if (cancelled) return;

        if (res.data.active) {
          setSessionInfo(res.data);
          storeActiveSession(res.data.sessionId!, res.data.sessionType || "LR");
          setShowModal(true);
        } else {
          clearStoredSession();
          setShowModal(false);
          setSessionInfo(null);
        }
      } catch {
        if (!cancelled && !stored) {
          setShowModal(false);
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    };

    if (stored || isSessionPath(prevPathname)) {
      checkActiveSession();
    }
  }, [location.pathname]);

  const handleResume = () => {
    if (!sessionInfo) return;
    const isRC = sessionInfo.sessionType === "RC";

    // Read sessionStorage directly at click time — it is updated synchronously on every
    // answered question (before any async DB call), so it is always the most current value.
    // Fall back to the API-provided sessionInfo count if sessionStorage is unavailable.
    const stored = getStoredSession();
    const count =
      stored?.count ||
      (isRC ? sessionInfo.completedPassageCount : sessionInfo.completedQuestionCount) ||
      0;

    const countParam = count > 0 ? `&completedCount=${count}` : "";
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
    clearStoredSession();
    setShowModal(false);
    setSessionInfo(null);
    setEnding(false);
  };

  return (
    <>
      {children}

      {checking && !showModal && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-[90]"
          aria-hidden="true"
        >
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
              You have an active{" "}
              {sessionInfo?.sessionType === "RC" ? "Reading Comprehension" : "Logical Reasoning"}{" "}
              session in progress
              {sessionInfo?.completedQuestionCount
                ? ` (${sessionInfo.completedQuestionCount} question${
                    sessionInfo.completedQuestionCount !== 1 ? "s" : ""
                  } completed)`
                : sessionInfo?.completedPassageCount
                ? ` (${sessionInfo.completedPassageCount} passage${
                    sessionInfo.completedPassageCount !== 1 ? "s" : ""
                  } completed)`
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
