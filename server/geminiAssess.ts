import type { AssessErrorPayload, AssessSuccessPayload } from "../src/types/shipcheck.js";
import { parseModelAssessmentResponse, validateReleaseNotesInput } from "../src/lib/synthesis.js";

export const DEFAULT_SHIPCHECK_MODEL = "gemini-3.5-flash";
const GEMINI_REQUEST_TIMEOUT_MS = 25_000;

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

  const model = resolveModelName();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_REQUEST_TIMEOUT_MS);

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: MULTI_AGENT_SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Assess this candidate release across Risk Agent, Test-Gap Agent, Rollback Agent, and Orchestrator:\n\n${checkedInput.text}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
          responseSchema: ASSESSMENT_JSON_SCHEMA,
        },
      }),
    });

    if (!resp.ok) {
      let detail = "";
      try {
        const errBody = (await resp.json()) as GeminiGenerateContentResponse;
        detail = errBody?.error?.message || "";
      } catch {
        detail = "";
      }

      if (resp.status === 401 || resp.status === 403) {
        return {
          status: resp.status,
          payload: {
            ok: false,
            error: "Gemini API authentication failed. Verify GEMINI_API_KEY in server environment variables.",
          },
        };
      }
      if (resp.status === 429) {
        return {
          status: 429,
          payload: {
            ok: false,
            error: "Gemini API quota or rate limit reached. Wait briefly and retry.",
          },
        };
      }
      if (resp.status === 404) {
        return {
          status: 404,
          payload: {
            ok: false,
            error: `Configured Gemini model "${model}" was not found or is unavailable for this API key.`,
          },
        };
      }

      return {
        status: resp.status >= 400 && resp.status < 600 ? resp.status : 502,
        payload: {
          ok: false,
          error: detail
            ? `Gemini API error (${resp.status}): ${detail}`
            : `Gemini API request failed with status ${resp.status}.`,
        },
      };
    }

    const data = (await resp.json()) as GeminiGenerateContentResponse;
    const textContent = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();

    if (!textContent) {
      return {
        status: 502,
        payload: {
          ok: false,
          error: "Gemini returned an empty response. Please try assessing again.",
        },
      };
    }

    const assessment = parseModelAssessmentResponse(textContent);

    return {
      status: 200,
      payload: {
        ok: true,
        model,
        assessedAt: new Date().toISOString(),
        assessment,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        status: 504,
        payload: {
          ok: false,
          error: "Gemini request timed out after 25 seconds. Try again or shorten the release notes.",
        },
      };
    }
    const message =
      err instanceof Error &&
      (err.message.startsWith("Gemini returned") || err.message.startsWith("Please provide"))
        ? err.message
        : "Unable to reach the Gemini API service right now.";

    return {
      status: 502,
      payload: { ok: false, error: message },
    };
  } finally {
    clearTimeout(timer);
  }
}
