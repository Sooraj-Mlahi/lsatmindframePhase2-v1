import posthog from 'posthog-js';

let posthogInitialized = false;

export function initPostHog() {
  if (posthogInitialized) return;
  
  const apiKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY;
  const apiHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST;
  
  if (!apiKey) {
    console.warn('[PostHog] API key not configured - analytics disabled');
    return;
  }

  posthog.init(apiKey, {
    api_host: apiHost || 'https://us.i.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    capture_pageleave: true,
    autocapture: false, // Disable autocapture for privacy
    loaded: (posthog) => {
      if (import.meta.env.DEV) {
        console.log('[PostHog] Initialized successfully');
      }
    },
  });

  posthogInitialized = true;
}

export { posthog };

