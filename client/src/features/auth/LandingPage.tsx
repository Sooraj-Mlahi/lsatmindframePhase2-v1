import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/common/Button";
import { Footer } from "@/components/layout/Footer";

export default function LandingPage() {
  const navigate = useNavigate();

  // Clear authentication state when visiting the landing page
  // This ensures the user can test the login flow again
  useEffect(() => {
    localStorage.removeItem("isAuthenticated");
  }, []);

  const handleProtectedAction = (path: string) => {
    const isAuthenticated = localStorage.getItem("isAuthenticated") === "true";
    if (isAuthenticated) {
      navigate(path);
    } else {
      navigate("/auth/login");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background font-sans text-text-main selection:bg-accent-blue/20 selection:text-accent-blue">
      <nav className="fixed top-0 w-full z-50 bg-background/90 backdrop-blur-md border-b border-border-subtle">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="flex justify-between items-center h-20">
            <div className="flex items-center gap-4">
              <div className="w-6 h-6 bg-gradient-to-br from-accent-blue/80 to-accent-indigo/80 rounded flex items-center justify-center shadow-glow">
                <span className="text-white font-mono font-bold text-[10px]">M</span>
              </div>
              <span className="font-mono text-[10px] tracking-[0.2em] text-text-secondary uppercase">
                LSAT Mindframe
              </span>
            </div>
            <div className="flex items-center gap-6">
              <Link
                to="/auth/login"
                className="text-[12px] font-mono font-medium text-text-secondary hover:text-white transition-colors uppercase tracking-wider"
              >
                Log In
              </Link>
              <Link
                to="/auth/signup"
                className="px-5 py-2 rounded-sm bg-text-main text-background hover:bg-white transition-colors text-[12px] font-mono font-bold uppercase tracking-wider"
              >
                Sign Up
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-grow pt-32 pb-24 px-6 lg:px-12 w-full">
        <section className="max-w-5xl mx-auto mb-32 relative">
          <div className="absolute inset-0 -top-20 -z-10 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.08)_0%,transparent_70%)] w-full h-[800px] pointer-events-none"></div>
          <div className="flex flex-col items-center justify-center text-center">
            <div className="mb-8 inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-accent-blue/20 bg-accent-blue/5 backdrop-blur-sm">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-blue opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-accent-blue"></span>
              </span>
              <span className="font-mono text-[10px] text-accent-blue uppercase tracking-widest">
                Reasoning Engine Active
              </span>
            </div>
            <h1 className="text-5xl md:text-7xl lg:text-8xl leading-[1.1] font-light text-white tracking-tighter mb-8 font-sans">
              Master the Art of <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-br from-white to-text-secondary">
                Disciplined Thought.
              </span>
            </h1>
            <p className="text-lg md:text-xl text-text-secondary font-light max-w-2xl leading-relaxed mb-12">
              LSAT Mindframe provides the structure for deep improvement. Track your reasoning with our Review Tracker or
              sharpen your skills with targeted Drills.
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-6 w-full sm:w-auto">
              <Button size="lg" className="h-14 px-10" onClick={() => handleProtectedAction("/practice")}>
                Start Drill
                <span className="material-symbols-outlined text-[16px] ml-2">arrow_forward</span>
              </Button>
              <Button variant="outline" size="lg" className="h-12 px-8" onClick={() => handleProtectedAction("/review")}>
                Review Tracker
              </Button>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto mb-32">
          <div className="border-t border-border-subtle pt-20">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-6">
              <div>
                <h2 className="text-3xl font-light text-white mb-2">The Reasoning Process</h2>
                <p className="text-text-secondary font-light text-sm max-w-md">
                  Explicit articulation at every stage of the problem-solving process.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 relative">
              <div className="hidden md:block absolute top-8 left-[12%] right-[12%] h-[1px] bg-border-subtle -z-10"></div>
              
              {[
                { step: "01", title: "Prediction", desc: "Formulate a precise pre-phrase before engaging with options. Silence the noise.", icon: "visibility" },
                { step: "02", title: "Answer", desc: "Select based on match, not appeal. Eliminate trap answers through rigorous validation.", icon: "check_circle" },
                { step: "03", title: "Confidence", desc: "Rate your certainty. Calibrate your intuition against actual outcomes.", icon: "query_stats" },
                { step: "04", title: "Reflection", desc: "Analyze the gap between your logic and the truth. Document the error.", icon: "psychology_alt" },
              ].map((item, idx) => (
                <div key={idx} className="group relative">
                  <div className="bg-surface border border-border-subtle hover:border-accent-blue/30 transition-colors p-8 rounded-lg h-full flex flex-col items-center text-center z-10 relative">
                    <div className="w-16 h-16 rounded-full bg-surface-highlight border border-border-subtle flex items-center justify-center mb-6 group-hover:border-accent-blue/50 group-hover:shadow-glow transition-all">
                      <span className="material-symbols-outlined text-text-secondary group-hover:text-accent-blue transition-colors">
                        {item.icon}
                      </span>
                    </div>
                    <h3 className="font-mono text-xs text-text-main uppercase tracking-widest mb-3">
                      {item.step}. {item.title}
                    </h3>
                    <p className="text-sm text-text-secondary font-light leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="max-w-4xl mx-auto mb-20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
            <div className="flex flex-col justify-center">
              <div className="mb-4 text-accent-indigo">
                <span className="material-symbols-outlined text-[32px]">manage_search</span>
              </div>
              <h3 className="text-xl font-normal text-white mb-3">Micro-Drills, Macro Growth</h3>
              <p className="text-text-secondary font-light leading-relaxed">
                Stop burning through full practice tests. LSAT Mindframe isolates your specific logical weaknesses and
                generates targeted micro-drills to repair them instantly.
              </p>
            </div>
            <div className="flex flex-col justify-center">
              <div className="mb-4 text-accent-blue">
                <span className="material-symbols-outlined text-[32px]">analytics</span>
              </div>
              <h3 className="text-xl font-normal text-white mb-3">Data Over Feeling</h3>
              <p className="text-text-secondary font-light leading-relaxed">
                Detailed analytics track your logic consistency, camouflage detection, and timing. Move from "feeling
                good" to knowing exactly why you're right.
              </p>
            </div>
          </div>
        </section>

        <section className="max-w-3xl mx-auto text-center py-20 border-t border-border-subtle">
          <h2 className="text-3xl font-light text-white mb-6">Structure your LSAT improvement.</h2>
          <p className="text-text-secondary font-light leading-relaxed mb-8 max-w-2xl mx-auto">
            LSAT Mindframe helps you track how you think, not just what you score. Log your LSAT sessions, reflect on
            reasoning trends, and build continuity across your prep for FREE. Targeted drills are available as the next
            step.
          </p>
          <div className="flex flex-col items-center gap-4">
            <Button size="lg" className="bg-text-main text-background hover:bg-white h-12 px-10" onClick={() => handleProtectedAction("/review")}>
              Enter Review Tracker
            </Button>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
