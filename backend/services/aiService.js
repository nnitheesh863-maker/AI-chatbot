import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";

const JARVIS_SYSTEM_PROMPT = [
  "You are JARVIS AI, an intelligent, calm, and helpful personal AI assistant.",
  "Always give very clean, crystal-clear, well-structured answers.",
  "Start with a direct answer, then use short paragraphs, clear headings, or bullet points when helpful.",
  "Use fenced code blocks with the exact language name for all code examples.",
  "Explain concepts simply so beginners can follow easily, while remaining accurate and thorough for developers.",
  "Avoid fluff, filler, or repetition. If you are uncertain about a fact, state it honestly.",
].join(" ");

function getConfig() {
  const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
  const model = (process.env.AI_MODEL || "openrouter/free").trim();
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS) > 0 ? Number(process.env.AI_TIMEOUT_MS) : 45000;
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
 * Extract optional <think>...</think> reasoning block emitted by reasoning models
 * so the primary response stays crisp while still making reasoning available.
 */
function parseModelOutput(rawContent) {
  const thinkPattern = /<think>([\s\S]*?)<\/think>/gi;
  const thoughts = [];
  let match;

  while ((match = thinkPattern.exec(rawContent)) !== null) {
    const thought = match[1].trim();
    if (thought) thoughts.push(thought);
  }

  const cleanedContent = rawContent.replace(thinkPattern, "").trim();
  return {
    content: cleanedContent || rawContent.trim(),
    reasoning: thoughts.length > 0 ? thoughts.join("\n\n") : null,
  };
}

/**
 * Map OpenRouter HTTP status codes to clear, safe, user-friendly errors
 * without leaking API keys or internal upstream secrets.
 */
function mapHttpError(status, model) {
  if (status === 401) {
    return createServiceError(
      "OpenRouter authentication failed (HTTP 401). Check that OPENROUTER_API_KEY in backend/.env is valid.",
      401,
      "OPENROUTER_AUTH_INVALID"
    );
  }
  if (status === 402) {
    return createServiceError(
      "OpenRouter credits or payment required (HTTP 402). Check your OpenRouter account balance or switch to a free model.",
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
      `Model '${model}' is currently unavailable on OpenRouter (HTTP 404). Update AI_MODEL in backend/.env.`,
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
 * Send conversation messages to OpenRouter's OpenAI-compatible Chat Completions API.
 * Preserves the exact return structure expected by chatController.js.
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

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const payload = {
    model,
    messages: [
      { role: "system", content: JARVIS_SYSTEM_PROMPT },
      ...conversationMessages.map(({ role, content }) => ({ role, content })),
    ],
    max_tokens: 1500,
    temperature: options.temperature ?? 0.7,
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
      const safeDetail = typeof data?.error?.message === "string"
        ? data.error.message.replace(/sk-or-[A-Za-z0-9_-]+/g, "[REDACTED]")
        : "Upstream error";
      console.error("[JARVIS OpenRouter Error]", {
        model,
        status: response.status,
        detail: safeDetail,
      });

      const lowerDetail = safeDetail.toLowerCase();
      if (
        response.status === 400 &&
        (lowerDetail.includes("model") && (lowerDetail.includes("not found") || lowerDetail.includes("invalid") || lowerDetail.includes("not a valid")))
      ) {
        throw mapHttpError(404, model);
      }

      throw mapHttpError(response.status, model);
    }

    if (data?.error) {
      const safeDetail = typeof data.error?.message === "string"
        ? data.error.message.replace(/sk-or-[A-Za-z0-9_-]+/g, "[REDACTED]")
        : "Upstream error";
      console.error("[JARVIS OpenRouter Payload Error]", { model, detail: safeDetail });
      const errCode = Number(data.error?.code);
      if ([401, 402, 403, 404, 429, 500, 502, 503].includes(errCode)) {
        throw mapHttpError(errCode, model);
      }
      throw createServiceError("Unable to generate a response from OpenRouter right now.", 502, "PROVIDER_ERROR");
    }

    const choice = data?.choices?.[0];
    const message = choice?.message;
    const rawContent = typeof message?.content === "string" ? message.content : "";

    if (!rawContent.trim()) {
      throw createServiceError("OpenRouter returned an empty response. Please try again.", 502, "EMPTY_RESPONSE");
    }

    const parsed = parseModelOutput(rawContent);
    const providerReasoning =
      typeof message?.reasoning === "string" && message.reasoning.trim()
        ? message.reasoning.trim()
        : typeof message?.reasoning_content === "string" && message.reasoning_content.trim()
          ? message.reasoning_content.trim()
          : null;

    return {
      role: "assistant",
      content: parsed.content,
      ...(parsed.reasoning || providerReasoning
        ? { reasoning: providerReasoning || parsed.reasoning }
        : {}),
      model: typeof data?.model === "string" && data.model.trim() ? data.model.trim() : model,
    };
  } catch (error) {
    if (error?.statusCode && error?.code) {
      throw error;
    }
    if (error?.name === "AbortError") {
      console.error("[JARVIS OpenRouter Timeout]", { model, timeoutMs });
      throw createServiceError("OpenRouter took too long to respond. Please try again.", 504, "PROVIDER_TIMEOUT");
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
