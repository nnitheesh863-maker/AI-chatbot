import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.resolve(__dirname, "../.env");
dotenv.config({ path: ENV_PATH });

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getAdminPassword() {
  // On local runs, reload backend/.env so password changes take effect immediately
  if (!process.env.VERCEL) {
    dotenv.config({ path: ENV_PATH, override: true });
  }
  return (process.env.ADMIN_PASSWORD || "").trim();
}

function getSigningSecret() {
  const configured = (process.env.ADMIN_SESSION_SECRET || "").trim();
  if (configured) return configured;
  const pwd = getAdminPassword();
  return crypto.createHash("sha256").update(`jarvis-admin:${pwd || "unset"}`).digest("hex");
}

export function isAdminConfigured() {
  const pwd = getAdminPassword();
  return pwd.length >= 4 && pwd !== "change_this_admin_password";
}

export function verifyAdminPassword(candidate) {
  const expected = getAdminPassword();
  if (!expected || typeof candidate !== "string") return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Stateless HMAC-signed admin token so sessions survive Vercel cold starts
 * and multiple serverless instances without storing sessions in memory.
 */
export function issueAdminToken() {
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", exp: Date.now() + TOKEN_TTL_MS })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token) {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed?.role === "admin" && Number(parsed?.exp) > Date.now();
  } catch {
    return false;
  }
}

export function requireAdmin(req, res, next) {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      success: false,
      error: { message: "Admin access is not configured. Set ADMIN_PASSWORD in backend/.env or Vercel environment variables." },
    });
  }
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!verifyAdminToken(token)) {
    return res.status(401).json({
      success: false,
      error: { message: "Admin session expired or unauthorized. Please sign in again." },
    });
  }
  return next();
}
