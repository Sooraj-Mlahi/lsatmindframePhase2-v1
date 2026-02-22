import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/common/Button";
import { getSupabase } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const handleHashChange = async () => {
      const hash = window.location.hash;
      if (hash && hash.includes('access_token')) {
        const params = new URLSearchParams(hash.substring(1));
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');
        
        if (accessToken && refreshToken) {
          const supabase = await getSupabase();
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
        }
      }
    };
    
    handleHashChange();
  }, []);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    setLoading(true);

    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.updateUser({
        password: password,
      });

      if (error) {
        setError(error.message);
      } else {
        setSuccess(true);
        setTimeout(() => {
          navigate("/auth/login");
        }, 3000);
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

          {success ? (
            <div className="fade-in relative z-10 animate-in fade-in slide-in-from-bottom-2 duration-300 text-center">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                <span className="material-symbols-outlined text-green-400 text-3xl">check_circle</span>
              </div>
              <h1 className="text-2xl font-light text-text-main mb-2 tracking-tight">Password Updated</h1>
              <p className="text-text-secondary font-light text-sm mb-6">
                Your password has been successfully reset. Redirecting to login...
              </p>
              <Link to="/auth/login">
                <Button variant="surface" className="w-full">
                  Go to Login
                </Button>
              </Link>
            </div>
          ) : (
            <div className="fade-in relative z-10 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <h1 className="text-2xl font-light text-text-main mb-2 tracking-tight">Set New Password</h1>
              <p className="text-text-secondary font-light text-sm mb-8">
                Enter your new password below.
              </p>

              <form onSubmit={handleResetPassword} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    New Password
                  </label>
                  <input
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all"
                    type="password"
                    placeholder="Enter new password (min 6 chars)"
                    minLength={6}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                    Confirm Password
                  </label>
                  <input
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all"
                    type="password"
                    placeholder="Confirm new password"
                    minLength={6}
                  />
                </div>

                <Button type="submit" className="w-full mt-2" disabled={loading}>
                  {loading ? "Updating..." : "Update Password"}
                  {!loading && <span className="material-symbols-outlined text-[16px] ml-2">lock_reset</span>}
                </Button>
              </form>

              <div className="mt-8 text-center border-t border-border-subtle pt-6">
                <p className="text-xs text-text-secondary font-light">
                  Remember your password?
                  <Link
                    to="/auth/login"
                    className="text-accent-blue hover:text-white ml-1 font-medium transition-colors"
                  >
                    Log In
                  </Link>
                </p>
              </div>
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
