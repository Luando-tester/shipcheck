# ShipCheck — Release Readiness Multi-Agent

**ShipCheck** is a single-page web application that evaluates candidate releases (PR summaries, changelogs, or release notes) before shipping to production using **three specialized agents** plus **one orchestrator** backed by **Google Gemini (`gemini-3.5-flash`)** on the server side.

---

## Agent Flow

```mermaid
flowchart TD
    A[Release notes / PR summary] --> B[POST /api/assess]
    B --> C[Risk Agent: blast radius]
    B --> D[Test-Gap Agent: untested paths]
    B --> E[Rollback Agent: flags, migrations, monitoring]
    C --> F[Orchestrator synthesis]
    D --> F
    E --> F
    F --> G[Verdict GO / GO WITH CAUTION / NO-GO + confidence]
    G --> H[Prioritized P0/P1/P2 pre-ship checklist]
    G --> I[Copy / Download verdict as Markdown]
```

The three specialists and the orchestrator run in one structured Gemini call
(`server/geminiAssess.ts`, JSON-schema response). Resilience: per-attempt
timeouts (18s → 12s) with backoff, then automatic failover to lighter models
(`gemini-3.5-flash-lite`, then `gemini-2.5-flash`) on 429/5xx/timeout — the
whole chain is budgeted inside Vercel's 60s function limit, so an overloaded
primary model degrades gracefully instead of returning 504. The model's draft
is never shown raw: a deterministic, unit-tested synthesis layer
(`src/lib/synthesis.ts`) escalates severe blockers to NO-GO even if the model
said GO, dedupes repeated evidence/checklist items, and guarantees a P0
action on every NO-GO. A per-IP rate limit (10 assessments/minute,
`server/rateLimit.ts`) protects the shared demo quota during judging.

## Architecture (Text Diagram)

```text
+-----------------------------------------------------------------------+
| Browser (React + Vite + TypeScript + Tailwind)                        |
|  - Release notes textarea + 3 clearly labeled Sample releases         |
|  - Orchestrator Verdict card (GO / GO WITH CAUTION / NO-GO, 0-100)    |
|  - Risk Agent | Test-Gap Agent | Rollback Agent cards                 |
|  - Prioritized pre-ship checklist with checkboxes                     |
|  - localStorage history (up to 6 assessments)                         |
+-----------------------------------+-----------------------------------+
                                    |  POST /api/assess
                                    v
+-----------------------------------------------------------------------+
| Server Layer (GEMINI_API_KEY from process.env ONLY — never in client) |
|  - Vercel Serverless: api/assess.ts & api/health.ts (vercel.json)     |
|  - Local Node dev/API: server/localApi.mjs                            |
|  - Shared Engine: server/geminiAssess.ts + src/lib/synthesis.ts       |
+-----------------------------------+-----------------------------------+
                                    |  HTTPS (x-goog-api-key header)
                                    v
+-----------------------------------------------------------------------+
| Google Gemini API (model: gemini-3.5-flash)                           |
+-----------------------------------------------------------------------+
```

---

## Environment Variables

`GEMINI_API_KEY` is read exclusively on the server side and never embedded in browser bundles or committed to the repository.

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes (for live `/api/assess`) | *(none)* | Google Gemini API key read from runtime environment |
| `GEMINI_MODEL` | No | `gemini-3.5-flash` | Gemini model identifier |
| `PORT` | No | `8787` | Port used by `server/localApi.mjs` |

---

## Setup, Tests & Running Locally

```bash
npm install
npx tsc --noEmit
npm test
npm run build
```

To run the full app locally with the `/api/assess` backend:

```bash
export GEMINI_API_KEY="your_gemini_api_key_here"
export GEMINI_MODEL="gemini-3.5-flash"
npm run server
```

*(Or run `npm run dev` for the Vite frontend dev server.)*

---

## Deploying to Vercel

1. Push the project folder to a Git repository (excluding `node_modules/`, `dist/`, and `.env`).
2. Import the repository into Vercel.
3. In Vercel **Project Settings → Environment Variables**, add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL=gemini-3.5-flash`).
4. Deploy: `npm run build` outputs `dist/`, and `vercel.json` routes `/api/assess` and `/api/health` to `api/assess.ts` and `api/health.ts`.
