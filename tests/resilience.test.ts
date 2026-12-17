import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAttemptPlan, isRetryableStatus, runShipCheckAssessment } from "../server/geminiAssess.js";
import { assessmentToMarkdown } from "../src/lib/exportMarkdown.js";

const NOTES = "Release 1.2: fix login redirect loop, add regression tests, feature-flagged rollout with rollback plan and dashboards.";

function okResponse() {
  const assessment = {
    releaseTitle: "Release 1.2",
    verdict: "GO WITH CAUTION",
    confidence: 72,
    rationale: "Small fix, flagged.",
    supportingEvidence: ["Regression tests added"],
    blockingEvidence: [],
    agentReports: {
      risk: { riskSummary: "Low", evidence: ["Flagged"], recommendation: "Ship behind flag" },
      testGap: { riskSummary: "Covered", evidence: ["Tests"], recommendation: "Monitor" },
      rollback: { riskSummary: "Easy", evidence: ["Flag off"], recommendation: "Keep flag" },
    },
    checklist: [{ priority: "P1", ownerAgent: "Risk Agent", action: "Watch dashboard" }],
  };
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(assessment) }] } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

describe("attempt plan", () => {
  it("retries primary then falls back to lighter models within budget", () => {
    const plan = buildAttemptPlan("gemini-3.5-flash");
    expect(plan.map((p) => p.model)).toEqual([
      "gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash",
    ]);
    const total = plan.reduce((s, p) => s + p.timeoutMs + p.delayBeforeMs, 0);
    expect(total).toBeLessThanOrEqual(57_000);
  });
  it("classifies retryable statuses", () => {
    expect([429, 500, 503, 504, 404].every(isRetryableStatus)).toBe(true);
    expect([400, 401, 403].some(isRetryableStatus)).toBe(false);
  });
});

describe("runShipCheckAssessment resilience", () => {
  it("recovers from a 503 via retry", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "high demand" } }), { status: 503 }))
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal("fetch", fetchMock);
    const out = await runShipCheckAssessment(NOTES);
    expect(out.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("fails over to fallback model when primary keeps 503ing", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal("fetch", fetchMock);
    const out = await runShipCheckAssessment(NOTES);
    expect(out.status).toBe(200);
    if (out.payload.ok) expect(out.payload.model).toBe("gemini-3.5-flash-lite");
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("gemini-3.5-flash-lite");
  });
  it("does not retry auth failures", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const out = await runShipCheckAssessment(NOTES);
    expect(out.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("markdown export", () => {
  it("renders verdict, agents and checklist", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse()));
    const out = await runShipCheckAssessment(NOTES);
    if (!out.payload.ok) throw new Error("expected success");
    const md = assessmentToMarkdown(out.payload.assessment, out.payload.model, out.payload.assessedAt);
    expect(md).toContain("GO WITH CAUTION");
    expect(md).toContain("72/100");
    expect(md).toContain("Watch dashboard");
    expect(md).toContain("- [ ] **P1**");
  });
});
