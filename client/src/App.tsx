import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { PostHogProvider } from "@/contexts/PostHogProvider";
import NotFound from "@/pages/not-found";
import Layout from "@/components/layout/Layout";
import { ActiveSessionGuard } from "@/components/auth/ActiveSessionGuard";

// Features
import LandingPage from "@/features/auth/LandingPage";
import AuthPage from "@/features/auth/AuthPage";
import ResetPasswordPage from "@/features/auth/ResetPasswordPage";
import DashboardPage from "@/features/dashboard/DashboardPage";
import PracticeSetupPage from "@/features/practice/PracticeSetupPage";
import LRPracticeSession from "@/features/practice/LRPracticeSession";
import RCPracticeSession from "@/features/practice/RCPracticeSession";
import AnalyzingPage from "@/features/practice/AnalyzingPage";
import AIFeedbackPage from "@/features/practice/AIFeedbackPage";
import ReviewTrackerPage from "@/features/review/ReviewTrackerPage";
import InsightsPage from "@/features/insights/InsightsPage";
import UserProfilePage from "@/features/profile/UserProfilePage";

// Protected Route component
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-2 border-accent-blue border-t-transparent rounded-full animate-spin"></div>
          <span className="text-[11px] font-mono text-text-faint uppercase tracking-widest">Loading...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth/login" replace />;
  }

  return <>{children}</>;
}

// Protected Layout wrapper
function ProtectedLayout() {
  return (
    <ProtectedRoute>
      <ActiveSessionGuard>
        <Layout />
      </ActiveSessionGuard>
    </ProtectedRoute>
  );
}

const router = createBrowserRouter([
  // Public routes
  { path: "/", element: <LandingPage /> },
  { path: "/auth/login", element: <AuthPage /> },
  { path: "/auth/signup", element: <AuthPage /> },
  { path: "/auth/reset-password", element: <ResetPasswordPage /> },
  
  // Protected routes
  {
    path: "/",
    element: <ProtectedLayout />,
    children: [
      { path: "dashboard", element: <DashboardPage /> },
      { path: "practice", element: <PracticeSetupPage /> },
      { path: "practice/session", element: <LRPracticeSession /> },
      { path: "practice/rc-session", element: <RCPracticeSession /> },
      { path: "practice/analyzing", element: <AnalyzingPage /> },
      { path: "practice/feedback", element: <AIFeedbackPage /> },
      { path: "review", element: <ReviewTrackerPage /> },
      { path: "insights", element: <InsightsPage /> },
      { path: "profile", element: <UserProfilePage /> },
    ],
  },
  
  // 404 catch-all
  { path: "*", element: <NotFound /> },
]);

function AppRouter() {
  return (
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <PostHogProvider>
          <AppRouter />
        </PostHogProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
