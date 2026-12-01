import { runShipCheckAssessment } from "../server/geminiAssess.js";

type NodeLikeReq = {
  method?: string;
  body?: unknown;
};

type NodeLikeRes = {
  setHeader(name: string, value: string): void;
  status(code: number): NodeLikeRes;
  json(body: unknown): void;
};

export default async function handler(req: NodeLikeReq, res: NodeLikeRes): Promise<void> {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, error: "Method not allowed. Use POST /api/assess." });
    return;
  }

  let bodyObj: Record<string, unknown> = {};
  if (typeof req.body === "string") {
    try {
      bodyObj = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({ ok: false, error: "Invalid JSON body." });
      return;
    }
  } else if (req.body && typeof req.body === "object") {
    bodyObj = req.body as Record<string, unknown>;
  }

  const outcome = await runShipCheckAssessment(bodyObj.releaseNotes);
  res.status(outcome.status).json(outcome.payload);
}
