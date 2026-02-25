import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/common/Button";
import { useAuth } from "@/contexts/AuthContext";
import { getSupabase } from "@/lib/supabase";
import api from "@/lib/api";

interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  displayName: string | null;
  targetExamDate: string | null;
  createdAt: string;
}

export default function UserProfilePage() {
  const { user, signOut, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [targetExamDate, setTargetExamDate] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    async function fetchProfile() {
      try {
        const response = await api.get("/api/profile");
        setProfile(response.data);
        setDisplayName(response.data.displayName || "");
        setTargetExamDate(response.data.targetExamDate || "");
      } catch (error) {
        console.error("Failed to fetch profile:", error);
      } finally {
        setLoading(false);
      }
    }
    fetchProfile();
  }, []);

  const handleSaveProfile = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const response = await api.put("/api/profile", {
        displayName,
        targetExamDate,
      });
      setProfile(response.data);
      
      // Sync displayName to Supabase user metadata so navbar can access it
      const supabase = await getSupabase();
      const { error: updateError } = await supabase.auth.updateUser({
        data: { display_name: displayName }
      });
      
      if (updateError) {
        console.warn("Failed to sync displayName to Supabase metadata:", updateError);
      } else {
        // Refresh the auth context to update navbar with new displayName
        await refreshUser();
      }
      
      setMessage({ type: "success", text: "Profile updated successfully" });
    } catch (error) {
      console.error("Failed to save profile:", error);
      setMessage({ type: "error", text: "Failed to save profile" });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (newPassword.length < 6) {
      setMessage({ type: "error", text: "Password must be at least 6 characters" });
      return;
    }
    
    setPasswordLoading(true);
    setMessage(null);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setMessage({ type: "error", text: error.message });
      } else {
        setMessage({ type: "success", text: "Password updated successfully" });
        setNewPassword("");
      }
    } catch (error: any) {
      setMessage({ type: "error", text: error.message || "Failed to update password" });
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await api.delete("/api/profile");
      await signOut();
      navigate("/");
    } catch (error) {
      console.error("Failed to delete account:", error);
      setMessage({ type: "error", text: "Failed to delete account. Please try again." });
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const getInitials = () => {
    if (displayName) {
      const parts = displayName.split(" ");
      return parts.map(p => p[0]).join("").toUpperCase().slice(0, 2);
    }
    if (user?.email) {
      return user.email.slice(0, 2).toUpperCase();
    }
    return "U";
  };

  if (loading) {
    return (
      <div className="flex-grow flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-2 border-accent-blue border-t-transparent rounded-full animate-spin"></div>
          <span className="text-[11px] font-mono text-text-faint uppercase tracking-widest">Loading profile...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-grow overflow-y-auto custom-scroll pb-12 pt-4">
      <div className="mb-8">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-[11px] font-mono text-text-faint hover:text-accent-blue transition-colors uppercase tracking-widest"
        >
          <span className="material-symbols-outlined text-[14px]">arrow_back</span>
          Back to Dashboard
        </Link>
      </div>

      <div className="mb-12 border-b border-border-subtle pb-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
          <div className="space-y-3">
            <h1 className="text-3xl md:text-4xl font-light text-text-main tracking-tight">User Profile</h1>
            <p className="text-text-secondary font-light text-sm max-w-3xl leading-relaxed">
              Manage your personal account settings.
            </p>
          </div>
          <button
            onClick={handleSignOut}
            className="px-4 py-2 rounded bg-surface border border-border-subtle text-text-secondary text-[11px] font-mono uppercase tracking-widest hover:text-white hover:border-accent-blue transition-all flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[16px]">logout</span>
            Sign Out
          </button>
        </div>
      </div>

      {message && (
        <div className={`mb-6 p-3 rounded text-sm ${
          message.type === "success" 
            ? "bg-accent-green/10 border border-accent-green/20 text-accent-green" 
            : "bg-red-500/10 border border-red-500/20 text-red-400"
        }`}>
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pb-12">
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-surface border border-border-subtle rounded-lg p-8">
            <div className="flex items-center gap-6 mb-10">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-accent-blue to-accent-indigo flex items-center justify-center shadow-glow-strong text-xl font-mono font-bold text-white relative">
                {getInitials()}
                <div className="absolute bottom-0 right-0 w-4 h-4 bg-background rounded-full flex items-center justify-center">
                  <div className="w-2.5 h-2.5 bg-accent-green rounded-full"></div>
                </div>
              </div>
              <div>
                <div className="text-lg font-medium text-text-main">{displayName || "Set your name"}</div>
                <div className="text-xs text-text-secondary">{user?.email || profile?.email}</div>
              </div>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); handleSaveProfile(); }} className="space-y-6">
              <div>
                <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                  Display Name
                </label>
                <input
                  className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                  Email Address
                </label>
                <input
                  className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-faint cursor-not-allowed"
                  type="email"
                  value={user?.email || profile?.email || ""}
                  disabled
                />
                <p className="text-[10px] text-text-faint mt-1">Email cannot be changed</p>
              </div>
              <div>
                <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">
                  Target Exam Date
                </label>
                <input
                  className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue focus:ring-1 focus:ring-accent-blue outline-none transition-all placeholder-text-faint"
                  type="text"
                  value={targetExamDate}
                  onChange={(e) => setTargetExamDate(e.target.value)}
                  placeholder="e.g., November 2024"
                />
              </div>
              <div className="pt-6 border-t border-border-subtle mt-8">
                <Button type="submit" className="w-full" disabled={saving}>
                  {saving ? "Saving..." : "Save Changes"}
                  {!saving && <span className="material-symbols-outlined text-[16px] ml-2">save</span>}
                </Button>
              </div>
            </form>
          </div>
          <div className="bg-surface-highlight/30 border border-border-subtle rounded-lg p-5 flex justify-between items-center">
            <span className="text-xs text-text-secondary">Plan Status</span>
            <span className="text-[10px] font-mono text-accent-green bg-accent-green/5 px-2 py-1 rounded border border-accent-green/20 tracking-widest">
              ACTIVE
            </span>
          </div>
        </div>

        <div className="lg:col-span-8 space-y-6">
          
           <div className="bg-surface border border-border-subtle rounded-lg p-8">
              <h3 className="text-sm font-medium text-text-main mb-6 flex items-center gap-2">
                 <span className="material-symbols-outlined text-text-secondary">lock</span> Security
              </h3>
              <div className="space-y-4">
                 <div>
                    <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest mb-2">New Password</label>
                    <input 
                      className="w-full bg-background border border-border-subtle rounded px-4 py-3 text-sm text-text-main focus:border-accent-blue outline-none transition-all" 
                      type="password" 
                      placeholder="Enter new password (min 6 chars)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                 </div>
                 <button 
                   onClick={handleUpdatePassword}
                   disabled={passwordLoading || !newPassword}
                   className="text-xs text-accent-blue hover:text-white transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   {passwordLoading ? "Updating..." : "Update Password"}
                 </button>
              </div>
           </div>

           <div className="bg-surface border border-border-subtle rounded-lg p-8">
              <h3 className="text-sm font-medium text-text-main mb-4 flex items-center gap-2">
                 <span className="material-symbols-outlined text-text-secondary">info</span> Account Info
              </h3>
              <div className="space-y-3 text-xs text-text-secondary">
                <div className="flex justify-between">
                  <span>User ID</span>
                  <span className="font-mono text-text-faint">{profile?.id?.slice(0, 8)}...</span>
                </div>
                {profile?.createdAt && (
                  <div className="flex justify-between">
                    <span>Member Since</span>
                    <span className="font-mono text-text-faint">
                      {new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                    </span>
                  </div>
                )}
              </div>
           </div>

           <div className="bg-surface border border-accent-red/20 rounded-lg p-8">
              <h3 className="text-sm font-medium text-accent-red mb-2 flex items-center gap-2">
                 <span className="material-symbols-outlined">warning</span> Danger Zone
              </h3>
              <p className="text-xs text-text-secondary mb-4">Once you delete your account, there is no going back. All reasoning history will be lost.</p>
              {!showDeleteConfirm ? (
                <button 
                  data-testid="button-delete-account"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="px-4 py-2 rounded bg-accent-red/10 border border-accent-red/30 text-accent-red text-[10px] font-semibold hover:bg-accent-red hover:text-white transition-all uppercase tracking-widest"
                >
                  Delete Account
                </button>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-accent-red font-medium">Are you sure? This action cannot be undone.</p>
                  <div className="flex gap-3">
                    <button
                      data-testid="button-confirm-delete"
                      onClick={handleDeleteAccount}
                      disabled={deleting}
                      className="px-4 py-2 rounded bg-accent-red text-white text-[10px] font-semibold hover:bg-accent-red/80 transition-all uppercase tracking-widest disabled:opacity-50"
                    >
                      {deleting ? "Deleting..." : "Yes, Delete My Account"}
                    </button>
                    <button
                      data-testid="button-cancel-delete"
                      onClick={() => setShowDeleteConfirm(false)}
                      disabled={deleting}
                      className="px-4 py-2 rounded bg-surface border border-border-subtle text-text-secondary text-[10px] font-semibold hover:text-text-main transition-all uppercase tracking-widest disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
           </div>

        </div>
      </div>
    </div>
  );
}
