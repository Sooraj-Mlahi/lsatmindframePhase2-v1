import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { ArrowRight, Zap } from "lucide-react";

export default function PracticeSetupPage() {
  const [sectionType, setSectionType] = useState<"LR" | "RC">("LR");
  const navigate = useNavigate();

  const handleStart = () => {
    if (sectionType === "RC") {
      navigate("/practice/rc-session");
    } else {
      navigate("/practice/session");
    }
  };

  return (
    <div className="pb-24 flex items-center justify-center min-h-[calc(100vh-200px)]">
      <div className="w-full max-w-lg">
        <header className="text-center mb-10 space-y-3">
          <h1 className="text-3xl font-light text-white tracking-tight">Diagnostic Session Setup</h1>
          <p className="text-sm text-text-secondary font-light">
             Initialize a reasoning diagnostic session designed to test and refine your reasoning calibration.
          </p>
        </header>

        <div className="bg-surface border border-border-subtle rounded-2xl overflow-hidden shadow-lg p-10 space-y-8">
            <div className="space-y-3">
              <label className="block text-[10px] font-mono text-text-secondary uppercase tracking-widest">Select Section Type</label>
              <div className="grid grid-cols-2 gap-4">
                <label className="cursor-pointer group relative">
                  <input 
                    type="radio" 
                    name="section_type" 
                    value="LR" 
                    className="sr-only" 
                    checked={sectionType === "LR"}
                    onChange={() => setSectionType("LR")}
                  />
                  <div className={cn(
                    "border rounded-lg p-4 flex flex-col items-center gap-3 transition-all",
                    sectionType === "LR" 
                      ? "border-accent-blue bg-accent-blue/5" 
                      : "border-border-subtle bg-background group-hover:border-text-secondary/50"
                  )}>
                    <div className={cn(
                      "w-3 h-3 rounded-full border transition-all",
                      sectionType === "LR"
                        ? "border-accent-blue bg-accent-blue"
                        : "border-text-faint"
                    )}></div>
                    <span className={cn(
                      "text-xs font-medium transition-colors",
                      sectionType === "LR" ? "text-white" : "text-text-secondary"
                    )}>Logical Reasoning</span>
                  </div>
                </label>
                <label className="cursor-pointer group relative">
                  <input 
                    type="radio" 
                    name="section_type" 
                    value="RC" 
                    className="sr-only" 
                    checked={sectionType === "RC"}
                    onChange={() => setSectionType("RC")}
                  />
                   <div className={cn(
                    "border rounded-lg p-4 flex flex-col items-center gap-3 transition-all",
                    sectionType === "RC" 
                      ? "border-accent-blue bg-accent-blue/5" 
                      : "border-border-subtle bg-background group-hover:border-text-secondary/50"
                  )}>
                    <div className={cn(
                      "w-3 h-3 rounded-full border transition-all",
                      sectionType === "RC"
                        ? "border-accent-blue bg-accent-blue"
                        : "border-text-faint"
                    )}></div>
                    <span className={cn(
                      "text-xs font-medium transition-colors",
                      sectionType === "RC" ? "text-white" : "text-text-secondary"
                    )}>Reading Comprehension</span>
                  </div>
                </label>
              </div>
              <p className="text-[10px] text-text-faint font-light leading-relaxed pt-1 flex items-center gap-1.5 justify-center">
                <Zap className="w-3 h-3" />
                Batch Size: 20 Questions (LR) or 3 Passages (RC)
              </p>
            </div>

            <button 
              onClick={handleStart} 
              className="w-full bg-text-main text-black px-4 py-4 rounded font-mono text-xs font-bold uppercase tracking-wider hover:bg-white transition-all shadow-glow hover:shadow-glow-strong flex items-center justify-center gap-2 group"
            >
              <span>Start Diagnostic Session</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </button>
        </div>
      </div>
    </div>
  );
}
