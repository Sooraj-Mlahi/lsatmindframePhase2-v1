import { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useSessionGuard } from "@/hooks/useSessionGuard";
import { 
  startSession, 
  getNextQuestion, 
  submitAnswer, 
  submitReflection,
  completeSession,
  abandonSession,
  type RCPassage,
  type RCQuestion,
  type Session
} from "@/lib/api";
import { storeActiveSession, clearStoredSession, updateStoredSessionCount } from "@/components/auth/ActiveSessionGuard";

type AnswerChoice = { id: string; text: string };

function normalizeAnswerChoices(choices: any): AnswerChoice[] {
  if (!choices) return [];
  if (Array.isArray(choices)) return choices;
  if (typeof choices === 'object') {
    return Object.entries(choices).map(([id, text]) => ({ id, text: text as string }));
  }
  return [];
}

export default function RCPracticeSession() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1);
  const [prediction, setPrediction] = useState("");
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [confidence, setConfidence] = useState(3);
  const [reflection1, setReflection1] = useState("");
  const [reflection2, setReflection2] = useState("");

  const [session, setSession] = useState<Session | null>(null);
  const [passage, setPassage] = useState<RCPassage | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [answerResult, setAnswerResult] = useState<{
    isCorrect: boolean;
    correctAnswer: string;
    sessionQuestionId: string;
    reflection2Target?: string;
  } | null>(null);
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [passageCount, setPassageCount] = useState(0);
  const [error, setError] = useState<{ message: string; type: 'fetch' | 'submit' | 'reflection' } | null>(null);
  const [lastSubmittedAnswer, setLastSubmittedAnswer] = useState<string | null>(null);
  const [activeVoiceField, setActiveVoiceField] = useState<'prediction' | 'reflection1' | 'reflection2' | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [totalQuestionCount, setTotalQuestionCount] = useState(0);
  const [showEndPopup, setShowEndPopup] = useState(false);
  const [showSubmitPopup, setShowSubmitPopup] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  
  const [completedPassageCount, setCompletedPassageCount] = useState(0);
  const MIN_PASSAGES_FOR_ANALYSIS = 3;
  const blocker = useSessionGuard(!!session && !loading, isFinishing);

  const step3Ref = useRef<HTMLDivElement>(null);
  
  const countWords = (text: string) => text.trim().split(/\s+/).filter(w => w.length > 0).length;
  const MIN_WORDS = 7;
  const step4Ref = useRef<HTMLDivElement>(null);
  const step5Ref = useRef<HTMLDivElement>(null);
  const activeVoiceFieldRef = useRef<'prediction' | 'reflection1' | 'reflection2' | null>(null);

  useEffect(() => {
    activeVoiceFieldRef.current = activeVoiceField;
  }, [activeVoiceField]);

  const handleVoiceResult = useCallback((transcript: string) => {
    // Ignore results if recognition is not actively listening or no active field
    const field = activeVoiceFieldRef.current;
    if (!isListeningRefLocal.current || !field) return;

    if (field === 'prediction') {
      setPrediction(prev => prev + (prev ? ' ' : '') + transcript);
    } else if (field === 'reflection1') {
      setReflection1(prev => prev + (prev ? ' ' : '') + transcript);
    } else if (field === 'reflection2') {
      setReflection2(prev => prev + (prev ? ' ' : '') + transcript);
    }
    setVoiceError(null);
  }, []);

  const handleVoiceError = useCallback((error: string) => {
    // Only clear activeVoiceField for critical errors, not for no-speech/aborted
    if (error === 'not-allowed') {
      setActiveVoiceField(null);
      activeVoiceFieldRef.current = null;
      setVoiceError('Microphone access denied. Please allow microphone access in your browser.');
      setTimeout(() => setVoiceError(null), 3000);
    } else if (error !== 'no-speech' && error !== 'aborted') {
      setActiveVoiceField(null);
      activeVoiceFieldRef.current = null;
      setVoiceError('Voice input failed. Please type instead.');
      setTimeout(() => setVoiceError(null), 3000);
    }
    // For no-speech and aborted, the hook will auto-restart - don't show error or clear field
  }, []);

  // Local ref to track listening state synchronously inside the onResult handler
  const isListeningRefLocal = useRef(false);

  const { isListening, isSupported, stopListening, toggleListening } = useVoiceInput({
    onResult: handleVoiceResult,
    onError: handleVoiceError,
  });

  useEffect(() => {
    isListeningRefLocal.current = isListening;
  }, [isListening]);

  const handleMicClick = (field: 'prediction' | 'reflection1' | 'reflection2') => {
    if (!isSupported) {
      setVoiceError('Voice input is not supported in this browser. Please type instead.');
      setTimeout(() => setVoiceError(null), 3000);
      return;
    }
    
    if (isListening && activeVoiceField === field) {
      // clear synchronous ref immediately so in-flight results are ignored
      activeVoiceFieldRef.current = null;
      toggleListening();
      setActiveVoiceField(null);
    } else {
      setActiveVoiceField(field);
      activeVoiceFieldRef.current = field;
      toggleListening();
    }
  };

  const currentQuestion = passage?.questions?.[currentQuestionIndex];

  useEffect(() => {
    const initSession = async () => {
      try {
        setError(null);
        const existingSessionId = searchParams.get('sessionId');
        let currentSession: Session;
        
        const resumeCount = searchParams.get('completedCount');
        if (existingSessionId) {
          currentSession = { id: existingSessionId } as Session;
          if (resumeCount) {
            const count = parseInt(resumeCount, 10);
            if (!isNaN(count) && count > 0) {
              setPassageCount(count);
            }
          }
        } else {
          currentSession = await startSession('RC');
        }
        
        setSession(currentSession);
        storeActiveSession(currentSession.id, "RC");
        await loadNextPassage(currentSession.id);
      } catch (err) {
        console.error("Failed to start session:", err);
        setError({ message: "Failed to start session. Please try again.", type: 'fetch' });
      } finally {
        setLoading(false);
      }
    };
    
    initSession();
  }, [searchParams]);

  useEffect(() => {
    if (session) {
      updateStoredSessionCount(completedPassageCount);
    }
  }, [completedPassageCount, session]);

  const loadNextPassage = async (sessionId: string) => {
    try {
      setLoading(true);
      setError(null);
      
      // No longer auto-end after 3 passages - allow users to continue
      
      const nextQ = await getNextQuestion(sessionId);
      
      if ('completed' in nextQ) {
        handleEndSession();
        return;
      }
      
      if (nextQ.type === 'RC') {
        setPassage(nextQ as RCPassage);
        setCurrentQuestionIndex(0);
        setQuestionStartTime(Date.now());
        setPassageCount(prev => prev + 1);
        resetQuestionState();
      }
    } catch (err) {
      console.error("Failed to load passage:", err);
      setError({ message: "Failed to load passage. Please try again.", type: 'fetch' });
    } finally {
      setLoading(false);
    }
  };

  const resetQuestionState = () => {
    setStep(1);
    setPrediction("");
    setSelectedAnswer(null);
    setConfidence(3);
    setReflection1("");
    setReflection2("");
    setAnswerResult(null);
  };

  const handleRevealAnswers = () => {
    // If mic is active for prediction field, stop it programmatically
    if (isListening && activeVoiceField === 'prediction') {
      stopListening();
      setActiveVoiceField(null);
      activeVoiceFieldRef.current = null;
    }
    setStep(2);
  };

  const handleSelectAnswer = async (ans: string) => {
    if (!session || !currentQuestion) return;
    
    setSelectedAnswer(ans);
    setSubmitting(true);
    setError(null);
    
    try {
      const timeSpent = Math.round((Date.now() - questionStartTime) / 1000);
      const result = await submitAnswer({
        sessionId: session.id,
        questionId: currentQuestion.id,
        questionType: 'RC',
        prediction,
        selectedAnswer: ans,
        confidence,
        timeSpent,
      });
      
      setAnswerResult(result);
      setStep(3);
    } catch (err) {
      console.error("Failed to submit answer:", err);
      setError({ message: "Failed to submit answer. Please try again.", type: 'submit' });
      setLastSubmittedAnswer(ans);
      setSelectedAnswer(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmConfidence = () => {
    // Always proceed to reflection step, regardless of correctness
    setStep(4);
  };

  const handleNextReflection = () => {
    if (countWords(reflection1) < MIN_WORDS) {
      setValidationError(`Reflection must be at least ${MIN_WORDS} words. Currently: ${countWords(reflection1)} words.`);
      return;
    }
    setValidationError(null);

    // If mic is active for this field, stop it programmatically and clear active state
    if (isListening && activeVoiceField === 'reflection1') {
      stopListening();
      setActiveVoiceField(null);
      activeVoiceFieldRef.current = null;
    }

    setStep(5);
  };

  const handleSubmitReflection = async () => {
    if (!answerResult) return;
    
    if (countWords(reflection2) < MIN_WORDS) {
      setValidationError(`Reflection must be at least ${MIN_WORDS} words. Currently: ${countWords(reflection2)} words.`);
      return;
    }
    setValidationError(null);
    
    setSubmitting(true);
    setError(null);
    try {
      // Submit reflection - AI analysis will happen at session end
      await submitReflection({
        sessionQuestionId: answerResult.sessionQuestionId,
        whyWrongAppealed: reflection1,
        whyRightDidntAppeal: reflection2,
        actionToTake: "", // Will be generated by AI at session end
      });
      
      // Continue to next question instead of going to analyzing page
      handleNextQuestion();
    } catch (err) {
      console.error("Failed to submit reflection:", err);
      setError({ message: "Failed to submit reflection. Please try again.", type: 'reflection' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextQuestion = async () => {
    if (!session || !passage) return;
    
    setTotalQuestionCount(prev => prev + 1);
    if (currentQuestionIndex < passage.questions.length - 1) {
      setCurrentQuestionIndex(prev => prev + 1);
      setQuestionStartTime(Date.now());
      resetQuestionState();
    } else {
      // Sync count to sessionStorage BEFORE the async load so a refresh mid-transition
      // preserves the incremented passage count and resume returns correctly.
      updateStoredSessionCount(completedPassageCount + 1);
      setCompletedPassageCount(prev => prev + 1);
      await loadNextPassage(session.id);
    }
  };

  const handleEndSession = async () => {
    setIsFinishing(true);
    sessionStorage.setItem('is_submitting', 'true');
    clearStoredSession();
    if (session) {
      try {
        await completeSession(session.id);
        const sessionData = {
          sessionId: session.id,
          sessionType: 'RC',
          timestamp: Date.now(),
        };
        localStorage.setItem('sessionComplete', JSON.stringify(sessionData));
        navigate("/practice/analyzing", { state: sessionData });
        return;
      } catch (error) {
        console.error("Failed to complete session:", error);
      }
    }
    navigate('/dashboard');
  };

  useEffect(() => {
    if (step === 3 && step3Ref.current) {
      setTimeout(() => step3Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    }
    if (step === 4 && step4Ref.current) {
      setTimeout(() => step4Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    }
    if (step === 5 && step5Ref.current) {
      setTimeout(() => step5Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    }
  }, [step]);

  if (loading && !passage) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-accent-blue border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-text-secondary text-sm">Loading passage...</p>
        </div>
      </div>
    );
  }

  if (error && !passage) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <div className="text-center max-w-md">
          <span className="material-symbols-outlined text-4xl text-accent-red mb-4 block">error</span>
          <p className="text-text-main text-lg mb-2">Something went wrong</p>
          <p className="text-text-secondary text-sm mb-6">{error.message}</p>
          <button 
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-accent-blue text-background rounded text-sm font-medium hover:bg-accent-blue/90"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  function lookupChoiceText(choices: any, id: string | null) {
    if (!choices || !id) return null;
    if (Array.isArray(choices)) {
      const found = (choices as any[]).find(c => String(c.id).toUpperCase() === String(id).toUpperCase());
      return found?.text || null;
    }
    if (typeof choices === 'object') {
      return choices[id] || null;
    }
    return null;
  }

  const getReflection2Target = (): string => {
    return answerResult?.reflection2Target || '';
  };

  const isUserAnswerBestTrap = () => {
    // Check if the user's selected answer is in the bestTrapAnswers list
    if (!selectedAnswer || !currentQuestion?.bestTrapAnswers) return false;
    return currentQuestion.bestTrapAnswers.includes(selectedAnswer);
  };

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-background text-text-main font-sans">
      <nav className="w-full z-50 bg-background border-b border-border-subtle h-20 flex-shrink-0">
        <div className="max-w-[1920px] mx-auto px-6 h-full flex justify-between items-center">
          <div onClick={() => navigate('/dashboard')} className="flex items-center gap-4 group cursor-pointer">
            <div className="w-6 h-6 bg-gradient-to-br from-accent-blue/80 to-accent-indigo/80 rounded flex items-center justify-center shadow-glow group-hover:scale-105 transition-transform">
              <span className="text-white font-mono font-bold text-[10px]">M</span>
            </div>
            <span className="font-mono text-[10px] tracking-[0.2em] text-text-secondary uppercase group-hover:text-white transition-colors">LSAT Mindframe</span>
          </div>
          <div className="flex gap-4 items-center">
            <div className="flex items-center gap-2 px-3 py-1 bg-surface border border-border-subtle rounded">
              <span className="text-[10px] font-mono text-text-faint uppercase">Passage</span>
              <span className="text-xs font-mono text-text-main">{passageCount}</span>
            </div>
            <div className="flex items-center gap-2 px-3 py-1 bg-surface border border-border-subtle rounded">
              <span className="text-[10px] font-mono text-text-faint uppercase">Q</span>
              <span className="text-xs font-mono text-text-main">{currentQuestionIndex + 1} of {passage?.questions.length || 0}</span>
            </div>
            {completedPassageCount >= MIN_PASSAGES_FOR_ANALYSIS && step === 1 ? (
              <button 
                onClick={() => setShowSubmitPopup(true)}
                className="ml-4 px-4 py-2 bg-accent-blue hover:bg-accent-blue/90 text-background text-xs font-medium rounded transition-colors"
              >
                Submit Session
              </button>
            ) : (
              <button 
                onClick={() => setShowEndPopup(true)}
                className="ml-4 px-4 py-2 bg-surface border border-border-subtle hover:border-accent-red hover:text-accent-red text-text-secondary text-xs font-medium rounded transition-colors"
              >
                End Session
              </button>
            )}
          </div>
        </div>
      </nav>

      <main className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {voiceError && (
          <div className="absolute top-24 left-6 right-6 z-30 p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center gap-3">
            <span className="material-symbols-outlined text-amber-500 text-lg">mic_off</span>
            <span className="text-sm text-amber-400">{voiceError}</span>
          </div>
        )}
        {error && passage && (
          <div className="absolute top-24 left-6 right-6 z-30 p-4 bg-accent-red/10 border border-accent-red/30 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-accent-red">error</span>
              <span className="text-sm text-accent-red">{error.message}</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setError(null)}
                className="px-4 py-1.5 border border-accent-red/30 text-accent-red text-xs font-medium rounded hover:bg-accent-red/10 transition-colors"
              >
                Dismiss
              </button>
              <button
                onClick={() => {
                  setError(null);
                  if (error.type === 'submit' && lastSubmittedAnswer) {
                    handleSelectAnswer(lastSubmittedAnswer);
                  } else if (error.type === 'reflection') {
                    handleSubmitReflection();
                  } else if (session) {
                    loadNextPassage(session.id);
                  }
                }}
                className="px-4 py-1.5 bg-accent-red/20 hover:bg-accent-red/30 text-accent-red text-xs font-medium rounded transition-colors"
              >
                Retry
              </button>
            </div>
          </div>
        )}
        <section className="w-full lg:w-1/2 h-1/2 lg:h-full border-b lg:border-b-0 lg:border-r border-border-subtle flex flex-col bg-[#05070a]">
          <div className="p-4 border-b border-border-subtle bg-background/95 sticky top-0 z-10">
            <h2 className="text-xs font-mono font-bold text-text-secondary uppercase tracking-widest">
              Passage {passageCount}
            </h2>
          </div>
          <div className="flex-1 overflow-y-auto p-8 lg:p-12 custom-scroll">
            <article className="prose prose-invert prose-p:font-light prose-p:leading-8 prose-p:text-text-main/90 max-w-none">
              {passage?.passageText.split('\n').map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              )) || <p>Loading passage...</p>}
            </article>
          </div>
        </section>

        <section id="logic-panel" className="w-full lg:w-1/2 h-1/2 lg:h-full flex flex-col bg-surface/30 overflow-y-auto custom-scroll relative">
          <div className="p-4 border-b border-border-subtle flex justify-between items-center bg-background sticky top-0 z-20">
            <span className="text-[10px] font-mono uppercase tracking-widest text-text-faint">
              Question {currentQuestionIndex + 1}
            </span>
            <div className="flex gap-2">
              <button 
                onClick={() => setCurrentQuestionIndex(prev => Math.max(0, prev - 1))}
                disabled={currentQuestionIndex === 0}
                className="w-6 h-6 rounded border border-border-subtle flex items-center justify-center hover:bg-surface-highlight disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[14px] text-text-secondary">chevron_left</span>
              </button>
              <button 
                onClick={() => setCurrentQuestionIndex(prev => Math.min((passage?.questions.length || 1) - 1, prev + 1))}
                disabled={currentQuestionIndex >= (passage?.questions.length || 1) - 1}
                className="w-6 h-6 rounded border border-border-subtle flex items-center justify-center hover:bg-surface-highlight disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[14px] text-text-secondary">chevron_right</span>
              </button>
            </div>
          </div>

          <div className="p-8 lg:p-12 space-y-8 pb-32">
            <div className="text-[16px] font-medium text-text-main leading-snug">
              {currentQuestion?.questionText || "Loading question..."}
            </div>

            <div 
              className={cn(
                "bg-surface border rounded-lg p-5 shadow-glow transition-all duration-300",
                step === 1 ? "border-accent-blue/30" : "border-border-subtle opacity-50 pointer-events-none shadow-none"
              )}
            >
              <div className="flex justify-between items-center mb-3">
                <span className="font-mono text-[10px] uppercase tracking-widest text-accent-blue">Prediction</span>
                <span className="text-[10px] text-text-faint uppercase tracking-widest">Optional</span>
              </div>
              <div className="relative">
                <textarea 
                  value={prediction}
                  onChange={(e) => setPrediction(e.target.value)}
                  className="w-full bg-background border border-border-subtle rounded p-3 pr-10 text-sm h-20 resize-none focus:border-accent-blue outline-none font-light mb-3"
                  disabled={step > 1}
                  data-testid="input-prediction"
                />
                {isSupported && (
                  <button
                    type="button"
                    onClick={() => handleMicClick('prediction')}
                    className={cn(
                      "material-symbols-outlined absolute right-3 bottom-6 cursor-pointer transition-colors",
                      isListening && activeVoiceField === 'prediction'
                        ? "text-accent-red animate-pulse"
                        : "text-text-faint hover:text-accent-blue"
                    )}
                    title={isListening && activeVoiceField === 'prediction' ? "Stop Recording" : "Voice Input"}
                    disabled={step > 1}
                  >
                    mic
                  </button>
                )}
              </div>
              {step === 1 && (
                <button 
                  onClick={handleRevealAnswers} 
                  className="w-full py-2 bg-accent-blue hover:bg-accent-blue/90 text-background text-xs font-bold uppercase rounded transition-all"
                  data-testid="button-reveal-choices"
                >
                  Reveal Choices
                </button>
              )}
            </div>

            <div id="rc-answers" className="space-y-2">
              {step < 2 ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="w-full p-4 rounded border border-border-subtle bg-background/50 opacity-30"
                  >
                    <div className="h-4 w-full" />
                  </div>
                ))
              ) : (
                normalizeAnswerChoices(currentQuestion?.answerChoices).map((ans) => (
                  <button 
                    key={ans.id}
                    onClick={() => handleSelectAnswer(ans.id)}
                    disabled={submitting || !!answerResult}
                    className={cn(
                      "w-full text-left p-4 rounded border text-sm transition-all flex gap-3 group",
                      selectedAnswer === ans.id
                        ? "border-accent-blue bg-surface-highlight ring-1 ring-accent-blue"
                        : "border-border-subtle bg-background text-text-secondary hover:border-text-secondary hover:text-text-main",
                      step > 2 && selectedAnswer !== ans.id && "opacity-50"
                    )}
                  >
                    <span 
                      className={cn(
                        "font-mono font-bold", 
                        selectedAnswer === ans.id 
                          ? "text-accent-blue" 
                          : "text-text-faint group-hover:text-accent-blue"
                      )}
                    >
                      ({ans.id})
                    </span>
                    <span className="font-light">{ans.text}</span>
                  </button>
                ))
              )}
            </div>

            {step >= 3 && (
              <div 
                ref={step3Ref}
                className={cn(
                  "animate-in fade-in slide-in-from-bottom-2 bg-surface border border-border-subtle rounded-lg p-5 transition-opacity duration-300",
                  step > 3 && "opacity-50 pointer-events-none"
                )}
              >
                <span className="font-mono text-[10px] uppercase tracking-widest text-text-secondary mb-3 block">Confidence</span>
                <div className="flex justify-between text-[10px] text-text-secondary font-mono mb-2">
                  <span>1</span><span>2</span><span>3</span><span>4</span><span>5</span>
                </div>
                <input 
                  type="range" min="1" max="5" 
                  value={confidence}
                  onChange={(e) => setConfidence(parseInt(e.target.value))}
                  className="w-full h-1 bg-border-subtle rounded-lg appearance-none cursor-pointer accent-accent-blue"
                  disabled={step > 3}
                  data-testid="input-confidence"
                />
                {step === 3 && (
                  <button 
                    onClick={handleConfirmConfidence} 
                    className="mt-4 w-full py-2 bg-surface-highlight border border-border-subtle text-text-main text-xs font-bold rounded hover:bg-border-subtle transition-colors"
                    data-testid="button-confirm-confidence"
                  >
                    Confirm & Reflect
                  </button>
                )}
              </div>
            )}

            {step >= 4 && (
              <div 
                ref={step4Ref}
                className={cn(
                  "animate-in fade-in slide-in-from-bottom-2 bg-surface border border-border-subtle rounded-lg p-5 transition-opacity duration-300",
                  step > 4 && "opacity-50 pointer-events-none"
                )}
              >
                <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-indigo mb-3">Reflection 1/2</h4>
                <label className="block text-[11px] text-text-secondary mb-2">
                  Why did you choose ({selectedAnswer})?
                </label>
                <div className="relative">
                  <textarea 
                    value={reflection1}
                    onChange={(e) => setReflection1(e.target.value)}
                    placeholder="Avoid explaining why this answer choice might be imperfect or potentially wrong. Focus instead on why you believed this was the strongest choice compared to the others."
                    className="w-full bg-background border border-border-subtle rounded p-3 pr-10 text-sm h-28 resize-none focus:border-accent-indigo outline-none mb-1 font-light leading-relaxed placeholder:text-text-secondary placeholder:opacity-100"
                    disabled={step > 4}
                    data-testid="input-reflection-1"
                  />
                  {isSupported && (
                    <button
                      type="button"
                      onClick={() => handleMicClick('reflection1')}
                      className={cn(
                        "material-symbols-outlined absolute right-3 bottom-6 cursor-pointer transition-colors",
                        isListening && activeVoiceField === 'reflection1'
                          ? "text-accent-red animate-pulse"
                          : "text-text-faint hover:text-accent-indigo"
                      )}
                      title={isListening && activeVoiceField === 'reflection1' ? "Stop Recording" : "Voice Input"}
                      disabled={step > 4}
                    >
                      mic
                    </button>
                  )}
                </div>
                <p className={cn("text-[10px] font-mono mb-3", countWords(reflection1) >= MIN_WORDS ? "text-text-faint" : "text-accent-red")} data-testid="text-word-count-reflection1">
                  {countWords(reflection1)} / {MIN_WORDS} words
                </p>
                {validationError && step === 4 && (
                  <p className="text-xs text-accent-red mb-2">{validationError}</p>
                )}
                {step === 4 && (
                  <button 
                    onClick={handleNextReflection} 
                    className="w-full py-2 bg-surface-highlight border border-border-subtle text-xs font-bold rounded hover:bg-surface-highlight/80 transition-all"
                    data-testid="button-next-reflection"
                  >
                    Next
                  </button>
                )}
              </div>
            )}

            {step >= 5 && (
              <div 
                ref={step5Ref}
                className="animate-in fade-in slide-in-from-bottom-2 bg-surface border border-border-subtle rounded-lg p-5"
              >
                <h4 className="text-[10px] font-mono uppercase tracking-widest text-accent-indigo mb-3">Reflection 2/2</h4>
                <label className="block text-[11px] text-text-secondary mb-2" data-testid="label-reflection-2">
                  Why didn't you select option <span className="font-bold text-white">({getReflection2Target()})</span>?
                </label>
                <div className="relative">
                  <textarea
                    value={reflection2}
                    onChange={(e) => setReflection2(e.target.value)}
                    placeholder="Avoid explaining why this answer choice could also work. Focus on why you ultimately decided not to select it compared to the answer you chose."
                    className="w-full bg-background border border-border-subtle rounded p-3 pr-10 text-sm h-28 resize-none focus:border-accent-indigo outline-none mb-1 font-light leading-relaxed placeholder:text-text-secondary placeholder:opacity-100"
                    data-testid="input-reflection-2"
                  />
                  {isSupported && (
                    <button
                      type="button"
                      onClick={() => handleMicClick('reflection2')}
                      className={cn(
                        "material-symbols-outlined absolute right-3 bottom-6 cursor-pointer transition-colors",
                        isListening && activeVoiceField === 'reflection2'
                          ? "text-accent-red animate-pulse"
                          : "text-text-faint hover:text-accent-indigo"
                      )}
                      title={isListening && activeVoiceField === 'reflection2' ? "Stop Recording" : "Voice Input"}
                    >
                      mic
                    </button>
                  )}
                </div>
                <p className={cn("text-[10px] font-mono mb-3", countWords(reflection2) >= MIN_WORDS ? "text-text-faint" : "text-accent-red")} data-testid="text-word-count-reflection2">
                  {countWords(reflection2)} / {MIN_WORDS} words
                </p>
                {validationError && step === 5 && (
                  <p className="text-xs text-accent-red mb-2">{validationError}</p>
                )}
                <button 
                  onClick={handleSubmitReflection}
                  disabled={submitting}
                  className="w-full py-2 bg-text-main text-background hover:bg-white text-xs font-bold uppercase rounded transition-all disabled:opacity-50"
                  data-testid="button-submit-reflection"
                >
                  {submitting ? "Submitting..." : "Next Question"}
                </button>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* End Session Without Analysis Popup */}
      {showEndPopup && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowEndPopup(false)}>
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-medium text-text-main mb-3">End Session Without Results?</h3>
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              You have not reached the minimum needed to compute your REI or generate Insights. Ending now will skip scoring and pattern mining for this session.
            </p>
            <div className="flex gap-3">
              <button
                onClick={async () => {
                  setIsFinishing(true);
                  setShowEndPopup(false);
                  clearStoredSession();
                  if (session) {
                    try { await abandonSession(session.id); } catch {}
                  }
                  navigate('/dashboard');
                }}
                className="flex-1 py-2.5 border border-accent-red text-accent-red text-sm font-medium rounded hover:bg-accent-red/10 transition-colors"
              >
                End Session
              </button>
              <button
                onClick={() => setShowEndPopup(false)}
                className="flex-1 py-2.5 bg-accent-blue text-background text-sm font-medium rounded hover:bg-accent-blue/90 transition-colors"
              >
                Continue Session
              </button>
            </div>
          </div>
        </div>
      )}

      {blocker.state === "blocked" && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4">
            <h3 className="text-lg font-medium text-text-main mb-3">Leave Session?</h3>
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              You have an active practice session. Leaving now will lose your current progress on this question.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => blocker.proceed?.()}
                className="flex-1 py-2.5 border border-accent-red text-accent-red text-sm font-medium rounded hover:bg-accent-red/10 transition-colors"
                data-testid="button-confirm-leave"
              >
                Leave
              </button>
              <button
                onClick={() => blocker.reset?.()}
                className="flex-1 py-2.5 bg-accent-blue text-background text-sm font-medium rounded hover:bg-accent-blue/90 transition-colors"
                data-testid="button-cancel-leave"
              >
                Stay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Session Popup */}
      {showSubmitPopup && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowSubmitPopup(false)}>
          <div className="bg-surface border border-border-subtle rounded-lg p-6 w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-medium text-text-main mb-3">Submit or Keep Going</h3>
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              Submit to generate REI and Insights now. Continuing adds more evidence, which can improve the quality of your patterns and recommendations.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowSubmitPopup(false);
                  setSubmitting(true);
                  handleEndSession();
                }}
                disabled={submitting}
                className="flex-1 py-2.5 bg-accent-blue text-background text-sm font-medium rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit Session"}
              </button>
              <button
                onClick={() => setShowSubmitPopup(false)}
                className="flex-1 py-2.5 border border-border-subtle text-text-secondary text-sm font-medium rounded hover:border-accent-blue hover:text-accent-blue transition-colors"
              >
                Continue Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
