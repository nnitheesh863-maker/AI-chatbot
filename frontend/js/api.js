/**
 * Express Backend API Client
 * --------------------------
 * The frontend communicates strictly with the Express REST API.
 * Hugging Face credentials never leave the server.
 */

const REQUEST_TIMEOUT_MS = 50000;

/**
 * Resolve API base URL automatically:
 * - When served from Express (port 5000 or deployed domain), use relative `/api`.
 * - When opened via Live Server (e.g. port 5500), target `http://localhost:5000/api`.
 */
function resolveApiBase() {
  const { protocol, hostname, port } = window.location;
  if (protocol === "file:") {
    return "http://localhost:5000/api";
  }
  const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
  if (isLocalHost && port && port !== "5000") {
    return `http://${hostname}:5000/api`;
  }
  return "/api";
}

export const API_BASE = resolveApiBase();

/**
 * Check backend health and whether HF_TOKEN is configured.
 */
export async function checkServerHealth() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${API_BASE}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Health check failed with HTTP ${res.status}`);
    }
    const json = await res.json();
    if (!json?.success || !json?.data) {
      throw new Error("Unexpected health response format.");
    }
    return { ok: true, ...json.data };
  } catch (err) {
    return {
      ok: false,
      configured: false,
      error:
        err?.name === "AbortError"
          ? "Backend server timed out."
          : "Cannot reach backend server. Make sure Node.js is running on port 5000.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Send conversation messages to POST /api/chat and return the AI assistant reply.
 */
export async function sendChatMessage(messages, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let userTimezone = "";
    try {
      userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      userTimezone = "";
    }

    const payload = {
      messages: messages.map(({ role, content, image }) => ({
        role,
        content,
        ...(image ? { image } : {}),
      })),
      ...(typeof options.temperature === "number" ? { temperature: options.temperature } : {}),
      ...(options.userName ? { userName: options.userName } : {}),
      ...(options.conversationId ? { conversationId: options.conversationId } : {}),
      ...(options.userProfile ? { userProfile: options.userProfile } : {}),
      userTimezone,
      userLocalTime: new Date().toString(),
    };

    const res = await fetch(`${API_BASE}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    if (!res.ok || !body?.success) {
      const serverMessage =
        body?.error?.message ||
        (res.status === 429
          ? "Too many requests. Please wait a moment and try again."
          : `Server returned an unexpected error (HTTP ${res.status}).`);
      const error = new Error(serverMessage);
      error.status = res.status;
      throw error;
    }

    const content = body?.data?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("The server returned an empty AI response.");
    }

    return {
      role: "assistant",
      content,
      reasoning: typeof body?.data?.reasoning === "string" ? body.data.reasoning : null,
      model: body?.data?.model || null,
      usedWebSearch: Boolean(body?.data?.usedWebSearch),
      sources: Array.isArray(body?.data?.sources) ? body.data.sources : [],
      intelligence: body?.data?.intelligence && typeof body.data.intelligence === "object" ? body.data.intelligence : null,
    };
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Request timed out while waiting for JARVIS. Please try again.");
    }
    if (err instanceof TypeError && err.message.toLowerCase().includes("fetch")) {
      throw new Error("Network error: unable to connect to the JARVIS backend server.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
