import { Link } from "react-router-dom";

export interface PatternCardItem {
  label: string;
  occurrences: number;
  severity?: string;
}

function resolveSev(sev?: string) {
  if (sev === 'high')   return { label: 'HIGH',        color: 'accent-red',    icon: 'warning' };
  if (sev === 'medium') return { label: 'MEDIUM',      color: 'accent-orange', icon: 'priority_high' };
  return                       { label: 'STABILIZING', color: 'accent-green',  icon: 'trending_up' };
}

export function PatternCard({ item }: { item: PatternCardItem }) {
  const sev = resolveSev(item.severity);
  return (
    <div className="p-4 bg-surface border border-border-subtle rounded-md hover:border-text-faint/50 transition-colors">
      <div className="flex items-center gap-2 mb-2">
        <span className={`material-symbols-outlined text-[14px] text-${sev.color}`}>
          {sev.icon}
        </span>
        <span className={`text-[10px] font-mono uppercase text-${sev.color}`}>
          {sev.label}
        </span>
      </div>
      <p className="text-sm text-text-main font-light leading-relaxed mb-3 line-clamp-2">
        {item.label}
      </p>
      <Link
        to="/insights"
        className="text-[10px] font-mono text-text-secondary hover:text-white flex items-center gap-1 group"
      >
        VIEW{" "}
        <span className="material-symbols-outlined text-[11px] group-hover:translate-x-0.5 transition-transform">
          arrow_forward
        </span>
      </Link>
    </div>
  );
}
