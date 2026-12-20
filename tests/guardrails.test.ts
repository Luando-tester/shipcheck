import { describe, expect, it } from "vitest";
import { synthesizeReadinessAssessment } from "../src/lib/synthesis.js";
import { checkRateLimit, clientKeyFromHeaders } from "../server/rateLimit.js";

const baseDraft = {
  releaseTitle: "Guardrail Check",
  rationale: "Test draft.",
  agentReports: {
    risk: { riskSummary: "Risk.", evidence: ["e1"], recommendation: "Fix risk." },
    testGap: { riskSummary: "Gap.", evidence: ["e2"], recommendation: "Add tests." },
    rollback: { riskSummary: "Rollback.", evidence: ["e3"], recommendation: "Write down-migration." },
  },
};

describe("orchestrator guardrails (audit 2026-12-20)", () => {
  it("dedupes repeated evidence and checklist actions case-insensitively", () => {
    const out = synthesizeReadinessAssessment({
      ...baseDraft,
      verdict: "GO WITH CAUTION",
      confidence: 70,
      supportingEvidence: ["Flag gated", "flag gated", "Tests pass"],
      blockingEvidence: ["No alert", "NO ALERT"],
      checklist: [
        { priority: "P1", ownerAgent: "Test-Gap Agent", action: "Add load test." },
        { priority: "P1", ownerAgent: "Risk Agent", action: "add load test." },
        { priority: "P2", ownerAgent: "Risk Agent", action: "Canary first." },
      ],
    });
    expect(out.supportingEvidence).toEqual(["Flag gated", "Tests pass"]);
    expect(out.blockingEvidence).toEqual(["No alert"]);
    expect(out.checklist.map((c) => c.action)).toEqual(["Add load test.", "Canary first."]);
    expect(new Set(out.checklist.map((c) => c.id)).size).toBe(out.checklist.length);
  });

  it("guarantees a P0 action on NO-GO even if the model returns only P1/P2", () => {
    const out = synthesizeReadinessAssessment({
      ...baseDraft,
      verdict: "NO-GO",
      confidence: 90,
      supportingEvidence: [],
      blockingEvidence: ["No rollback path", "Untested migration"],
      checklist: [
        { priority: "P2", ownerAgent: "Risk Agent", action: "Document the migration." },
        { priority: "P1", ownerAgent: "Rollback Agent", action: "Write down-migration." },
      ],
    });
    expect(out.verdict).toBe("NO-GO");
    expect(out.checklist[0]?.priority).toBe("P0");
  });
});

describe("per-IP rate limit", () => {
  it("allows up to the limit then blocks with a retry delay, per key", () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 3; i++) {
      expect(checkRateLimit("203.0.113.1", t0 + i, 3, 60_000).allowed).toBe(true);
    }
    const blocked = checkRateLimit("203.0.113.1", t0 + 3, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // A different client is unaffected; the window eventually frees up.
    expect(checkRateLimit("203.0.113.2", t0 + 3, 3, 60_000).allowed).toBe(true);
    expect(checkRateLimit("203.0.113.1", t0 + 61_000, 3, 60_000).allowed).toBe(true);
  });

  it("extracts the first x-forwarded-for address", () => {
    expect(clientKeyFromHeaders({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" })).toBe("198.51.100.7");
    expect(clientKeyFromHeaders(undefined)).toBe("unknown");
  });
});
