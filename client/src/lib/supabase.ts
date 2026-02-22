import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabaseInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient> | null = null;

async function initSupabase(): Promise<SupabaseClient> {
  if (supabaseInstance) {
    return supabaseInstance;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const response = await fetch('/api/config/supabase');
      if (!response.ok) {
        throw new Error('Failed to fetch Supabase config');
      }
      const config = await response.json();
      
      if (!config.url || !config.anonKey) {
        throw new Error('Supabase credentials not configured');
      }

      supabaseInstance = createClient(config.url, config.anonKey);
      return supabaseInstance;
    } catch (error) {
      console.error('Failed to initialize Supabase:', error);
      throw error;
    }
  })();

  return initPromise;
}

// Synchronous getter for already-initialized client (for use in hooks)
export function getSupabaseClient(): SupabaseClient | null {
  return supabaseInstance;
}

// Async initializer
export async function getSupabase(): Promise<SupabaseClient> {
  return initSupabase();
}

// For backwards compatibility - creates a lazy proxy
export const supabase = new Proxy({} as SupabaseClient, {
  get(_, prop) {
    if (!supabaseInstance) {
      throw new Error('Supabase not initialized. Call getSupabase() first.');
    }
    return (supabaseInstance as any)[prop];
  }
});
