/**
 * Per-User Local Storage Persistence Layer
 * ----------------------------------------
 * Isolates AI chat history for each user profile so every new user starts
 * with a fresh, empty chat list and only sees their own conversations.
 * Also persists known friend profiles and direct message threads locally.
 */

const KEYS = {
  currentUser: "jarvis_ai_current_user_v1",
  users: "jarvis_ai_users_v1",
  conversationsPrefix: "jarvis_ai_chats_u_",
  activeIdPrefix: "jarvis_ai_active_u_",
  settings: "jarvis_ai_settings_v1",
  directMessages: "jarvis_ai_direct_messages_v1",
  lastReadPrefix: "jarvis_ai_dm_read_u_",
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

export function normalizeUserKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

export function makeThreadKey(keyA, keyB) {
  return [keyA, keyB].sort().join("__");
}

// ---- Active User & Directory ----
export function loadCurrentUser() {
  const user = safeRead(KEYS.currentUser, null);
  if (!user || typeof user.key !== "string" || typeof user.name !== "string") return null;
  return user;
}

export function saveCurrentUser(user) {
  if (!user) {
    try { window.localStorage.removeItem(KEYS.currentUser); } catch {}
    return;
  }
  safeWrite(KEYS.currentUser, user);
  registerLocalUser(user);
}

export function loadUsers() {
  const list = safeRead(KEYS.users, []);
  if (!Array.isArray(list)) return [];
  return list.filter((u) => u && typeof u.key === "string" && typeof u.name === "string");
}

export function registerLocalUser(rawNameOrObj) {
  const isObj = rawNameOrObj && typeof rawNameOrObj === "object";
  const rawName = isObj ? rawNameOrObj.name : rawNameOrObj;
  const name = String(rawName || "").replace(/\s+/g, " ").trim().slice(0, 30);
  const key = normalizeUserKey(name);
  if (!key || name.length < 2) return null;

  const list = loadUsers();
  const existingIdx = list.findIndex((u) => u.key === key);
  const prev = existingIdx >= 0 ? list[existingIdx] : {};
  const record = {
    key,
    name: isObj ? name : prev.name || name,
    handle: isObj && rawNameOrObj.handle !== undefined ? rawNameOrObj.handle : prev.handle || key,
    avatar: isObj && rawNameOrObj.avatar !== undefined ? rawNameOrObj.avatar : prev.avatar || "",
    phone: isObj && rawNameOrObj.phone !== undefined ? rawNameOrObj.phone : prev.phone || "",
    email: isObj && rawNameOrObj.email !== undefined ? rawNameOrObj.email : prev.email || "",
    location: isObj && rawNameOrObj.location !== undefined ? rawNameOrObj.location : prev.location || "",
    bio: isObj && rawNameOrObj.bio !== undefined ? rawNameOrObj.bio : prev.bio || "",
    interests: isObj && Array.isArray(rawNameOrObj.interests)
      ? rawNameOrObj.interests
      : Array.isArray(prev.interests) ? prev.interests : [],
    lastSeen: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  safeWrite(KEYS.users, list.slice(0, 150));
  return record;
}

export function mergeUsers(remoteUsers = [], authoritative = false) {
  const existingMap = new Map();
  loadUsers().forEach((u) => existingMap.set(u.key, u));

  const map = authoritative ? new Map() : new Map(existingMap);
  remoteUsers.forEach((u) => {
    if (u?.key && u?.name) {
      const prev = existingMap.get(u.key) || {};
      map.set(u.key, {
        key: u.key,
        name: u.name,
        handle: u.handle || prev.handle || u.key,
        avatar: u.avatar || prev.avatar || "",
        phone: u.phone || prev.phone || "",
        email: u.email || prev.email || "",
        location: u.location || prev.location || "",
        bio: u.bio || prev.bio || "",
        interests: Array.isArray(u.interests) && u.interests.length > 0
          ? u.interests
          : prev.interests || [],
        lastSeen: u.lastSeen || prev.lastSeen || new Date().toISOString(),
      });
    }
  });
  const merged = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  safeWrite(KEYS.users, merged.slice(0, 150));
  return merged;
}

// ---- Per-User Isolated AI Chat History ----
function getUserKeyOrDefault(userKey) {
  return normalizeUserKey(userKey || loadCurrentUser()?.key || "guest") || "guest";
}

export function loadConversations(userKey) {
  const key = KEYS.conversationsPrefix + getUserKeyOrDefault(userKey);
  const list = safeRead(key, []);
  if (!Array.isArray(list)) return [];
  return list.filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages));
}

export function saveConversations(conversations, userKey) {
  const key = KEYS.conversationsPrefix + getUserKeyOrDefault(userKey);
  return safeWrite(key, conversations.slice(0, 100));
}

export function loadActiveConversationId(userKey) {
  try {
    return window.localStorage.getItem(KEYS.activeIdPrefix + getUserKeyOrDefault(userKey)) || null;
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id, userKey) {
  const key = KEYS.activeIdPrefix + getUserKeyOrDefault(userKey);
  try {
    if (!id) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, id);
  } catch {}
}

export function clearAllStoredConversations(userKey) {
  const suffix = getUserKeyOrDefault(userKey);
  try {
    window.localStorage.removeItem(KEYS.conversationsPrefix + suffix);
    window.localStorage.removeItem(KEYS.activeIdPrefix + suffix);
  } catch {}
}

// ---- Friend Direct Messages (Shared Threads) ----
export function loadAllDirectThreads() {
  const map = safeRead(KEYS.directMessages, {});
  return map && typeof map === "object" && !Array.isArray(map) ? map : {};
}

export function saveAllDirectThreads(threadMap) {
  if (safeWrite(KEYS.directMessages, threadMap)) return true;
  // Quota exceeded (common with multiple large base64 photos/voice notes):
  // persist a compact metadata backup so localStorage never silently drops everything.
  const compact = {};
  for (const [tk, list] of Object.entries(threadMap || {})) {
    if (!Array.isArray(list)) continue;
    compact[tk] = list.slice(-40).map((m) => {
      if (!m || typeof m !== "object") return m;
      const { image, audio, ...rest } = m;
      return {
        ...rest,
        ...(image ? { hasImage: true } : {}),
        ...(audio ? { hasAudio: true } : {}),
      };
    });
  }
  return safeWrite(KEYS.directMessages, compact);
}

export function loadLastReadMap(userKey) {
  const map = safeRead(KEYS.lastReadPrefix + getUserKeyOrDefault(userKey), {});
  return map && typeof map === "object" ? map : {};
}

export function saveLastReadMap(userKey, readMap) {
  return safeWrite(KEYS.lastReadPrefix + getUserKeyOrDefault(userKey), readMap);
}

// ---- UI Settings ----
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
