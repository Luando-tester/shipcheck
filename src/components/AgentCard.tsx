import React from "react";
import type { SpecialistReport } from "../types/shipcheck.js";

type AgentCardProps = {
  report: SpecialistReport;
  accentLabel: string;
  accentBorderClass: string;
  accentBadgeClass: string;
};

export function AgentCard({
  report,
  accentLabel,
  accentBorderClass,
  accentBadgeClass,
}: AgentCardProps): React.ReactElement {
  return (
    <article className={`rounded-lg bg-white border ${accentBorderClass} p-4 flex flex-col gap-3`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">{report.agentName}</h3>
        <span className={`mono text-[11px] font-bold px-2 py-0.5 rounded border ${accentBadgeClass}`}>
          {accentLabel}
        </span>
      </div>

      <div>
        <div className="mono text-[11px] font-semibold uppercase text-slate-500">Risk</div>
        <p className="text-sm text-slate-800 mt-0.5 leading-relaxed">{report.riskSummary}</p>
      </div>

      <div>
        <div className="mono text-[11px] font-semibold uppercase text-slate-500">Evidence</div>
        <ul className="mt-1 space-y-1 text-xs sm:text-sm text-slate-700 list-disc pl-4">
          {report.evidence.map((ev, i) => (
            <li key={i}>{ev}</li>
          ))}
        </ul>
      </div>

      <div className="pt-2 border-t border-slate-100">
        <div className="mono text-[11px] font-semibold uppercase text-slate-500">Recommendation</div>
        <p className="text-xs sm:text-sm font-medium text-slate-900 mt-0.5 leading-relaxed">
          {report.recommendation}
        </p>
      </div>
    </article>
  );
}
