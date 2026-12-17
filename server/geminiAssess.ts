import type { AssessErrorPayload, AssessSuccessPayload } from "../src/types/shipcheck.js";
import { parseModelAssessmentResponse, validateReleaseNotesInput } from "../src/lib/synthesis.js";

export const DEFAULT_SHIPCHECK_MODEL = "gemini-3.5-flash";
export const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash"] as const;
// Vercel Hobby functions cap at 60s: keep the whole attempt chain inside ~57s
// so a slow/overloaded primary model fails over instead of eating the budget.
const TOTAL_BUDGET_MS = 57_000;

export type AttemptPlan = { model: string; timeoutMs: number; delayBeforeMs: number };

export function buildAttemptPlan(primaryModel: string): AttemptPlan[] {
  const fallbacks = FALLBACK_MODELS.filter((m) => m !== primaryModel);
  return [
    { model: primaryModel, timeoutMs: 18_000, delayBeforeMs: 0 },
    { model: primaryModel, timeoutMs: 12_000, delayBeforeMs: 1_000 },
    ...(fallbacks[0] ? [{ model: fallbacks[0], timeoutMs: 15_000, delayBeforeMs: 500 }] : []),
    ...(fallbacks[1] ? [{ model: fallbacks[1], timeoutMs: 9_000, delayBeforeMs: 500 }] : []),
  ];
}

export function isRetryableStatus(status: number): boolean {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MULTI_AGENT_SYSTEM_INSTRUCTION = [
  "You are the ShipCheck Multi-Agent Release Readiness Engine for software engineers.",
  "Evaluate the submitted PR summary, changelog, or release notes strictly from the text provided.",
  "Never invent metrics, test counts, incident numbers, or external facts not present in the input.",
  "Run three distinct specialist analyses internally and synthesize them into one Orchestrator verdict:",
  "1. Risk Agent: evaluate blast radius, affected services/dependencies, and high-risk areas.",
  "2. Test-Gap Agent: identify untested paths or missing verification checks specific to the changes.",
  "3. Rollback Agent: evaluate rollback feasibility, safety of feature flags/migrations, and monitoring/alerting readiness.",
  "4. Orchestrator: synthesize into verdict ('GO', 'GO WITH CAUTION', or 'NO-GO'), integer confidence (0-100), plain-language rationale, supportingEvidence, blockingEvidence, and prioritized pre-ship checklist items (priority 'P0', 'P1', or 'P2', ownerAgent, action).",
].join("\n");

const ASSESSMENT_JSON_SCHEMA = {
  type: "OBJECT",
  required: [
    "releaseTitle",
    "verdict",
    "confidence",
    "rationale",
    "supportingEvidence",
    "blockingEvidence",
    "agentReports",
    "checklist",
  ],
  properties: {
    releaseTitle: { type: "STRING" },
    verdict: {
      type: "STRING",
      enum: ["GO", "GO WITH CAUTION", "NO-GO"],
    },
    confidence: { type: "INTEGER" },
    rationale: { type: "STRING" },
    supportingEvidence: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    blockingEvidence: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    agentReports: {
      type: "OBJECT",
      required: ["risk", "testGap", "rollback"],
      properties: {
        risk: {
          type: "OBJECT",
          required: ["riskSummary", "evidence", "recommendation"],
          properties: {
            riskSummary: { type: "STRING" },
            evidence: { type: "ARRAY", items: { type: "STRING" } },
            recommendation: { type: "STRING" },
          },
        },
        testGap: {
          type: "OBJECT",
          required: ["riskSummary", "evidence", "recommendation"],
          properties: {
            riskSummary: { type: "STRING" },
            evidence: { type: "ARRAY", items: { type: "STRING" } },
            recommendation: { type: "STRING" },
          },
        },
        rollback: {
          type: "OBJECT",
          required: ["riskSummary", "evidence", "recommendation"],
          properties: {
            riskSummary: { type: "STRING" },
            evidence: { type: "ARRAY", items: { type: "STRING" } },
            recommendation: { type: "STRING" },
          },
        },
      },
    },
    checklist: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["priority", "ownerAgent", "action"],
        properties: {
          priority: { type: "STRING", enum: ["P0", "P1", "P2"] },
          ownerAgent: { type: "STRING" },
          action: { type: "STRING" },
        },
      },
    },
  },
};

export function resolveModelName(): string {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  return configured || DEFAULT_SHIPCHECK_MODEL;
}

export function isApiKeyConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

type GeminiGenerateContentResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
};

export async function runShipCheckAssessment(
  rawReleaseNotes: unknown,
): Promise<{ status: number; payload: AssessSuccessPayload | AssessErrorPayload }> {
  const checkedInput = validateReleaseNotesInput(rawReleaseNotes);
  if (!checkedInput.ok) {
    return {
      status: 400,
      payload: { ok: false, error: checkedInput.error },
    };
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return {
      status: 503,
      payload: {
        ok: false,
        error:
          "GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your environment variables to run live Gemini assessments.",
      },
    };
  }

  const primaryModel = resolveModelName();
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastError = "Unable to reach the Gemini API service right now.";
  let lastStatus = 502;

  for (const attempt of buildAttemptPlan(primaryModel)) {
    const remaining = deadline - Date.now();
    if (remaining <= 2_000) break;
    if (attempt.delayBeforeMs > 0) await sleep(Math.min(attempt.delayBeforeMs, remaining));
    const timeoutMs = Math.min(attempt.timeoutMs, Math.max(1_000, deadline - Date.now()));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(attempt.model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: MULTI_AGENT_SYSTEM_INSTRUCTION }] },
            contents: [{ role: "user", parts: [{ text: `Assess this candidate release across Risk Agent, Test-Gap Agent, Rollback Agent, and Orchestrator:\n\n${checkedInput.text}` }] }],
            generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: ASSESSMENT_JSON_SCHEMA },
          }),
        },
      );
      if (!resp.ok) {
        let detail = "";
        try { detail = ((await resp.json()) as GeminiGenerateContentResponse)?.error?.message || ""; } catch { detail = ""; }
        if (resp.status === 401 || resp.status === 403) {
          return { status: resp.status, payload: { ok: false, error: "Gemini API authentication failed. Verify GEMINI_API_KEY in server environment variables." } };
        }
        lastStatus = resp.status === 429 ? 429 : resp.status >= 400 && resp.status < 600 ? resp.status : 502;
        lastError = resp.status === 429
          ? "Gemini API quota or rate limit reached. Wait briefly and retry."
          : detail ? `Gemini API error (${resp.status}): ${detail}` : `Gemini API request failed with status ${resp.status}.`;
        if (!isRetryableStatus(resp.status)) break;
        continue;
      }
      const data = (await resp.json()) as GeminiGenerateContentResponse;
      const textContent = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
      if (!textContent) { lastStatus = 502; lastError = "Gemini returned an empty response. Please try assessing again."; continue; }
      const assessment = parseModelAssessmentResponse(textContent);
      return { status: 200, payload: { ok: true, model: attempt.model, assessedAt: new Date().toISOString(), assessment } };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        lastStatus = 504;
        lastError = `Gemini (${attempt.model}) timed out; retried with backoff/fallback models. Try again or shorten the release notes.`;
        continue;
      }
      lastStatus = 502;
      lastError = err instanceof Error && (err.message.startsWith("Gemini returned") || err.message.startsWith("Please provide"))
        ? err.message : "Unable to reach the Gemini API service right now.";
      continue;
    } finally { clearTimeout(timer); }
  }
  return { status: lastStatus, payload: { ok: false, error: lastError } };
}
