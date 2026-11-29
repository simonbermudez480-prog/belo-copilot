import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchLiveBeloRates,
  getCapabilitiesPayload,
  runWebAssistantTurn,
  speakBuildSolText,
  transcribeBuildSolAudio,
} from "./copilot-backend.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const PORT = Number.parseInt(process.env.PORT || "10000", 10);

function loadDotEnvIfPresent() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore optional local .env error
  }
}

loadDotEnvIfPresent();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const rateBuckets = new Map();
function checkRateLimit(ip, kind, maxPerMin) {
  const now = Date.now();
  const key = `${ip}:${kind}`;
  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60_000;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return entry.count <= maxPerMin;
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload excede el tamaño máximo permitido."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", () => reject(new Error("Error leyendo la solicitud.")));
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  const pathname = urlObj.pathname;
  const ip = getClientIp(req);

  if (req.method === "GET" && pathname === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && (pathname === "/api/capabilities.json" || pathname === "/api/capabilities")) {
    return sendJson(res, 200, getCapabilitiesPayload());
  }

  if (req.method === "GET" && pathname === "/api/rates") {
    if (!checkRateLimit(ip, "rates", 60)) {
      return sendJson(res, 429, { error: "Demasiadas consultas seguidas." });
    }
    try {
      return sendJson(res, 200, await fetchLiveBeloRates());
    } catch (err) {
      return sendJson(res, 502, { error: err instanceof Error ? err.message : "Error de cotizaciones" });
    }
  }

  if (req.method === "POST" && pathname === "/api/assistant") {
    if (!checkRateLimit(ip, "assistant", 40)) {
      return sendJson(res, 429, { error: "Límite por minuto alcanzado; espera unos segundos." });
    }
    try {
      const body = await readJsonBody(req, 96 * 1024);
      const message = String(body?.message || "").trim();
      if (!message || message.length > 800) {
        return sendJson(res, 400, { error: "Mensaje vacío o demasiado largo." });
      }
      const resTurn = await runWebAssistantTurn({
        message,
        history: Array.isArray(body?.history) ? body.history : [],
        snapshot: body?.snapshot || {},
        isVoice: Boolean(body?.isVoice),
      });
      if (!resTurn) {
        return sendJson(res, 503, { ok: false, fallbackOffline: true });
      }
      return sendJson(res, 200, { ok: true, ...resTurn });
    } catch (err) {
      return sendJson(res, 400, { error: err instanceof Error ? err.message : "Error de asistente." });
    }
  }

  if (req.method === "POST" && pathname === "/api/voice/transcribe") {
    if (!checkRateLimit(ip, "voice", 15)) {
      return sendJson(res, 429, { error: "Demasiadas grabaciones por minuto." });
    }
    try {
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      const audioBase64 = String(body?.audioBase64 || "").trim();
      if (!audioBase64) return sendJson(res, 400, { error: "Audio vacío." });
      return sendJson(res, 200, await transcribeBuildSolAudio({ audioBase64, mimeType: body?.mimeType }));
    } catch (err) {
      return sendJson(res, err?.status || 500, { error: err instanceof Error ? err.message : "Error de transcripción." });
    }
  }

  if (req.method === "POST" && pathname === "/api/voice/speak") {
    if (!checkRateLimit(ip, "tts", 25)) {
      return sendJson(res, 429, { error: "Demasiadas solicitudes de voz." });
    }
    try {
      const body = await readJsonBody(req, 16 * 1024);
      const text = String(body?.text || "").trim();
      if (!text) return sendJson(res, 400, { error: "Texto vacío." });
      return sendJson(res, 200, await speakBuildSolText({ text }));
    } catch (err) {
      return sendJson(res, err?.status || 500, { error: err instanceof Error ? err.message : "Error generando audio." });
    }
  }

  const reqRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(DIST_DIR, reqRel);
  const safePath = resolved.startsWith(DIST_DIR) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : path.join(DIST_DIR, "index.html");

  const ext = path.extname(safePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
  });
  fs.createReadStream(safePath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`belo Copilot Web Demo listening on http://0.0.0.0:${PORT}`);
});
