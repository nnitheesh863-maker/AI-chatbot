import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_FALLBACK_MODEL = "nvidia/nemotron-3.5-lightning:free";
const FAST_ATTEMPT_TIMEOUT_MS = 12000;
const MAX_CONTEXT_TURNS = 16;

const JARVIS_SYSTEM_PROMPT = [
  "You are JARVIS AI, a fast, sharp, and helpful personal AI assistant.",
  "Answer immediately and clearly — no filler, no rambling, no preamble.",
  "Use short paragraphs, bullet points, and fenced code blocks with the language name when helpful.",
  "Keep explanations beginner-friendly yet accurate.",
  "If you are uncertain about a fact, say so briefly instead of guessing.",
].join(" ");

function getConfig() {
  const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
  const model = (process.env.AI_MODEL || "openrouter/free").trim();
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS) > 0 ? Number(process.env.AI_TIMEOUT_MS) : 30000;
  const appUrl = (process.env.APP_URL || "http://localhost:5000").trim();
  const appName = (process.env.APP_NAME || "JARVIS AI").trim();
  return { apiKey, model, timeoutMs, appUrl, appName };
}

function createServiceError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Strip any leaked <think>...</think> blocks so only the crisp final answer is shown.
 */
function stripThinkTags(rawContent) {
  const cleaned = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return cleaned || rawContent.trim();
}

function redactSecret(text) {
  return String(text || "").replace(/sk-or-[A-Za-z0-9_-]+/g, "[REDACTED]");
}

/**
 * Map OpenRouter HTTP status codes to clear, safe, user-friendly errors
 * without leaking API keys or internal upstream secrets.
 */
function mapHttpError(status, model) {
  if (status === 401) {
    return createServiceError(
      "OpenRouter authentication failed (HTTP 401). Check that OPENROUTER_API_KEY in your environment is valid.",
      401,
      "OPENROUTER_AUTH_INVALID"
    );
  }
  if (status === 402) {
    return createServiceError(
      "OpenRouter credits or payment required (HTTP 402). Check your OpenRouter balance or use a free model.",
      402,
      "OPENROUTER_CREDITS_REQUIRED"
    );
  }
  if (status === 403) {
    return createServiceError(
      "OpenRouter denied access to this request or model (HTTP 403). Verify your key permissions and account settings.",
      403,
      "OPENROUTER_ACCESS_DENIED"
    );
  }
  if (status === 404) {
    return createServiceError(
      `Model '${model}' is currently unavailable on OpenRouter (HTTP 404). Update AI_MODEL in your environment.`,
      404,
      "MODEL_UNAVAILABLE"
    );
  }
  if (status === 429) {
    return createServiceError(
      "OpenRouter rate limit reached (HTTP 429). Please wait a moment and try again.",
      429,
      "PROVIDER_RATE_LIMIT"
    );
  }
  if (status === 500 || status === 502 || status === 503) {
    return createServiceError(
      `OpenRouter is temporarily unavailable (HTTP ${status}). Please try again in a moment.`,
      status === 500 ? 500 : 502,
      "PROVIDER_UNAVAILABLE"
    );
  }
  return createServiceError(
    `Unable to generate a response from OpenRouter (HTTP ${status}).`,
    502,
    "PROVIDER_ERROR"
  );
}

/**
 * Execute a single fast OpenRouter chat completion attempt.
 */
async function callOpenRouterOnce({ apiKey, model, messages, temperature, appUrl, appName, disableReasoning, timeoutMs }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const payload = {
    model,
    messages,
    max_tokens: 900,
    temperature,
    ...(disableReasoning ? { reasoning: { enabled: false } } : {}),
  };

  try {
    const response = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": appUrl,
        "X-Title": appName,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const safeDetail = redactSecret(data?.error?.message || "Upstream error");
      console.error("[JARVIS OpenRouter Error]", { model, status: response.status, detail: safeDetail });

      const lower = safeDetail.toLowerCase();
      if (
        response.status === 400 &&
        lower.includes("model") &&
        (lower.includes("not found") || lower.includes("invalid") || lower.includes("not a valid"))
      ) {
        throw mapHttpError(404, model);
      }

      const err = mapHttpError(response.status, model);
      // Flag mandatory-reasoning rejections so we can gracefully fall back
      err.retryable =
        [404, 429, 500, 502, 503].includes(response.status) ||
        (response.status === 400 && lower.includes("reasoning"));
      throw err;
    }

    if (data?.error) {
      const safeDetail = redactSecret(data.error?.message || "Upstream error");
      console.error("[JARVIS OpenRouter Payload Error]", { model, detail: safeDetail });
      const errCode = Number(data.error?.code);
      const err = [401, 402, 403, 404, 429, 500, 502, 503].includes(errCode)
        ? mapHttpError(errCode, model)
        : createServiceError("Unable to generate a response from OpenRouter right now.", 502, "PROVIDER_ERROR");
      err.retryable = [404, 429, 500, 502, 503].includes(errCode);
      throw err;
    }

    const choice = data?.choices?.[0];
    const rawContent = typeof choice?.message?.content === "string" ? choice.message.content : "";

    if (!rawContent.trim()) {
      const emptyErr = createServiceError("OpenRouter returned an empty response. Please try again.", 502, "EMPTY_RESPONSE");
      emptyErr.retryable = true;
      throw emptyErr;
    }

    return {
      role: "assistant",
      content: stripThinkTags(rawContent),
      model: typeof data?.model === "string" && data.model.trim() ? data.model.trim() : model,
    };
  } catch (error) {
    if (error?.statusCode && error?.code) {
      throw error;
    }
    if (error?.name === "AbortError") {
      console.error("[JARVIS OpenRouter Timeout]", { model, timeoutMs });
      const err = createServiceError("OpenRouter took too long to respond. Please try again.", 504, "PROVIDER_TIMEOUT");
      err.retryable = true;
      throw err;
    }
    const lower = String(error?.message || "").toLowerCase();
    if (
      error instanceof TypeError ||
      lower.includes("fetch failed") ||
      lower.includes("enotfound") ||
      lower.includes("econnrefused") ||
      lower.includes("network")
    ) {
      console.error("[JARVIS OpenRouter Network Error]", { model });
      throw createServiceError(
        "Unable to reach OpenRouter API. Check your internet connection and try again.",
        502,
        "NETWORK_ERROR"
      );
    }
    console.error("[JARVIS OpenRouter Unexpected Error]", { model, name: error?.name });
    throw createServiceError("Unable to generate a response from OpenRouter right now.", 502, "PROVIDER_ERROR");
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Send conversation messages to OpenRouter with reasoning/overthinking disabled
 * for instant, crisp replies and automatic fast fallback on rate limits or timeouts.
 */
export async function generateChatResponse(conversationMessages, options = {}) {
  const { apiKey, model, timeoutMs, appUrl, appName } = getConfig();

  if (!apiKey || apiKey === "your_openrouter_api_key_here") {
    throw createServiceError(
      "OpenRouter API key is missing or not configured. Add OPENROUTER_API_KEY to backend/.env and restart the server.",
      503,
      "OPENROUTER_KEY_MISSING"
    );
  }

  // Trim very long chat histories to keep prompt latency low while preserving context
  const trimmedHistory = conversationMessages
    .slice(-MAX_CONTEXT_TURNS)
    .map(({ role, content }) => ({ role, content }));

  const messages = [
    { role: "system", content: JARVIS_SYSTEM_PROMPT },
    ...trimmedHistory,
  ];
  const temperature = options.temperature ?? 0.6;
  const perAttemptMs = Math.min(timeoutMs, FAST_ATTEMPT_TIMEOUT_MS);

  // Ordered fast-reply plan:
  // 1. Primary model with reasoning disabled (zero overthinking delay)
  // 2. Verified fast non-thinking fallback model with reasoning disabled
  // 3. Final safety fallback on primary model without reasoning flag (for mandatory-reasoning endpoints)
  const attempts = [
    { model, disableReasoning: true },
    ...(model !== DEFAULT_FALLBACK_MODEL ? [{ model: DEFAULT_FALLBACK_MODEL, disableReasoning: true }] : []),
    { model, disableReasoning: false },
  ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      return await callOpenRouterOnce({
        apiKey,
        model: attempt.model,
        messages,
        temperature,
        appUrl,
        appName,
        disableReasoning: attempt.disableReasoning,
        timeoutMs: perAttemptMs,
      });
    } catch (error) {
      lastError = error;
      // Do not retry auth, billing, forbidden, or offline network errors
      if (!error?.retryable) {
        throw error;
      }
    }
  }

  throw lastError || createServiceError("Unable to generate a response from OpenRouter right now.", 502, "PROVIDER_ERROR");
}
