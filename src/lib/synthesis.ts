import type {
  PreShipCheckItem,
  ReadinessAssessment,
  SpecialistReport,
  VerdictDecision,
} from "../types/shipcheck.js";
import { MAX_RELEASE_INPUT_CHARS, MIN_RELEASE_INPUT_CHARS } from "../types/shipcheck.js";

export type RawSpecialistDraft = {
  riskSummary?: unknown;
  evidence?: unknown;
  recommendation?: unknown;
};

export type RawOrchestratorDraft = {
  releaseTitle?: unknown;
  verdict?: unknown;
  confidence?: unknown;
  rationale?: unknown;
  supportingEvidence?: unknown;
  blockingEvidence?: unknown;
  agentReports?: {
    risk?: RawSpecialistDraft;
    testGap?: RawSpecialistDraft;
    rollback?: RawSpecialistDraft;
  };
  checklist?: unknown;
};

export function validateReleaseNotesInput(raw: unknown):
  | { ok: true; text: string }
  | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Please provide release notes as plain text." };
  }
  const trimmed = raw.trim();
  if (trimmed.length < MIN_RELEASE_INPUT_CHARS) {
    return {
      ok: false,
      error: `Release description is too short (${trimmed.length} chars). Paste at least ${MIN_RELEASE_INPUT_CHARS} characters of PR summary, changelog, or release notes.`,
    };
  }
  if (trimmed.length > MAX_RELEASE_INPUT_CHARS) {
    return {
      ok: false,
      error: `Release description exceeds ${MAX_RELEASE_INPUT_CHARS.toLocaleString("en-US")} characters. Trim before running ShipCheck.`,
    };
  }
  return { ok: true, text: trimmed };
}

function normalizeStringList(raw: unknown, maxItems: number, fallback: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    // Models sometimes repeat the same evidence across agents; dedupe
    // case-insensitively so evidence counts stay honest.
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out.length > 0 ? out : [...fallback];
}

function normalizeDecision(raw: unknown): VerdictDecision | null {
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase().replace(/[_-]+/g, " ");
  if (upper === "GO") return "GO";
  if (upper === "GO WITH CAUTION" || upper === "CAUTION") return "GO WITH CAUTION";
  if (upper === "NO GO" || upper === "NO-GO" || upper === "STOP") return "NO-GO";
  return null;
}

function normalizePriority(raw: unknown, index: number): "P0" | "P1" | "P2" {
  if (typeof raw === "string") {
    const up = raw.trim().toUpperCase();
    if (up === "P0" || up === "P1" || up === "P2") return up;
  }
  if (index === 0) return "P0";
  if (index === 1) return "P1";
  return "P2";
}

function buildSpecialistReport(
  role: "risk" | "test_gap" | "rollback",
  agentName: string,
  draft: RawSpecialistDraft | undefined,
): SpecialistReport {
  const riskSummary =
    typeof draft?.riskSummary === "string" && draft.riskSummary.trim().length > 0
      ? draft.riskSummary.replace(/\s+/g, " ").trim()
      : "No structured summary returned for this agent.";

  const evidence = normalizeStringList(draft?.evidence, 5, [
    "Derived solely from the submitted release notes text.",
  ]);

  const recommendation =
    typeof draft?.recommendation === "string" && draft.recommendation.trim().length > 0
      ? draft.recommendation.replace(/\s+/g, " ").trim()
      : "Verify details with the release owner before promoting to production.";

  return {
    role,
    agentName,
    riskSummary,
    evidence,
    recommendation,
  };
}

/**
 * Synthesizes and normalizes the three specialist agent reports (Risk, Test-Gap, Rollback)
 * into a cohesive Orchestrator readiness decision.
 */
export function synthesizeReadinessAssessment(draft: RawOrchestratorDraft): ReadinessAssessment {
  const risk = buildSpecialistReport("risk", "Risk Agent", draft.agentReports?.risk);
  const testGap = buildSpecialistReport("test_gap", "Test-Gap Agent", draft.agentReports?.testGap);
  const rollback = buildSpecialistReport("rollback", "Rollback Agent", draft.agentReports?.rollback);

  const supportingEvidence = normalizeStringList(draft.supportingEvidence, 6, []);
  const blockingEvidence = normalizeStringList(draft.blockingEvidence, 6, []);

  // Derive or validate verdict deterministically when explicit verdict is absent or contradicted
  const modelVerdict = normalizeDecision(draft.verdict);
  const combinedSignals = [
    risk.riskSummary,
    risk.recommendation,
    testGap.riskSummary,
    testGap.recommendation,
    rollback.riskSummary,
    rollback.recommendation,
    ...blockingEvidence,
  ]
    .join(" ")
    .toLowerCase();

  const hasSevereBlocker =
    blockingEvidence.length >= 2 ||
    /\b(irreversible|data loss|destructive|no rollback|untested migration|drop table|lock table|critical blocker|do not ship|halt release)\b/.test(
      combinedSignals,
    );

  const hasModerateCaution =
    blockingEvidence.length === 1 ||
    /\b(caution|missing test|coverage gap|feature flag|canary|alert|monitor|staged|partial|verify)\b/.test(
      combinedSignals,
    );

  let verdict: VerdictDecision;
  if (modelVerdict === "NO-GO" && hasSevereBlocker) {
    verdict = "NO-GO";
  } else if (hasSevereBlocker && modelVerdict !== "NO-GO") {
    verdict = blockingEvidence.length >= 2 ? "NO-GO" : "GO WITH CAUTION";
  } else if (modelVerdict) {
    verdict = modelVerdict;
  } else if (hasModerateCaution) {
    verdict = "GO WITH CAUTION";
  } else {
    verdict = "GO";
  }

  let rawConf = typeof draft.confidence === "number" && Number.isFinite(draft.confidence)
    ? Math.round(draft.confidence)
    : verdict === "GO"
      ? 82
      : verdict === "GO WITH CAUTION"
        ? 68
        : 76;
  rawConf = Math.max(0, Math.min(100, rawConf));

  // Keep confidence calibrated against blockers and supporting evidence
  if (verdict === "NO-GO" && blockingEvidence.length === 0) {
    blockingEvidence.push(
      ...testGap.evidence.slice(0, 1),
      ...rollback.evidence.slice(0, 1),
    );
  }

  const effectiveSupporting =
    supportingEvidence.length > 0
      ? supportingEvidence
      : ["Scope and change notes were parsed by Risk, Test-Gap, and Rollback agents."];

  const rationale =
    typeof draft.rationale === "string" && draft.rationale.trim().length > 0
      ? draft.rationale.replace(/\s+/g, " ").trim()
      : verdict === "GO"
        ? "Change scope is contained, test coverage is present, and rollback path is straightforward."
        : verdict === "GO WITH CAUTION"
          ? "Release can proceed carefully once flagged test gaps, guardrails, and observability checks are addressed."
          : "Unmitigated blast-radius, test, or rollback risks block a safe production release right now.";

  const priorityOrder: Record<"P0" | "P1" | "P2", number> = { P0: 0, P1: 1, P2: 2 };
  const rawChecklist = Array.isArray(draft.checklist) ? draft.checklist : [];
  const parsedChecklist: PreShipCheckItem[] = [];

  rawChecklist.forEach((item, idx) => {
    if (parsedChecklist.length >= 8) return;
    if (typeof item === "string" && item.trim()) {
      const prio = normalizePriority(undefined, idx);
      parsedChecklist.push({
        id: `chk-${parsedChecklist.length + 1}`,
        priority: prio,
        ownerAgent: prio === "P0" ? "Rollback Agent" : prio === "P1" ? "Test-Gap Agent" : "Risk Agent",
        action: item.replace(/\s+/g, " ").trim(),
      });
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const action = typeof obj.action === "string" ? obj.action.replace(/\s+/g, " ").trim() : "";
      if (!action) return;
      const prio = normalizePriority(obj.priority, idx);
      const ownerAgent =
        typeof obj.ownerAgent === "string" && obj.ownerAgent.trim()
          ? obj.ownerAgent.trim()
          : prio === "P0"
            ? "Rollback Agent"
            : prio === "P1"
              ? "Test-Gap Agent"
              : "Risk Agent";
      parsedChecklist.push({
        id: `chk-${parsedChecklist.length + 1}`,
        priority: prio,
        ownerAgent,
        action,
      });
    }
  });

  if (parsedChecklist.length === 0) {
    parsedChecklist.push(
      {
        id: "chk-1",
        priority: "P0",
        ownerAgent: "Rollback Agent",
        action: rollback.recommendation,
      },
      {
        id: "chk-2",
        priority: "P1",
        ownerAgent: "Test-Gap Agent",
        action: testGap.recommendation,
      },
      {
        id: "chk-3",
        priority: "P2",
        ownerAgent: "Risk Agent",
        action: risk.recommendation,
      },
    );
  }

  // Dedupe identical checklist actions (same text from two agents).
  const seenActions = new Set<string>();
  const dedupedChecklist = parsedChecklist.filter((item) => {
    const key = item.action.toLowerCase();
    if (seenActions.has(key)) return false;
    seenActions.add(key);
    return true;
  });
  parsedChecklist.length = 0;
  parsedChecklist.push(...dedupedChecklist);

  // A NO-GO verdict must always carry at least one P0 blocker action;
  // promote the first item if the model only returned P1/P2 items.
  if (verdict === "NO-GO" && parsedChecklist.length > 0 && !parsedChecklist.some((i) => i.priority === "P0")) {
    const first = parsedChecklist[0];
    if (first) first.priority = "P0";
  }

  parsedChecklist.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  // Re-number ids after dedupe/sort so checklist state keys stay unique.
  parsedChecklist.forEach((item, idx) => {
    item.id = `chk-${idx + 1}`;
  });

  const releaseTitle =
    typeof draft.releaseTitle === "string" && draft.releaseTitle.trim().length > 0
      ? draft.releaseTitle.replace(/\s+/g, " ").trim().slice(0, 120)
      : "Candidate Release";

  return {
    releaseTitle,
    verdict,
    confidence: rawConf,
    rationale,
    supportingEvidence: effectiveSupporting,
    blockingEvidence,
    agentReports: {
      risk,
      testGap,
      rollback,
    },
    checklist: parsedChecklist,
  };
}

export function parseModelAssessmentResponse(rawText: string): ReadinessAssessment {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("Gemini returned malformed JSON. Please run ShipCheck again.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Gemini returned an empty or non-object assessment payload.");
  }

  return synthesizeReadinessAssessment(parsed as RawOrchestratorDraft);
}
