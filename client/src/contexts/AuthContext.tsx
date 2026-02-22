import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session, SupabaseClient, AuthChangeEvent } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { setSupabaseProjectId } from '@/lib/api';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    async function initAuth() {
      try {
        // First fetch config to get project ID
        const configResponse = await fetch('/api/config/supabase');
        const config = await configResponse.json();
        
        if (config.url) {
          // Extract project ID from URL (e.g., https://xyz.supabase.co -> xyz)
          const projectId = config.url.split('//')[1]?.split('.')[0];
          if (projectId) {
            setSupabaseProjectId(projectId);
          }
        }
        
        const client = await getSupabase();
        setSupabase(client);

        const { data: { session } } = await client.auth.getSession();
        setSession(session);
        setUser(session?.user ?? null);

        const { data: { subscription } } = client.auth.onAuthStateChange(
          async (event: AuthChangeEvent, session) => {
            setSession(session);
            setUser(session?.user ?? null);
            
            // Handle password recovery event - redirect to reset password page
            if (event === 'PASSWORD_RECOVERY') {
              window.location.href = '/auth/reset-password';
            }
          }
        );

        unsubscribe = () => subscription.unsubscribe();
      } catch (error) {
        console.error('Failed to initialize auth:', error);
      } finally {
        setLoading(false);
      }
    }

    initAuth();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const signUp = async (email: string, password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase not initialized') };
    }
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/login`,
      },
    });
    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase not initialized') };
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    console.log('Sign in result:', { data, error, hasSession: !!data?.session });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('userId');
  };

  const refreshUser = async () => {
    if (!supabase) return;
    try {
      // Fetch both fresh user and session to ensure all metadata is updated
      const [{ data: { user: freshUser } }, { data: { session: freshSession } }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.getSession(),
      ]);
      if (freshUser) {
        setUser(freshUser);
      }
      if (freshSession) {
        setSession(freshSession);
      }
    } catch (error) {
      console.error('Failed to refresh user:', error);
    }
  };

  const value = {
    user,
    session,
    loading,
    signUp,
    signIn,
    signOut,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
