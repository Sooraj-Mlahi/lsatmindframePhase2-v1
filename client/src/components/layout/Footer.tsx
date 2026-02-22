import { Link } from "react-router-dom";

export function Footer() {
  return (
    <footer className="border-t border-border-subtle py-12 bg-background mt-auto">
      <div className="max-w-7xl mx-auto px-6 lg:px-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-8">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-mono text-text-faint uppercase tracking-widest">
              © 2024 LSAT Mindframe
            </span>
          </div>
        </div>
        <div className="flex gap-8">
          <a
            href="#"
            className="text-[10px] font-mono text-text-faint hover:text-accent-blue uppercase tracking-widest transition-colors"
          >
            Privacy Policy
          </a>
          <a
            href="#"
            className="text-[10px] font-mono text-text-faint hover:text-accent-blue uppercase tracking-widest transition-colors"
          >
            Terms of Service
          </a>
        </div>
      </div>
    </footer>
  );
}
