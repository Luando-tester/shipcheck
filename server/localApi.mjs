import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createServer } from "node:vite";

function loadEnvFromDisk() {
  for (const name of [".env", ".env.local"]) {
    const p = path.resolve(process.cwd(), name);
    if (!fs.existsSync(p)) continue;
    for (const rawLine of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k && !process.env[k]) {
        process.env[k] = v;
      }
    }
  }
}

loadEnvFromDisk();

const vite = await createServer({
  server: { middlewareMode: true },
  appType: "spa",
});

const { runShipCheckAssessment, resolveModelName, isApiKeyConfigured } = await vite.ssrLoadModule(
  "/server/geminiAssess.ts",
);

const port = Number(process.env.PORT) || 8787;

const server = http.createServer((req, res) => {
  vite.middlewares(req, res, async () => {
    const urlPath = (req.url || "/").split("?")[0];

    if (urlPath === "/api/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          service: "ShipCheck Release Readiness Multi-Agent",
          model: resolveModelName(),
          apiKeyConfigured: isApiKeyConfigured(),
        }),
      );
      return;
    }

    if (urlPath === "/api/assess" && req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      let bodyObj = {};
      try {
        bodyObj = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid JSON payload." }));
        return;
      }
      const outcome = await runShipCheckAssessment(bodyObj.releaseNotes);
      res.writeHead(outcome.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(outcome.payload));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[ShipCheck] Running at http://127.0.0.1:${port} (model=${resolveModelName()})`);
});
