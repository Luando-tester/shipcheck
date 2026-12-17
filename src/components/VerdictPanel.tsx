import React from "react";
import type { ReadinessAssessment, VerdictDecision } from "../types/shipcheck.js";
import { AgentCard } from "./AgentCard";
import { assessmentToMarkdown } from "../lib/exportMarkdown.js";

type VerdictPanelProps = {
  assessment: ReadinessAssessment;
  model: string;
  assessedAt: string;
  checkedIds: ReadonlySet<string>;
  onToggleCheck: (id: string) => void;
};

function getVerdictStyles(verdict: VerdictDecision): {
  cardClass: string;
  badgeClass: string;
  meterClass: string;
} {
  if (verdict === "GO") {
    return {
      cardClass: "border-emerald-700 bg-emerald-50/70",
      badgeClass: "bg-emerald-700 text-white border-emerald-800",
      meterClass: "bg-emerald-600",
    };
  }
  if (verdict === "NO-GO") {
    return {
      cardClass: "border-rose-700 bg-rose-50/70",
      badgeClass: "bg-rose-700 text-white border-rose-800",
      meterClass: "bg-rose-600",
    };
  }
  return {
    cardClass: "border-amber-700 bg-amber-50/70",
    badgeClass: "bg-amber-700 text-white border-amber-800",
    meterClass: "bg-amber-600",
  };
}

function getPriorityStyle(priority: "P0" | "P1" | "P2"): string {
  if (priority === "P0") return "bg-rose-100 text-rose-900 border-rose-300";
  if (priority === "P1") return "bg-amber-100 text-amber-900 border-amber-300";
  return "bg-slate-100 text-slate-800 border-slate-300";
}

export function VerdictPanel({
  assessment,
  model,
  assessedAt,
  checkedIds,
  onToggleCheck,
}: VerdictPanelProps): React.ReactElement {
  const styles = getVerdictStyles(assessment.verdict);
  const doneCount = assessment.checklist.filter((c) => checkedIds.has(c.id)).length;

  return (
    <section aria-label="ShipCheck readiness report" className="flex flex-col gap-4">
      {/* Orchestrator Verdict Card */}
      <div className={`rounded-xl border-2 p-4 sm:p-5 ${styles.cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={`mono text-xs font-extrabold px-3 py-1 rounded border ${styles.badgeClass}`}>
              {assessment.verdict}
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {assessment.releaseTitle}
            </h2>
          </div>
          <div className="mono text-xs font-bold text-slate-800">
            Confidence: {assessment.confidence}/100
          </div>
        </div>

        {/* Confidence bar */}
        <div className="w-full h-2 rounded-full bg-white/90 border border-slate-300 overflow-hidden mt-3">
          <div
            className={`h-full ${styles.meterClass}`}
            style={{ width: `${assessment.confidence}%` }}
          />
        </div>

        <p className="text-sm text-slate-800 mt-3 leading-relaxed">{assessment.rationale}</p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
          <div className="rounded-lg bg-white/90 border border-slate-200 p-3">
            <div className="mono text-[11px] font-bold uppercase text-emerald-800">
              Supporting Evidence ({assessment.supportingEvidence.length})
            </div>
            <ul className="mt-1.5 space-y-1 text-xs sm:text-sm text-slate-700 list-disc pl-4">
              {assessment.supportingEvidence.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg bg-white/90 border border-slate-200 p-3">
            <div className="mono text-[11px] font-bold uppercase text-rose-800">
              Blocking / Caution Evidence ({assessment.blockingEvidence.length})
            </div>
            {assessment.blockingEvidence.length === 0 ? (
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5">
                No blocking issues listed in the release notes.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1 text-xs sm:text-sm text-slate-700 list-disc pl-4">
                {assessment.blockingEvidence.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="mt-3 pt-2 border-t border-slate-900/10 flex flex-wrap items-center justify-between gap-2 mono text-[11px] text-slate-600">
          <span>Orchestrator synthesis · Model: {model}</span>
          <span>Assessed: {assessedAt}</span>
          <span className="flex gap-2">
            <button
              type="button"
              className="px-2.5 py-1 rounded border border-slate-400 bg-white text-slate-800 font-bold hover:bg-slate-100 cursor-pointer"
              onClick={() => void navigator.clipboard?.writeText(assessmentToMarkdown(assessment, model, assessedAt, checkedIds))}
            >
              Copy Markdown
            </button>
            <button
              type="button"
              className="px-2.5 py-1 rounded border border-slate-400 bg-white text-slate-800 font-bold hover:bg-slate-100 cursor-pointer"
              onClick={() => {
                const blob = new Blob([assessmentToMarkdown(assessment, model, assessedAt, checkedIds)], { type: "text/markdown" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "shipcheck-verdict.md";
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              Download .md
            </button>
          </span>
        </div>
      </div>

      {/* 3 Specialist Agent Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <AgentCard
          report={assessment.agentReports.risk}
          accentLabel="BLAST RADIUS"
          accentBorderClass="border-slate-300"
          accentBadgeClass="bg-slate-100 text-slate-800 border-slate-300"
        />
        <AgentCard
          report={assessment.agentReports.testGap}
          accentLabel="TEST COVERAGE"
          accentBorderClass="border-slate-300"
          accentBadgeClass="bg-amber-50 text-amber-900 border-amber-300"
        />
        <AgentCard
          report={assessment.agentReports.rollback}
          accentLabel="RECOVERY & OPS"
          accentBorderClass="border-slate-300"
          accentBadgeClass="bg-sky-50 text-sky-900 border-sky-300"
        />
      </div>

      {/* Prioritized Pre-Ship Checklist */}
      <div className="rounded-xl bg-white border border-slate-300 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">
            Prioritized Pre-Ship Checklist
          </h3>
          <span className="mono text-xs font-bold text-slate-600">
            {doneCount}/{assessment.checklist.length} done
          </span>
        </div>

        <ul className="space-y-2">
          {assessment.checklist.map((item) => {
            const checked = checkedIds.has(item.id);
            return (
              <li key={item.id}>
                <label
                  htmlFor={`shipcheck-${item.id}`}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
                    checked
                      ? "bg-slate-50 border-slate-200 text-slate-500"
                      : "bg-white border-slate-200 hover:border-slate-400 text-slate-900"
                  }`}
                >
                  <input
                    id={`shipcheck-${item.id}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleCheck(item.id)}
                    className="mt-1 h-4 w-4 accent-slate-900 cursor-pointer shrink-0"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm leading-snug">
                    <span
                      className={`mono text-[11px] font-bold px-2 py-0.5 rounded border ${getPriorityStyle(item.priority)}`}
                    >
                      {item.priority}
                    </span>
                    <span className="mono text-[11px] font-semibold text-slate-500">
                      [{item.ownerAgent}]
                    </span>
                    <span className={checked ? "line-through" : ""}>{item.action}</span>
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
