import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Keep existing export names so chatController.js and server.js continue working unchanged
export const HF_MODEL = (process.env.AI_MODEL || "openrouter/free").trim();
export const HF_PROVIDER = "openrouter";
export const HF_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) > 0
  ? Number(process.env.AI_TIMEOUT_MS)
  : 45000;

/**
 * Check whether a non-placeholder OpenRouter API key is configured.
 * Never returns or logs the key itself.
 */
export function isTokenConfigured() {
  const key = (process.env.OPENROUTER_API_KEY || "").trim();
  if (!key) return false;
  if (key === "your_openrouter_api_key_here") return false;
  return key.length >= 16;
}
