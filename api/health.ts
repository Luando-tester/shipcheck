import { isApiKeyConfigured, resolveModelName } from "../server/geminiAssess.js";

type NodeLikeRes = {
  status(code: number): NodeLikeRes;
  json(body: unknown): void;
};

export default function handler(_req: unknown, res: NodeLikeRes): void {
  res.status(200).json({
    ok: true,
    service: "ShipCheck Release Readiness Multi-Agent",
    model: resolveModelName(),
    apiKeyConfigured: isApiKeyConfigured(),
  });
}
