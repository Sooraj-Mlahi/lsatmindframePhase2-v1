import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import {
  getReviewItems,
  getSessionHistory,
  getSubscriptionStatus,
  createManualSession,
  createManualReviewItem,
  updateReviewItemAction,
  type ReviewItem,
  type Session
} from "@/lib/api";

interface ManualSessionForm {
  sessionType: 'LR' | 'RC';
  prepTest: string;
  sectionNumber: string;
  totalQuestions: string;
  correctAnswers: string;
  timeMinutes: string;
  timeSeconds: string;
}

interface ManualReviewForm {
  questionType: 'LR' | 'RC';
  prepTest: string;
  section: string;
  questionNumber: string;
  whyWrongAppealed: string;
  whyRightDidntAppeal: string;
  actionToTake: string;
}

export default function ReviewTrackerPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAuthenticated = !!user;

  const [activeTab, setActiveTab] = useState("review");
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPaid, setIsPaid] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionValue, setEditingActionValue] = useState("");
  const [savingAction, setSavingAction] = useState(false);

  // Pagination
  const ITEMS_PER_PAGE = 15;
  const [reviewPage, setReviewPage] = useState(1);
  const [sessionPage, setSessionPage] = useState(1);

  const reviewTotalPages = Math.ceil(reviewItems.length / ITEMS_PER_PAGE);
  const sessionTotalPages = Math.ceil(sessions.length / ITEMS_PER_PAGE);

  const paginatedReviewItems = reviewItems.slice(
    (reviewPage - 1) * ITEMS_PER_PAGE,
    reviewPage * ITEMS_PER_PAGE
  );
  const paginatedSessions = sessions.slice(
    (sessionPage - 1) * ITEMS_PER_PAGE,
    sessionPage * ITEMS_PER_PAGE
  );

  // Manual entry modals
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [sessionForm, setSessionForm] = useState<ManualSessionForm>({
    sessionType: 'LR',
    prepTest: '',
    sectionNumber: '',
    totalQuestions: '',
    correctAnswers: '',
    timeMinutes: '',
    timeSeconds: '',
  });

  const [reviewForm, setReviewForm] = useState<ManualReviewForm>({
    questionType: 'LR',
    prepTest: '',
    section: '',
    questionNumber: '',
    whyWrongAppealed: '',
    whyRightDidntAppeal: '',
    actionToTake: '',
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [items, history, subscription] = await Promise.all([
          getReviewItems(),
          getSessionHistory(),
          getSubscriptionStatus().catch(() => ({ isPaid: false }))
        ]);
        setReviewItems(items);
        setSessions(history);
        setIsPaid(subscription.isPaid);
      } catch (error) {
        console.error("Failed to fetch review data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleAddSession = async () => {
    if (!isAuthenticated) {
      setSubmitError("Please sign in to add entries");
      return;
    }
    if (!sessionForm.prepTest || !sessionForm.sectionNumber || !sessionForm.totalQuestions) return;

    // Validation
    const sectionNum = parseInt(sessionForm.sectionNumber);
    const totalQ = parseInt(sessionForm.totalQuestions);
    const correctAns = parseInt(sessionForm.correctAnswers) || 0;

    if (sectionNum > 4) {
      setSubmitError("Section number cannot exceed 4");
      return;
    }
    if (totalQ > 28) {
      setSubmitError("Total questions cannot exceed 28");
      return;
    }
    if (correctAns > 28) {
      setSubmitError("Correct answers cannot exceed 28");
      return;
    }
    if (correctAns > totalQ) {
      setSubmitError("Correct answers cannot exceed total questions");
      return;
    }

    const timeSpent = (parseInt(sessionForm.timeMinutes) || 0) * 60 + (parseInt(sessionForm.timeSeconds) || 0);

    setSubmitting(true);
    setSubmitError(null);
    try {
      const newSession = await createManualSession({
        sessionType: sessionForm.sessionType,
        prepTest: sessionForm.prepTest,
        sectionNumber: sectionNum,
        totalQuestions: totalQ,
        correctAnswers: Math.min(correctAns, totalQ),
        timeSpent,
      });
      setSessions(prev => [newSession, ...prev]);
      setShowSessionModal(false);
      setSessionForm({
        sessionType: 'LR',
        prepTest: '',
        sectionNumber: '',
        totalQuestions: '',
        correctAnswers: '',
        timeMinutes: '',
        timeSeconds: '',
      });
    } catch (error: any) {
      console.error("Failed to add session:", error);
      setSubmitError(error.message || "Failed to add session");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddReviewItem = async () => {
    if (!isAuthenticated) {
      setSubmitError("Please sign in to add entries");
      return;
    }
    if (!reviewForm.prepTest || !reviewForm.section || !reviewForm.questionNumber) return;

    // Validation
    const sectionNum = parseInt(reviewForm.section);
    const questionNum = parseInt(reviewForm.questionNumber);

    if (sectionNum > 4) {
      setSubmitError("Section number cannot exceed 4");
      return;
    }
    if (questionNum > 28) {
      setSubmitError("Question number cannot exceed 28");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const newItem = await createManualReviewItem({
        questionType: reviewForm.questionType,
        prepTest: reviewForm.prepTest,
        section: sectionNum,
        questionNumber: questionNum,
        whyWrongAppealed: reviewForm.whyWrongAppealed || undefined,
        whyRightDidntAppeal: reviewForm.whyRightDidntAppeal || undefined,
        actionToTake: reviewForm.actionToTake || undefined,
      });
      setReviewItems(prev => [newItem, ...prev]);
      setShowReviewModal(false);
      setReviewForm({
        questionType: 'LR',
        prepTest: '',
        section: '',
        questionNumber: '',
        whyWrongAppealed: '',
        whyRightDidntAppeal: '',
        actionToTake: '',
      });
    } catch (error: any) {
      console.error("Failed to add review item:", error);
      setSubmitError(error.message || "Failed to add item");
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const formatTime = (seconds: number) => {
    if (seconds >= 3600) {
      const hours = Math.floor(seconds / 3600);
      const mins = Math.floor((seconds % 3600) / 60);
      const secs = seconds % 60;
      return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleEditAction = (item: ReviewItem) => {
    setEditingActionId(item.id);
    setEditingActionValue(item.actionToTake || "");
  };

  const handleSaveAction = async () => {
    if (!editingActionId || !isAuthenticated) return;

    setSavingAction(true);
    try {
      const updatedItem = await updateReviewItemAction(editingActionId, editingActionValue);
      setReviewItems(prev => prev.map(item =>
        item.id === editingActionId ? updatedItem : item
      ));
      setEditingActionId(null);
      setEditingActionValue("");
    } catch (error: any) {
      console.error("Failed to save action:", error);
    } finally {
      setSavingAction(false);
    }
  };

  const handleCancelEditAction = () => {
    setEditingActionId(null);
    setEditingActionValue("");
  };

  return (
    <div className="flex-grow pt-4 md:pt-8 pb-8 md:pb-12 px-4 md:px-0 flex flex-col min-h-[calc(100vh-80px)]">
      <div className="flex flex-col md:flex-row justify-between md:items-end mb-4 md:mb-6 gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-light text-text-main mb-1 md:mb-2 tracking-tight">Review Tracker</h1>
          <p className="text-text-secondary font-light text-xs md:text-sm max-w-xl">
            Record reasoning errors, capture reflection, and monitor calibration across sections.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-left md:text-right">
            <span className="block text-[10px] font-mono uppercase tracking-widest text-text-faint">
              {activeTab === "review" ? "Review Queue" : "Total Practice"}
            </span>
            <span className="text-base md:text-lg font-mono font-medium text-text-main">
              {activeTab === "review" ? `${reviewItems.length} Items` : `${sessions.length} Sections`}
            </span>
          </div>
        </div>
      </div>

      <div className="flex gap-1 mb-4 border-b border-border-subtle">
        <button
          onClick={() => setActiveTab("review")}
          className={cn(
            "px-4 py-2 text-[12px] font-medium transition-all border-b-2",
            activeTab === "review"
              ? "text-white border-accent-blue bg-surface-highlight/20"
              : "text-text-secondary border-transparent hover:text-white"
          )}
          data-testid="tab-review"
        >
          Review Items
        </button>
        <button
          onClick={() => setActiveTab("history")}
          className={cn(
            "px-4 py-2 text-[12px] font-medium transition-all border-b-2",
            activeTab === "history"
              ? "text-white border-accent-blue bg-surface-highlight/20"
              : "text-text-secondary border-transparent hover:text-white"
          )}
          data-testid="tab-history"
        >
          Section History
        </button>
      </div>

      {loading ? (
        <div className="flex-grow rounded-lg border border-border-subtle bg-surface/30 backdrop-blur-sm shadow-2xl flex flex-col" data-testid="loading-skeleton">
          <div className="flex flex-col md:flex-row justify-between items-center p-4 gap-4 border-b border-border-subtle bg-surface/50">
            <div className="w-full md:w-64 h-8 bg-surface-highlight/40 rounded animate-pulse" />
            <div className="flex items-center gap-3">
              <div className="w-24 h-7 bg-surface-highlight/40 rounded animate-pulse" />
              <div className="w-20 h-7 bg-surface-highlight/40 rounded animate-pulse" />
            </div>
          </div>
          <div className="flex-1 p-4 space-y-0">
            <div className="flex gap-4 px-2 py-3 border-b border-border-subtle/30">
              <div className="w-16 h-3 bg-surface-highlight/30 rounded animate-pulse" />
              <div className="w-10 h-3 bg-surface-highlight/30 rounded animate-pulse" />
              <div className="w-24 h-3 bg-surface-highlight/30 rounded animate-pulse" />
              <div className="flex-1 h-3 bg-surface-highlight/30 rounded animate-pulse" />
              <div className="flex-1 h-3 bg-surface-highlight/30 rounded animate-pulse" />
              <div className="w-20 h-3 bg-surface-highlight/30 rounded animate-pulse" />
            </div>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex gap-4 px-2 py-4 border-b border-border-subtle/10">
                <div className="w-16 h-3 bg-surface-highlight/20 rounded animate-pulse" />
                <div className="w-10 h-3 bg-surface-highlight/20 rounded animate-pulse" />
                <div className="w-24 h-3 bg-surface-highlight/20 rounded animate-pulse" />
                <div className="flex-1 h-3 bg-surface-highlight/20 rounded animate-pulse" />
                <div className="flex-1 h-3 bg-surface-highlight/20 rounded animate-pulse" />
                <div className="w-20 h-3 bg-surface-highlight/20 rounded animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      ) : activeTab === "review" ? (
        <div className="flex-grow rounded-lg border border-border-subtle bg-surface/30 backdrop-blur-sm shadow-2xl relative flex flex-col">
          <div className="flex flex-col md:flex-row justify-between items-center p-4 gap-4 border-b border-border-subtle bg-surface/50">
            <div className="relative w-full md:w-64 group">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-faint group-focus-within:text-accent-blue transition-colors">
                search
              </span>
              <input
                className="w-full bg-surface border border-border-subtle text-text-main text-xs rounded pl-10 pr-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint transition-all outline-none"
                placeholder="Search..."
                type="text"
                data-testid="input-search"
              />
            </div>
            <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
              <button className="flex items-center gap-2 px-3 py-1.5 rounded border border-border-subtle bg-surface hover:bg-surface-highlight text-[11px] text-text-secondary hover:text-white transition-colors whitespace-nowrap">
                <span className="material-symbols-outlined text-[14px]">filter_list</span>
                <span>Type: All</span>
              </button>
              {isAuthenticated && (
                <button
                  onClick={() => setShowReviewModal(true)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded border border-accent-blue bg-accent-blue/10 hover:bg-accent-blue/20 text-[11px] text-accent-blue hover:text-white transition-colors whitespace-nowrap"
                  data-testid="button-add-review"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <span>Add Item</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1">
            {reviewItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-8">
                <span className="material-symbols-outlined text-4xl text-text-faint mb-4">inbox</span>
                <p className="text-text-secondary text-sm mb-2">No review items yet</p>
                <p className="text-text-faint text-xs">Complete practice sessions to populate your review queue.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)]">
                  <table className="w-full text-left border-collapse min-w-[900px]">
                    <thead className="sticky top-0 z-10 shadow-sm">
                      <tr>
                        <th className="p-4 pl-6 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-20">
                          Date
                        </th>
                        <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-14">
                          Type
                        </th>
                        <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-28">
                          PT / Sec / Q
                        </th>
                        <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16]">
                          Why Wrong Appealed
                        </th>
                        <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16]">
                          Why Right Didn't Appeal
                        </th>
                        <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-32">
                          Action To Take
                        </th>
                        <th className="p-4 pr-6 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] text-center min-w-[160px]">
                          AI Insights
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle/30">
                      {paginatedReviewItems.map((item) => (
                        <tr
                          key={item.id}
                          className="group hover:bg-surface-highlight/40 transition-colors cursor-default"
                          data-testid={`review-item-${item.id}`}
                        >
                          <td className="p-4 pl-6 align-top text-xs text-text-secondary">
                            {formatDate(item.createdAt)}
                          </td>
                          <td className="p-4 align-top text-xs text-text-main">{item.questionType}</td>
                          <td className="p-4 align-top text-xs text-text-main font-mono">
                            {item.prepTest ? `PT ${item.prepTest}` : 'In-system'} / {item.questionType === 'RC' ? 'RC' : `S${item.section}`} / Q{item.questionNumber}
                          </td>
                          <td className="p-4 align-top text-[11px] text-text-secondary leading-snug font-light max-w-xs">
                            {item.whyWrongAppealed || "—"}
                          </td>
                          <td className="p-4 align-top text-[11px] text-text-secondary leading-snug font-light max-w-xs">
                            {item.whyRightDidntAppeal || "—"}
                          </td>
                          <td className="p-4 align-top text-[11px] w-40">
                            {editingActionId === item.id ? (
                              <div className="flex flex-col gap-1">
                                <input
                                  type="text"
                                  value={editingActionValue}
                                  onChange={(e) => setEditingActionValue(e.target.value)}
                                  className="w-full bg-surface border border-accent-blue text-text-main text-[11px] rounded px-2 py-1 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue outline-none"
                                  placeholder="Enter action..."
                                  autoFocus
                                  disabled={savingAction}
                                />
                                <div className="flex gap-1">
                                  <button
                                    onClick={handleSaveAction}
                                    disabled={savingAction}
                                    className="flex-1 text-[9px] px-2 py-0.5 bg-accent-blue text-white rounded hover:bg-accent-blue/90 disabled:opacity-50"
                                  >
                                    {savingAction ? '...' : 'Save'}
                                  </button>
                                  <button
                                    onClick={handleCancelEditAction}
                                    disabled={savingAction}
                                    className="flex-1 text-[9px] px-2 py-0.5 border border-border-subtle text-text-secondary rounded hover:text-white disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                className={cn(
                                  "cursor-pointer hover:bg-surface-highlight/60 rounded px-1 py-0.5 -mx-1 transition-colors",
                                  isAuthenticated ? "group-hover:ring-1 group-hover:ring-accent-blue/30" : ""
                                )}
                                onClick={() => isAuthenticated && handleEditAction(item)}
                                title={isAuthenticated ? "Click to edit" : "Sign in to edit"}
                              >
                                <span className={item.actionToTake ? "text-accent-blue" : "text-text-faint"}>
                                  {item.actionToTake || (isAuthenticated ? "Click to add..." : "—")}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="p-4 pr-6 align-middle text-center min-w-[160px]">
                            {item.aiInsight ? (
                              <p className="text-[11px] text-text-main leading-relaxed text-center whitespace-normal break-words">
                                {item.aiInsight.replace(/^[\"']|[\"']$/g, '').trim()}
                              </p>
                            ) : (
                              <span className="text-[10px] font-mono text-text-faint italic">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {reviewTotalPages > 1 && (
                  <div className="flex items-center justify-between px-6 py-4 border-t border-border-subtle bg-surface/50">
                    <span className="text-[11px] text-text-faint font-mono">
                      Page {reviewPage} of {reviewTotalPages} ({reviewItems.length} items)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setReviewPage(p => Math.max(1, p - 1))}
                        disabled={reviewPage === 1}
                        className="px-3 py-1.5 text-[11px] font-mono border border-border-subtle rounded hover:border-accent-blue hover:text-accent-blue disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        Previous
                      </button>
                      <button
                        onClick={() => setReviewPage(p => Math.min(reviewTotalPages, p + 1))}
                        disabled={reviewPage === reviewTotalPages}
                        className="px-3 py-1.5 text-[11px] font-mono border border-border-subtle rounded hover:border-accent-blue hover:text-accent-blue disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

        </div>
      ) : (
        <div className="flex-grow rounded-lg border border-border-subtle bg-surface/30 backdrop-blur-sm shadow-2xl relative flex flex-col">
          <div className="flex flex-col md:flex-row justify-between items-center p-4 gap-4 border-b border-border-subtle bg-surface/50">
            <div className="relative w-full md:w-64 group">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-faint group-focus-within:text-accent-blue transition-colors">
                search
              </span>
              <input
                className="w-full bg-surface border border-border-subtle text-text-main text-xs rounded pl-10 pr-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint transition-all outline-none"
                placeholder="Search..."
                type="text"
              />
            </div>
            {isAuthenticated && (
              <button
                onClick={() => setShowSessionModal(true)}
                className="flex items-center gap-2 px-3 py-1.5 rounded border border-accent-blue bg-accent-blue/10 hover:bg-accent-blue/20 text-[11px] text-accent-blue hover:text-white transition-colors whitespace-nowrap"
                data-testid="button-add-session"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                <span>Add Section</span>
              </button>
            )}
          </div>

          <div className="overflow-y-auto overflow-x-auto flex-1 custom-scroll">
            {sessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-8">
                <span className="material-symbols-outlined text-4xl text-text-faint mb-4">history</span>
                <p className="text-text-secondary text-sm mb-2">No session history yet</p>
                <p className="text-text-faint text-xs">Complete practice sessions to see your history here.</p>
              </div>
            ) : (
              <>
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th className="p-4 pl-6 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-32">
                        Date
                      </th>
                      <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-24">
                        Type
                      </th>
                      <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-40">
                        PrepTest / Section #
                      </th>
                      <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-28">
                        Total Qs
                      </th>
                      <th className="p-4 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] w-28">
                        Total Correct
                      </th>
                      <th className="p-4 pr-6 text-[10px] font-mono uppercase tracking-widest text-text-faint font-medium border-b border-border-subtle bg-[#0c0f16] text-right w-28">
                        Time Spent
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/30">
                    {paginatedSessions.map((session) => (
                      <tr
                        key={session.id}
                        className="group hover:bg-surface-highlight/40 transition-colors cursor-pointer"
                        data-testid={`session-${session.id}`}
                      >
                        <td className="p-4 pl-6 text-xs text-text-secondary">
                          {formatDate(session.startedAt)}
                        </td>
                        <td className="p-4 text-xs text-text-main">{session.sessionType}</td>
                        <td className="p-4 text-xs text-text-main font-mono">
                          {(session as any).prepTest && (session as any).sectionNumber
                            ? `PT ${(session as any).prepTest} / S${(session as any).sectionNumber}`
                            : "In-system"}
                        </td>
                        <td className="p-4 text-xs text-text-secondary">{session.totalQuestions}</td>
                        <td className="p-4 text-xs text-accent-green font-mono">
                          {session.correctAnswers}
                        </td>
                        <td className="p-4 pr-6 text-right text-xs text-text-secondary font-mono">
                          {formatTime(session.timeSpent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sessionTotalPages > 1 && (
                  <div className="flex items-center justify-between px-6 py-4 border-t border-border-subtle bg-surface/50">
                    <span className="text-[11px] text-text-faint font-mono">
                      Page {sessionPage} of {sessionTotalPages} ({sessions.length} sections)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setSessionPage(p => Math.max(1, p - 1))}
                        disabled={sessionPage === 1}
                        className="px-3 py-1.5 text-[11px] font-mono border border-border-subtle rounded hover:border-accent-blue hover:text-accent-blue disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        Previous
                      </button>
                      <button
                        onClick={() => setSessionPage(p => Math.min(sessionTotalPages, p + 1))}
                        disabled={sessionPage === sessionTotalPages}
                        className="px-3 py-1.5 text-[11px] font-mono border border-border-subtle rounded hover:border-accent-blue hover:text-accent-blue disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

        </div>
      )}

      {/* Manual Session Entry Modal */}
      {showSessionModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowSessionModal(false)}>
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-medium text-text-main mb-4">Add Section Entry</h3>

            <div className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Type</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setSessionForm(f => ({ ...f, sessionType: 'LR' }))}
                    className={cn(
                      "flex-1 py-2 text-sm rounded border transition-colors",
                      sessionForm.sessionType === 'LR'
                        ? "border-accent-blue bg-accent-blue/20 text-accent-blue"
                        : "border-border-subtle text-text-secondary hover:border-text-secondary"
                    )}
                  >
                    LR
                  </button>
                  <button
                    onClick={() => setSessionForm(f => ({ ...f, sessionType: 'RC' }))}
                    className={cn(
                      "flex-1 py-2 text-sm rounded border transition-colors",
                      sessionForm.sessionType === 'RC'
                        ? "border-accent-blue bg-accent-blue/20 text-accent-blue"
                        : "border-border-subtle text-text-secondary hover:border-text-secondary"
                    )}
                  >
                    RC
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">PrepTest #</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={sessionForm.prepTest}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      setSessionForm(f => ({ ...f, prepTest: val }));
                    }}
                    placeholder="e.g., 92"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-session-preptest"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Section #</label>
                  <input
                    type="number"
                    min="1"
                    max="4"
                    value={sessionForm.sectionNumber}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 0;
                      if (val <= 4) setSessionForm(f => ({ ...f, sectionNumber: e.target.value }));
                    }}
                    placeholder="e.g., 2"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-session-section"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Total Qs</label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={sessionForm.totalQuestions}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 0;
                      if (val <= 28) setSessionForm(f => ({ ...f, totalQuestions: e.target.value }));
                    }}
                    placeholder="e.g., 26"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-session-total"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Correct</label>
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={sessionForm.correctAnswers}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 0;
                      if (val <= 28) setSessionForm(f => ({ ...f, correctAnswers: e.target.value }));
                    }}
                    placeholder="e.g., 22"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-session-correct"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Time</label>
                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="99"
                      value={sessionForm.timeMinutes}
                      onChange={(e) => setSessionForm(f => ({ ...f, timeMinutes: e.target.value }))}
                      placeholder="35"
                      className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 pr-12 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                      data-testid="input-session-minutes"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-text-faint">min</span>
                  </div>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="59"
                      value={sessionForm.timeSeconds}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        if (val <= 59) setSessionForm(f => ({ ...f, timeSeconds: e.target.value }));
                      }}
                      placeholder="00"
                      className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 pr-12 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                      data-testid="input-session-seconds"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-text-faint">sec</span>
                  </div>
                </div>
              </div>
            </div>

            {submitError && (
              <p className="text-xs text-red-400 mt-2">{submitError}</p>
            )}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setShowSessionModal(false); setSubmitError(null); }}
                className="flex-1 py-2 text-sm rounded border border-border-subtle text-text-secondary hover:text-white hover:border-text-secondary transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAddSession}
                disabled={submitting || !sessionForm.prepTest || !sessionForm.sectionNumber || !sessionForm.totalQuestions}
                className="flex-1 py-2 text-sm rounded bg-accent-blue text-white hover:bg-accent-blue/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="button-save-session"
              >
                {submitting ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Review Item Modal */}
      {showReviewModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowReviewModal(false)}>
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-medium text-text-main mb-4">Add Review Item</h3>

            <div className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Type</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setReviewForm(f => ({ ...f, questionType: 'LR' }))}
                    className={cn(
                      "flex-1 py-2 text-sm rounded border transition-colors",
                      reviewForm.questionType === 'LR'
                        ? "border-accent-blue bg-accent-blue/20 text-accent-blue"
                        : "border-border-subtle text-text-secondary hover:border-text-secondary"
                    )}
                  >
                    LR
                  </button>
                  <button
                    onClick={() => setReviewForm(f => ({ ...f, questionType: 'RC' }))}
                    className={cn(
                      "flex-1 py-2 text-sm rounded border transition-colors",
                      reviewForm.questionType === 'RC'
                        ? "border-accent-blue bg-accent-blue/20 text-accent-blue"
                        : "border-border-subtle text-text-secondary hover:border-text-secondary"
                    )}
                  >
                    RC
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">PT #</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={reviewForm.prepTest}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      setReviewForm(f => ({ ...f, prepTest: val }));
                    }}
                    placeholder="92"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-review-preptest"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Sec #</label>
                  <input
                    type="number"
                    min="1"
                    max="4"
                    value={reviewForm.section}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 0;
                      if (val <= 4) setReviewForm(f => ({ ...f, section: e.target.value }));
                    }}
                    placeholder="2"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-review-section"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Q #</label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={reviewForm.questionNumber}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 0;
                      if (val <= 28) setReviewForm(f => ({ ...f, questionNumber: e.target.value }));
                    }}
                    placeholder="14"
                    className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                    data-testid="input-review-question"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Why Wrong Appealed (optional)</label>
                <textarea
                  value={reviewForm.whyWrongAppealed}
                  onChange={(e) => setReviewForm(f => ({ ...f, whyWrongAppealed: e.target.value }))}
                  placeholder="Why did the wrong answer appeal to you?"
                  rows={2}
                  className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Why Right Didn't Appeal (optional)</label>
                <textarea
                  value={reviewForm.whyRightDidntAppeal}
                  onChange={(e) => setReviewForm(f => ({ ...f, whyRightDidntAppeal: e.target.value }))}
                  placeholder="Why didn't the correct answer appeal?"
                  rows={2}
                  className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-widest text-text-faint mb-1">Action to Take (optional)</label>
                <input
                  type="text"
                  value={reviewForm.actionToTake}
                  onChange={(e) => setReviewForm(f => ({ ...f, actionToTake: e.target.value }))}
                  placeholder="What will you do differently next time?"
                  className="w-full bg-surface border border-border-subtle text-text-main text-sm rounded px-3 py-2 focus:ring-1 focus:ring-accent-blue focus:border-accent-blue placeholder-text-faint"
                  data-testid="input-review-action"
                />
              </div>
            </div>

            {submitError && (
              <p className="text-xs text-red-400 mt-2">{submitError}</p>
            )}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setShowReviewModal(false); setSubmitError(null); }}
                className="flex-1 py-2 text-sm rounded border border-border-subtle text-text-secondary hover:text-white hover:border-text-secondary transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAddReviewItem}
                disabled={submitting || !reviewForm.prepTest || !reviewForm.section || !reviewForm.questionNumber}
                className="flex-1 py-2 text-sm rounded bg-accent-blue text-white hover:bg-accent-blue/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="button-save-review"
              >
                {submitting ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
