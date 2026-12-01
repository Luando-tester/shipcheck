import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseModelAssessmentResponse,
  synthesizeReadinessAssessment,
  validateReleaseNotesInput,
} from "../src/lib/synthesis.js";
import { runShipCheckAssessment } from "../server/geminiAssess.js";
import { RELEASE_SAMPLES } from "../src/data/samples.js";

describe("ShipCheck orchestrator synthesis & validation", () => {
  it("synthesizes GO for a contained bugfix with clear rollback and tests", () => {
    const out = synthesizeReadinessAssessment({
      releaseTitle: "CSV Quote Escaping Fix",
      verdict: "GO",
      confidence: 88,
      rationale: "Single-file CSV escaping fix with unit tests and clean revert path.",
      supportingEvidence: ["Scoped to csvExporter.ts", "Unit tests added for edge cases"],
      blockingEvidence: [],
      agentReports: {
        risk: {
          riskSummary: "Low blast radius isolated to CSV report formatting.",
          evidence: ["Only csvExporter.ts touched"],
          recommendation: "Spot-check sample CSV download after deploy.",
        },
        testGap: {
          riskSummary: "Unit tests cover quotes and commas; stream large export check is optional.",
          evidence: ["Unit tests present"],
          recommendation: "Run export unit tests in CI.",
        },
        rollback: {
          riskSummary: "Clean git revert; no schema or state changes.",
          evidence: ["No database migration"],
          recommendation: "Keep previous build artifact ready.",
        },
      },
      checklist: [
        { priority: "P2", ownerAgent: "Risk Agent", action: "Spot-check exported CSV columns." },
        { priority: "P1", ownerAgent: "Test-Gap Agent", action: "Run csvExporter unit tests." },
      ],
    });

    expect(out.verdict).toBe("GO");
    expect(out.confidence).toBe(88);
    expect(out.checklist[0]?.priority).toBe("P1");
    expect(out.checklist[1]?.priority).toBe("P2");
  });

  it("escalates unmitigated destructive migration with no rollback to NO-GO", () => {
    const out = synthesizeReadinessAssessment({
      releaseTitle: "Billing Ledger Rewrite",
      verdict: "GO",
      confidence: 80,
      rationale: "Rewrites 45M rows in place with no rollback script.",
      supportingEvidence: ["Local smoke test run"],
      blockingEvidence: [
        "No down-migration or rollback path once ledger format changes",
        "No staging load test against production-scale data",
      ],
      agentReports: {
        risk: {
          riskSummary: "High blast radius across billing-worker and invoice-api.",
          evidence: ["45M rows in billing_ledger"],
          recommendation: "Halt inline rewrite during peak hours.",
        },
        testGap: {
          riskSummary: "Only small local seed tested; no lock/load verification.",
          evidence: ["500-row test only"],
          recommendation: "Benchmark lock duration on a full clone first.",
        },
        rollback: {
          riskSummary: "No rollback script; old workers incompatible.",
          evidence: ["No down migration"],
          recommendation: "Create reversible expand-and-contract migration.",
        },
      },
      checklist: [],
    });

    expect(out.verdict).toBe("NO-GO");
    expect(out.blockingEvidence.length).toBeGreaterThanOrEqual(2);
  });

  it("validates release note length boundaries", () => {
    expect(validateReleaseNotesInput("too short").ok).toBe(false);
    expect(validateReleaseNotesInput(RELEASE_SAMPLES[0]?.releaseNotes ?? "").ok).toBe(true);
  });
});

describe("End-to-end assessment flow with mocked Gemini HTTP response", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-env-key-not-hardcoded";
    process.env.GEMINI_MODEL = "gemini-3.5-flash";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  });

  it("sends request to gemini-3.5-flash and returns structured GO WITH CAUTION assessment", async () => {
    const mockModelJson = {
      releaseTitle: "Real-Time Webhook Delivery & Retry Engine",
      verdict: "GO WITH CAUTION",
      confidence: 74,
      rationale: "Feature flag rollback is ready, but burst load testing and DLQ alert thresholds remain pending.",
      supportingEvidence: ["Gated behind webhooks.v2.enabled feature flag", "Unit tests pass"],
      blockingEvidence: ["Dead-letter queue alert threshold not yet confirmed"],
      agentReports: {
        risk: {
          riskSummary: "Affects outbound webhook worker, integrations API, and queue consumer.",
          evidence: ["Touches 3 components + UI"],
          recommendation: "Enable flag for internal tenants first.",
        },
        testGap: {
          riskSummary: "Missing burst-load test against rate-limited webhook receivers.",
          evidence: ["Only mock receiver tested"],
          recommendation: "Run throttled endpoint test before general rollout.",
        },
        rollback: {
          riskSummary: "Feature flag disables new dispatches safely; alert threshold needs sign-off.",
          evidence: ["webhooks.v2.enabled flag present"],
          recommendation: "Set DLQ depth alert before expanding rollout.",
        },
      },
      checklist: [
        { priority: "P0", ownerAgent: "Rollback Agent", action: "Confirm DLQ depth alert threshold with on-call." },
        { priority: "P1", ownerAgent: "Test-Gap Agent", action: "Run rate-limited receiver test." },
        { priority: "P2", ownerAgent: "Risk Agent", action: "Enable webhooks.v2.enabled for canary cohort." },
      ],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(mockModelJson) }],
            },
          },
        ],
      }),
    });

    vi.stubGlobal("fetch", fetchMock);

    const sampleText = RELEASE_SAMPLES[2]?.releaseNotes ?? "";
    const outcome = await runShipCheckAssessment(sampleText);

    expect(outcome.status).toBe(200);
    expect(outcome.payload.ok).toBe(true);
    if (outcome.payload.ok) {
      expect(outcome.payload.model).toBe("gemini-3.5-flash");
      expect(outcome.payload.assessment.verdict).toBe("GO WITH CAUTION");
      expect(outcome.payload.assessment.agentReports.risk.agentName).toBe("Risk Agent");
      expect(outcome.payload.assessment.agentReports.testGap.agentName).toBe("Test-Gap Agent");
      expect(outcome.payload.assessment.agentReports.rollback.agentName).toBe("Rollback Agent");
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toContain("gemini-3.5-flash:generateContent");
    expect((calledInit.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "test-env-key-not-hardcoded",
    );
  });

  it("rejects calls when GEMINI_API_KEY is missing without fabricating a verdict", async () => {
    delete process.env.GEMINI_API_KEY;
    const outcome = await runShipCheckAssessment(RELEASE_SAMPLES[0]?.releaseNotes ?? "");
    expect(outcome.status).toBe(503);
    expect(outcome.payload.ok).toBe(false);
  });
});
