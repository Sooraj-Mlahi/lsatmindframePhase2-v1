import { ReactNode, useEffect } from 'react';
import { PostHogProvider as PHProvider } from '@posthog/react';
import { initPostHog, posthog } from '@/lib/posthog';
import { useAuth } from './AuthContext';

interface PostHogProviderProps {
  children: ReactNode;
}

export function PostHogProvider({ children }: PostHogProviderProps) {
  const { user } = useAuth();

  // Initialize PostHog on mount
  useEffect(() => {
    initPostHog();
  }, []);

  // Identify user when logged in, with pilot_cohort as Person property
  useEffect(() => {
    if (user?.id) {
      posthog.identify(user.id, {
        email: user.email,
        created_at: user.created_at,
        pilot_cohort: 'pilot_1',
      });
    } else {
      posthog.reset();
    }
  }, [user]);

  return <PHProvider client={posthog}>{children}</PHProvider>;
}

