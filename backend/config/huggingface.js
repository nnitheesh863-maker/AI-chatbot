import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Keep existing export names so chatController.js and server.js continue working unchanged
export const HF_MODEL = (process.env.AI_MODEL || "openrouter/free").trim();
export const HF_PROVIDER = "groq+openrouter+mistral";
export const HF_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) > 0
  ? Number(process.env.AI_TIMEOUT_MS)
  : 45000;

function hasAnyValidKey(rawValue, placeholder) {
  return String(rawValue || "")
    .split(",")
    .map((k) => k.trim())
    .some((k) => k && k !== placeholder && k.length >= 16);
}

export function isOpenRouterConfigured() {
  return hasAnyValidKey(process.env.OPENROUTER_API_KEY, "your_openrouter_api_key_here");
}

export function isGroqConfigured() {
  return hasAnyValidKey(process.env.GROQ_API_KEY, "your_groq_api_key_here");
}

export function isMistralConfigured() {
  return hasAnyValidKey(process.env.MISTRAL_API_KEY, "your_mistral_api_key_here");
}

/**
 * Returns true if at least one AI inference provider key is configured.
 * Never returns or logs any key itself.
 */
export function isTokenConfigured() {
  return isOpenRouterConfigured() || isGroqConfigured() || isMistralConfigured();
}
