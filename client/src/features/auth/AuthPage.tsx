import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/common/Button";
import { useAuth } from "@/contexts/AuthContext";
import { getSupabase } from "@/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

type AuthView = "login" | "signup" | "forgot";

export default function AuthPage() {
  const [view, setView] = useState<AuthView>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const navigate = useNavigate();
  const { signIn, signUp } = useAuth();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const { error } = await signIn(email, password);
      if (error) {
        setError(error.message);
      } else {
        localStorage.setItem("isAuthenticated", "true");
        navigate("/dashboard");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred during login");
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const { error } = await signUp(email, password);
      if (error) {
        setError(error.message);
      } else {
        setMessage("Check your email for a confirmation link to complete signup.");
        setView("login");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred during signup");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabaseClient = await getSupabase();
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });
      if (error) {
        setError(error.message);
      } else {
        setMessage("Check your email for a password reset link.");
        setView("login");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background font-sans text-text-main selection:bg-accent-blue/20 selection:text-accent-blue">
      <nav className="fixed top-0 w-full z-50 bg-background/90 backdrop-blur-md border-b border-border-subtle">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="flex justify-between items-center h-20">
            <Link to="/" className="flex items-center gap-4 group">
              <div className="w-6 h-6 bg-gradient-to-br from-accent-blue/80 to-accent-indigo/80 rounded flex items-center justify-center shadow-glow group-hover:scale-105 transition-transform">
                <span className="text-white font-mono font-bold text-[10px]">M</span>
              </div>
              <span className="font-mono text-[10px] tracking-[0.2em] text-text-secondary uppercase group-hover:text-white transition-colors">
                LSAT Mindframe
              </span>
            </Link>
            <Link
              to="/"
              className="text-[12px] font-mono font-medium text-text-secondary hover:text-white transition-colors uppercase tracking-wider flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[14px]">close</span> Close
            </Link>
          </div>
        </div>
      </nav>

      <main className="flex-grow flex items-center justify-center px-6 lg:px-12 w-full pt-20">
        <div className="w-full max-w-md bg-surface border border-border-subtle rounded-lg p-8 md:p-10 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-accent-blue/5 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none"></div>

          {error && (
            <div className="mb-6 p-3 bg-red-500/10 border border-red-500/20 rounded text-red-400 text-sm">
              {error}
            </div>
          )}

          {message && (
            <div className="mb-6 p-3 bg-accent-blue/10 border border-accent-blue/20 rounded text-accent-blue text-sm">
              {message}
            </div>
          )}

          {view === "login" && (
            <div className="fade-in relative z-10 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <h1 className="text-2xl font-light text-text-main mb-2 tracking-tight">Welcome Back</h1>
              <p className="text-text-secondary font-light text-sm mb-8">
                Enter your credentials to access LSAT Mindframe.
              </p>

              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Email
                  </label>
                  <input
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                    type="email"
                    placeholder="name@example.com"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setView("forgot")}
                      className="text-[10px] text-accent-blue hover:text-white transition-colors font-mono uppercase tracking-wider"
                    >
                      Forgot?
                    </button>
                  </div>
                  <input
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all"
                    type="password"
                    placeholder="••••••••"
                  />
                </div>

                <Button type="submit" className="w-full mt-2" disabled={loading}>
                  {loading ? "Logging in..." : "Log In"} 
                  {!loading && <span className="material-symbols-outlined text-[16px] ml-2">login</span>}
                </Button>
              </form>

              <div className="mt-8 text-center border-t border-border-subtle pt-6">
                <p className="text-xs text-text-secondary font-light">
                  Don't have an account?
                  <button
                    onClick={() => { setView("signup"); setError(null); setMessage(null); }}
                    className="text-accent-blue hover:text-white ml-1 font-medium transition-colors"
                  >
                    Sign Up
                  </button>
                </p>
              </div>
            </div>
          )}

          {view === "signup" && (
            <div className="fade-in relative z-10 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <h1 className="text-2xl font-light text-text-main mb-2 tracking-tight">Create Account</h1>
              <p className="text-text-secondary font-light text-sm mb-8">
                Begin your structured LSAT preparation today.
              </p>

              <form onSubmit={handleSignup} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Full Name
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                    type="text"
                    placeholder="Alex L."
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Email
                  </label>
                  <input
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                    type="email"
                    placeholder="name@example.com"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Password
                  </label>
                  <input
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all"
                    type="password"
                    placeholder="Create a strong password (min 6 chars)"
                    minLength={6}
                  />
                </div>

                <Button type="submit" className="w-full mt-2" disabled={loading}>
                  {loading ? "Creating Account..." : "Create Account"}
                  {!loading && <span className="material-symbols-outlined text-[16px] ml-2">arrow_forward</span>}
                </Button>
              </form>

              <div className="mt-8 text-center border-t border-border-subtle pt-6">
                <p className="text-xs text-text-secondary font-light">
                  Already have an account?
                  <button
                    onClick={() => { setView("login"); setError(null); setMessage(null); }}
                    className="text-accent-blue hover:text-white ml-1 font-medium transition-colors"
                  >
                    Log In
                  </button>
                </p>
              </div>
            </div>
          )}

          {view === "forgot" && (
            <div className="fade-in relative z-10 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <button
                onClick={() => { setView("login"); setError(null); setMessage(null); }}
                className="flex items-center gap-1 text-[10px] font-mono text-text-faint hover:text-white transition-colors uppercase tracking-widest mb-6"
              >
                <span className="material-symbols-outlined text-[14px]">arrow_back</span> Back
              </button>

              <h1 className="text-2xl font-light text-text-main mb-2 tracking-tight">Reset Password</h1>
              <p className="text-text-secondary font-light text-sm mb-8">
                Enter your email and we'll send you a recovery link.
              </p>

              <form onSubmit={handleForgotPassword} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Email
                  </label>
                  <input
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                    type="email"
                    placeholder="name@example.com"
                  />
                </div>

                <Button type="submit" variant="surface" className="w-full mt-2" disabled={loading}>
                  {loading ? "Sending..." : "Send Reset Link"}
                </Button>
              </form>
            </div>
          )}
        </div>
      </main>

      <footer className="py-8 text-center">
        <span className="text-[10px] font-mono text-text-faint uppercase tracking-widest">
          © 2024 LSAT Mindframe
        </span>
      </footer>
    </div>
  );
}
