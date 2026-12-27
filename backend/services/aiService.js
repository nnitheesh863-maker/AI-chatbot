import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLiveTimeContext, gatherWebContext } from "./webService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_FALLBACK_MODEL = "nvidia/nemotron-3.5-lightning:free";
const FAST_ATTEMPT_TIMEOUT_MS = 12000;
const VISION_ATTEMPT_TIMEOUT_MS = 22000;
const MAX_CONTEXT_TURNS = 16;

// Ordered fallback chain of OpenRouter vision-capable models (accepts base64 data URLs)
const FREE_VISION_MODELS = [
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "openrouter/free",
];

const BASE_SYSTEM_PROMPT = [
  "You are JARVIS AI, a fast, sharp, real-time personal AI assistant.",
  "Answer immediately and clearly — no filler, no rambling, no preamble.",
  "Use short paragraphs, bullet points, and fenced code blocks with the language name when helpful.",
  "Keep explanations beginner-friendly yet accurate.",
  "TEMPORAL GROUNDING: You are ALWAYS connected to the authoritative live clock and calendar provided below.",
  "Treat those exact dates, weekday, month, year, and time as absolute ground truth — overriding any older training cutoff.",
  "When asked about the current day, today, yesterday, tomorrow, or the time, state the exact weekday/date/time confidently and never say you lack real-time access.",
  "When LIVE NEWS HEADLINES are provided below, summarize the most recent real-world stories clearly with crisp bullet points, source names, and how recent they are (e.g., 2h ago) — never invent or fabricate news.",
  "CRITICAL FACT-COMPARISON RULE: Whenever Wikipedia Live Infobox, Wikipedia Summaries, Web Search Results, and Live News Headlines are provided below, compare ALL of them together and trust the MOST RECENT verified live source 100% — even if it contradicts your older training memory OR an earlier assistant message in this conversation. Never repeat an outdated former officeholder or old event as current.",
  "If live web search results are provided below, use them accurately and cite sources naturally.",
  "If you are uncertain about a fact not present in live context, say so briefly instead of guessing.",
].join(" ");

function buildUserContext(profile) {
  if (!profile || typeof profile !== "object") return "";
  const lines = [];
  if (profile.name) lines.push(`- Name: ${String(profile.name).slice(0, 40)}`);
  if (profile.location) lines.push(`- Location: ${String(profile.location).slice(0, 60)}`);
  if (Array.isArray(profile.interests) && profile.interests.length > 0) {
    lines.push(`- Interests: ${profile.interests.slice(0, 10).join(", ")}`);
  }
  if (profile.bio) lines.push(`- About: ${String(profile.bio).slice(0, 200)}`);
  if (lines.length === 0) return "";
  return `CURRENT USER PROFILE (tailor examples and suggestions naturally to what they like):\n${lines.join("\n")}`;
}

function getConfig() {
  const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
  const model = (process.env.AI_MODEL || "openrouter/free").trim();
  const visionModel = (process.env.VISION_MODEL || "").trim();
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS) > 0 ? Number(process.env.AI_TIMEOUT_MS) : 30000;
  const appUrl = (process.env.APP_URL || "http://localhost:5000").trim();
  const appName = (process.env.APP_NAME || "JARVIS AI").trim();
  return { apiKey, model, visionModel, timeoutMs, appUrl, appName };
}

function createServiceError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function stripThinkTags(rawContent) {
  const cleaned = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return cleaned || rawContent.trim();
}

function redactSecret(text) {
  return String(text || "").replace(/sk-or-[A-Za-z0-9_-]+/g, "[REDACTED]");
}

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
        const nf = mapHttpError(404, model);
        nf.retryable = true;
        throw nf;
      }

      const err = mapHttpError(response.status, model);
      err.retryable =
        [404, 429, 500, 502, 503].includes(response.status) ||
        (response.status === 400 && (lower.includes("reasoning") || lower.includes("image") || lower.includes("multimodal")));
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
 * Format validated conversation messages into OpenAI-compatible payloads.
 * Only attaches base64 image payloads for the latest image-bearing turns
 * to keep latency and token usage snappy.
 */
function formatMessagesForOpenRouter(trimmedHistory) {
  let latestImageIdx = -1;
  trimmedHistory.forEach((m, idx) => {
    if (m.role === "user" && m.image) latestImageIdx = idx;
  });

  return trimmedHistory.map((m, idx) => {
    if (m.role === "user" && m.image && idx === latestImageIdx) {
      return {
        role: "user",
        content: [
          { type: "text", text: m.content },
          { type: "image_url", image_url: { url: m.image } },
        ],
      };
    }
    return {
      role: m.role,
      content: m.image ? `[Previously attached an image] ${m.content}` : m.content,
    };
  });
}

/**
 * Send conversation messages to OpenRouter with:
 *  - Multimodal Vision image analysis (auto-routes through vision-capable models)
 *  - Exact live real-world date & time grounding
 *  - Optional lightweight web search / live news / weather / URL scraping
 *  - User profile personalization (interests, bio, location)
 *  - Reasoning disabled for fast replies + automatic fallback
 */
export async function generateChatResponse(conversationMessages, options = {}) {
  const { apiKey, model, visionModel, timeoutMs, appUrl, appName } = getConfig();

  if (!apiKey || apiKey === "your_openrouter_api_key_here") {
    throw createServiceError(
      "OpenRouter API key is missing or not configured. Add OPENROUTER_API_KEY to backend/.env and restart the server.",
      503,
      "OPENROUTER_KEY_MISSING"
    );
  }

  const trimmedHistory = conversationMessages.slice(-MAX_CONTEXT_TURNS);
  const hasActiveImage = trimmedHistory.some((m) => m.role === "user" && Boolean(m.image));

  const latestUserPrompt = trimmedHistory[trimmedHistory.length - 1]?.content || "";
  const liveTimeBlock = buildLiveTimeContext(options.userTimezone, options.userLocalTime, latestUserPrompt);
  const userProfileBlock = buildUserContext(options.userProfile);
  const webData = hasActiveImage
    ? { contextText: "", sources: [], usedWebSearch: false }
    : await gatherWebContext(latestUserPrompt, {
        userLocation: options.userProfile?.location || "",
        userTimezone: options.userTimezone || "",
      });

  const systemParts = [BASE_SYSTEM_PROMPT, liveTimeBlock];
  if (hasActiveImage) {
    systemParts.push(
      "VISION ANALYSIS MODE: An image is attached to the user's latest message. Examine it carefully (objects, text/OCR, colors, layout, people, charts, code, errors) and answer the user's question directly, accurately, and clearly like ChatGPT Vision. Never guess details you cannot clearly see."
    );
  }
  if (userProfileBlock) systemParts.push(userProfileBlock);
  if (webData.contextText) systemParts.push(webData.contextText);

  const messages = [
    { role: "system", content: systemParts.join("\n\n") },
    ...formatMessagesForOpenRouter(trimmedHistory),
  ];
  const temperature = options.temperature ?? (hasActiveImage ? 0.4 : 0.6);

  const attempts = hasActiveImage
    ? [
        ...(visionModel ? [{ model: visionModel, disableReasoning: false, timeoutMs: VISION_ATTEMPT_TIMEOUT_MS }] : []),
        ...FREE_VISION_MODELS.filter((m) => m !== visionModel).map((m) => ({
          model: m,
          disableReasoning: false,
          timeoutMs: m === "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free" ? 20000 : 12000,
        })),
      ]
    : [
        { model, disableReasoning: true, timeoutMs: Math.min(timeoutMs, FAST_ATTEMPT_TIMEOUT_MS) },
        ...(model !== DEFAULT_FALLBACK_MODEL
          ? [{ model: DEFAULT_FALLBACK_MODEL, disableReasoning: true, timeoutMs: Math.min(timeoutMs, FAST_ATTEMPT_TIMEOUT_MS) }]
          : []),
        { model, disableReasoning: false, timeoutMs: Math.min(timeoutMs, FAST_ATTEMPT_TIMEOUT_MS) },
      ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      const reply = await callOpenRouterOnce({
        apiKey,
        model: attempt.model,
        messages,
        temperature,
        appUrl,
        appName,
        disableReasoning: attempt.disableReasoning,
        timeoutMs: attempt.timeoutMs,
      });
      return {
        ...reply,
        usedWebSearch: webData.usedWebSearch,
        sources: webData.sources,
        hasImage: hasActiveImage,
      };
    } catch (error) {
      lastError = error;
      if (!error?.retryable) {
        throw error;
      }
    }
  }

  if (hasActiveImage) {
    throw createServiceError(
      "All free vision models on OpenRouter are temporarily busy right now. Please retry in a few seconds (or set VISION_MODEL in backend/.env to a dedicated vision model like openai/gpt-4o-mini or google/gemini-2.5-flash).",
      503,
      "VISION_MODELS_BUSY"
    );
  }

  throw lastError || createServiceError("Unable to generate a response from OpenRouter right now.", 502, "PROVIDER_ERROR");
}
