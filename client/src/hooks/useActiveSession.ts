import { useState, useEffect } from 'react';
import api from '@/lib/api';

export interface ActiveSessionInfo {
  active: boolean;
  sessionId?: string;
  sessionType?: string;
  completedQuestionCount?: number;
  completedPassageCount?: number;
}

export function useActiveSession() {
  const [activeSession, setActiveSession] = useState<ActiveSessionInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = () => {
    setLoading(true);
    api.get<ActiveSessionInfo>('/session/active')
      .then(res => setActiveSession(res.data))
      .catch(() => setActiveSession({ active: false }))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
  }, []);

  return { activeSession, loading, refresh };
}
