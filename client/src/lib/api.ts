import axios, { AxiosError } from 'axios';

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add auth token to requests
api.interceptors.request.use(
  (config) => {
    const token = getSupabaseAccessTokenInternal();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Centralized error handling
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const message = (error.response?.data as any)?.error || error.message || 'An error occurred';
    console.error('API Error:', message, error.response?.status);
    return Promise.reject(new Error(message));
  }
);

// Internal function to get access token (defined before interceptor uses it)
function getSupabaseAccessTokenInternal(): string | null {
  if (!supabaseProjectId) return null;

  try {
    const supabaseAuth = localStorage.getItem(`sb-${supabaseProjectId}-auth-token`);
    if (supabaseAuth) {
      const parsed = JSON.parse(supabaseAuth);
      return parsed?.access_token || null;
    }
  } catch (e) {
    // Silently fail
  }
  return null;
}

// Cached Supabase project ID for auth token lookup
let supabaseProjectId: string | null = null;

// Set the Supabase project ID (called from auth context after config is loaded)
export const setSupabaseProjectId = (projectId: string) => {
  supabaseProjectId = projectId;
};

// Get current user ID from Supabase auth or localStorage fallback
export const getCurrentUserId = (): string => {
  // First try to get from Supabase session stored in localStorage
  if (supabaseProjectId) {
    try {
      const supabaseAuth = localStorage.getItem(`sb-${supabaseProjectId}-auth-token`);
      if (supabaseAuth) {
        const parsed = JSON.parse(supabaseAuth);
        if (parsed?.user?.id) {
          return parsed.user.id;
        }
      }
    } catch (e) {
      console.warn('Could not parse Supabase auth token');
    }
  }

  // Fallback to localStorage userId for backwards compatibility
  let userId = localStorage.getItem('userId');
  if (!userId) {
    userId = crypto.randomUUID();
    localStorage.setItem('userId', userId);
  }
  return userId;
};

// Get the Supabase access token for authenticated API calls
export const getSupabaseAccessToken = (): string | null => {
  if (!supabaseProjectId) return null;

  try {
    const supabaseAuth = localStorage.getItem(`sb-${supabaseProjectId}-auth-token`);
    if (supabaseAuth) {
      const parsed = JSON.parse(supabaseAuth);
      return parsed?.access_token || null;
    }
  } catch (e) {
    console.warn('Could not get Supabase access token');
  }
  return null;
};

// ==================== Session APIs ====================

export interface StartSessionRequest {
  userId: string;
  sessionType: 'LR' | 'RC';
}

export interface Session {
  id: string;
  userId: string;
  sessionType: 'LR' | 'RC';
  status: 'in_progress' | 'completed' | 'abandoned';
  totalQuestions: number;
  correctAnswers: number;
  timeSpent: number;
  startedAt: string;
  createdAt?: string;
  completedAt?: string;
  resumed?: boolean;
}

export const startSession = async (sessionType: 'LR' | 'RC', forceNew = false): Promise<Session> => {
  const userId = getCurrentUserId();
  const response = await api.post('/session/start', { userId, sessionType, forceNew });
  return response.data;
};

export const abandonSession = async (sessionId: string): Promise<void> => {
  await api.post(`/session/${sessionId}/abandon`);
};

export interface LRQuestion {
  id: string;
  questionText: string;
  stimulus: string;
  questionType: string;
  prepTest: string;
  section: number;
  questionNumber: number;
  answerChoices: Array<{ id: string; text: string }>;
  correctAnswer: string;
  difficulty: string;
  bestTrapAnswers?: string[];
  type: 'LR';
}

export interface RCPassage {
  id: string;
  passageText: string;
  passageType: string;
  prepTest: string;
  section: number;
  questions: RCQuestion[];
  type: 'RC';
}

export interface RCQuestion {
  id: string;
  passageId: string;
  questionText: string;
  questionNumber: number;
  answerChoices: Array<{ id: string; text: string }>;
  correctAnswer: string;
  questionType: string;
  bestTrapAnswers?: string[];
}

export const getNextQuestion = async (sessionId: string): Promise<LRQuestion | RCPassage | { completed: true; message: string }> => {
  const response = await api.get(`/session/${sessionId}/next`);
  return response.data;
};

export interface SubmitAnswerRequest {
  sessionId: string;
  questionId: string;
  questionType: 'LR' | 'RC';
  prediction?: string;
  selectedAnswer: string;
  confidence: number;
  timeSpent: number;
}

export interface SubmitAnswerResponse {
  sessionQuestionId: string;
  isCorrect: boolean;
  correctAnswer: string;
}

export const submitAnswer = async (data: SubmitAnswerRequest): Promise<SubmitAnswerResponse> => {
  const response = await api.post('/session/submit-answer', data);
  return response.data;
};

export interface SubmitReflectionRequest {
  sessionQuestionId: string;
  whyWrongAppealed: string;
  whyRightDidntAppeal?: string;
  actionToTake: string;
}

export interface SessionQuestion {
  id: string;
  sessionId: string;
  lrQuestionId?: string;
  rcQuestionId?: string;
  questionType: 'LR' | 'RC';
  prediction?: string;
  selectedAnswer?: string;
  confidence?: number;
  timeSpent: number;
  isCorrect: boolean;
  whyWrongAppealed?: string;
  whyRightDidntAppeal?: string;
  actionToTake?: string;
  aiInsight?: string;
  errorTag?: string;
  createdAt: string;
}

export const submitReflection = async (data: SubmitReflectionRequest): Promise<SessionQuestion> => {
  const response = await api.post('/session/submit-reflection', data);
  return response.data;
};

export const completeSession = async (sessionId: string): Promise<Session> => {
  const response = await api.post(`/session/${sessionId}/complete`);
  return response.data;
};

export interface AnalysisResult {
  questionId: string;
  aiInsight: string;
  errorTag: string;
  actionToTake: string;
  status: 'analyzed' | 'skipped_no_reflection' | 'already_analyzed';
}

export interface AnalyzeSessionResponse {
  sessionId: string;
  totalIncorrect: number;
  questionsAnalyzed: number;
  skippedNoReflection: number;
  alreadyAnalyzed: number;
  results: AnalysisResult[];
}

export const analyzeSession = async (sessionId: string): Promise<AnalyzeSessionResponse> => {
  const response = await api.post(`/session/${sessionId}/analyze`);
  return response.data;
};

// ==================== Dashboard APIs ====================

export interface DashboardReviewItem {
  id: string;
  userId: string;
  questionType: string;
  prepTest: string;
  section: number;
  questionNumber: number;
  whyWrongAppealed?: string;
  whyRightDidntAppeal?: string;
  actionToTake?: string;
  aiInsight?: string;
  status: string;
  createdAt: string;
}

export interface SkillMetrics {
  comprehension: number;
  strategicSkills: number;
  decisionSkills: number;
  reasoningDiscipline: number;
  confidenceCalibration: number;
}

export interface DashboardMetrics {
  rei: number | null;
  reiPending: boolean;
  sectionType: string | null;
  globalAccuracy: number;
  lrAccuracy: number;
  rcAccuracy: number;
  recentSessions: Session[];
  recentReviewItems: DashboardReviewItem[];
  skillMetrics: SkillMetrics;
}

export interface EligibilityStatus {
  eligible: boolean;
  message: string;
  remainingCount: number;
  totalRequired: number;
  currentCount: number;
  progressPercentage: number;
}

export const getBatchEligibility = async (batchId: string): Promise<EligibilityStatus> => {
  const response = await api.get(`/batch/${batchId}/eligibility`);
  return response.data;
};

export const getDashboardMetrics = async (): Promise<DashboardMetrics> => {
  // Backend prioritizes req.userId from auth middleware, but we send userId as fallback
  // for non-authenticated users (guests)
  const userId = getCurrentUserId();
  const response = await api.get('/dashboard/metrics', { params: { userId } });
  return response.data;
};

// ==================== Review APIs ====================

export interface ReviewItem {
  id: string;
  userId: string;
  questionType: string;
  prepTest: string;
  section: number;
  questionNumber: number;
  whyWrongAppealed?: string;
  whyRightDidntAppeal?: string;
  actionToTake?: string;
  aiInsight?: string;
  errorTag?: string;
  status: string;
  reviewedAt?: string;
  createdAt: string;
}

export const getReviewItems = async (): Promise<ReviewItem[]> => {
  const userId = getCurrentUserId();
  const response = await api.get('/review/items', { params: { userId } });
  return response.data;
};

export const getSessionHistory = async (): Promise<Session[]> => {
  const userId = getCurrentUserId();
  const response = await api.get('/review/history', { params: { userId } });
  return response.data;
};

// ==================== Manual Entry APIs ====================

export interface CreateManualSessionRequest {
  sessionType: 'LR' | 'RC';
  prepTest: string;
  sectionNumber: number;
  totalQuestions: number;
  correctAnswers: number;
  timeSpent: number;
  date?: string;
}

export const createManualSession = async (data: CreateManualSessionRequest): Promise<Session> => {
  // Don't send userId - server uses authenticated user from JWT
  const response = await api.post('/review/manual-session', data);
  return response.data;
};

export interface CreateManualReviewItemRequest {
  questionType: 'LR' | 'RC';
  prepTest: string;
  section: number;
  questionNumber: number;
  whyWrongAppealed?: string;
  whyRightDidntAppeal?: string;
  actionToTake?: string;
}

export const createManualReviewItem = async (data: CreateManualReviewItemRequest): Promise<ReviewItem> => {
  // Don't send userId - server uses authenticated user from JWT
  const response = await api.post('/review/manual-item', data);
  return response.data;
};

export const updateReviewItemAction = async (itemId: string, actionToTake: string): Promise<ReviewItem> => {
  const response = await api.put(`/review/item/${itemId}/action`, { actionToTake });
  return response.data;
};

// ==================== Subscription API ====================

export interface SubscriptionStatus {
  subscriptionTier: 'free' | 'paid';
  isPaid: boolean;
}

export const getSubscriptionStatus = async (): Promise<SubscriptionStatus> => {
  const userId = getCurrentUserId();
  const response = await api.get('/user/subscription', { params: { userId } });
  return response.data;
};

// ==================== Insights APIs ====================

export interface ErrorPattern {
  errorTag: string;
  occurrences: number;
  // Backend-determined severity (stabilizing|medium|high)
  severity?: 'stabilizing' | 'medium' | 'high';
  questionTypes: string[];
  avgConfidence: number;
  totalAttempts?: number;
  nonDefaultConfidenceCount?: number;
  source?: 'ai' | 'deterministic' | 'hybrid';
  aiInsight?: string;
  explanation?: string;
  // New merged field for UI: whyThisHappens.logicBreakdown + whyThisHappens.mindHabit
  whyThisHappens?: { logicBreakdown?: string; mindHabit?: string };
  // legacy fields (may be present for older records)
  logicPrinciple?: string;
  cognitiveBias?: string;
  lsatExploitation?: string;
  prescription?: string;
}

export interface TrapTag {
  tagId: string;
  tagName: string;
  occurrences: number;
  // Backend-determined severity (stabilizing|medium|high)
  severity?: 'stabilizing' | 'medium' | 'high';
  questionTypes: string[];
  avgConfidence: number;
  totalAttempts?: number;
  nonDefaultConfidenceCount?: number;
  matchedSignals: string[];
}

export interface BatchContext {
  batchId: string;
  batch_number: number;
  section_type: string | null;
  app_version?: string;
  stats?: { total_batch_questions: number; error_count: number };
}

export interface PatternsResponse {
  patterns: ErrorPattern[];
  trapTags: TrapTag[];
  batchContext?: BatchContext | null;
}

export const getErrorPatterns = async (): Promise<PatternsResponse> => {
  const userId = getCurrentUserId();
  const response = await api.get('/insights/patterns', { params: { userId } });
  return response.data;
};

export interface TrendData {
  date: string;
  accuracy: number;
  sessionType: string;
  questionsAttempted: number;
}

export const getPerformanceTrends = async (): Promise<TrendData[]> => {
  const userId = getCurrentUserId();
  const response = await api.get('/insights/trends', { params: { userId } });
  return response.data;
};

// Export the axios instance for direct API calls
export default api;
