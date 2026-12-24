/**
 * Local Storage Persistence Layer
 * -------------------------------
 * Stores conversation history and UI preferences in browser localStorage.
 * Note: This is local browser persistence, NOT permanent server-side AI memory.
 */

const KEYS = {
  conversations: "jarvis_ai_conversations_v1",
  activeId: "jarvis_ai_active_id_v1",
  settings: "jarvis_ai_settings_v1",
};

const DEFAULT_SETTINGS = {
  temperature: 0.7,
  typewriter: true,
  particles: true,
};

function safeRead(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn("Unable to save to localStorage:", err?.message);
    return false;
  }
}

export function loadConversations() {
  const list = safeRead(KEYS.conversations, []);
  if (!Array.isArray(list)) return [];
  return list.filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages));
}

export function saveConversations(conversations) {
  // Keep up to 100 most recent conversations so localStorage stays lightweight
  const trimmed = conversations.slice(0, 100);
  return safeWrite(KEYS.conversations, trimmed);
}

export function loadActiveConversationId() {
  try {
    return window.localStorage.getItem(KEYS.activeId) || null;
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id) {
  try {
    if (!id) {
      window.localStorage.removeItem(KEYS.activeId);
    } else {
      window.localStorage.setItem(KEYS.activeId, id);
    }
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function loadSettings() {
  const stored = safeRead(KEYS.settings, {});
  return {
    temperature:
      typeof stored?.temperature === "number"
        ? Math.min(1.2, Math.max(0, stored.temperature))
        : DEFAULT_SETTINGS.temperature,
    typewriter: typeof stored?.typewriter === "boolean" ? stored.typewriter : DEFAULT_SETTINGS.typewriter,
    particles: typeof stored?.particles === "boolean" ? stored.particles : DEFAULT_SETTINGS.particles,
  };
}

export function saveSettings(settings) {
  return safeWrite(KEYS.settings, { ...DEFAULT_SETTINGS, ...settings });
}

export function clearAllStoredConversations() {
  try {
    window.localStorage.removeItem(KEYS.conversations);
    window.localStorage.removeItem(KEYS.activeId);
  } catch {
    // Ignore storage errors
  }
}
