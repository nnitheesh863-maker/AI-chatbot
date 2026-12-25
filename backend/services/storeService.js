import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = path.resolve(__dirname, "../data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

const MAX_USERS = 300;
const MAX_MESSAGES_PER_THREAD = 150;
const MAX_AI_LOGS = 500;
const MAX_AVATAR_DATA_URL_LEN = 180000; // ~135KB binary after base64

export function normalizeKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

export function cleanText(value, maxLen = 200) {
  return String(value ?? "")
    .replace(/\0/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function cleanMultilineText(value, maxLen = 1000) {
  return String(value ?? "")
    .replace(/\0/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, maxLen);
}

export function cleanAvatarUrl(value) {
  if (value === null || value === "") return "";
  const raw = String(value).trim();
  if (raw.length > MAX_AVATAR_DATA_URL_LEN) return null; // signal too large
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw;
  }
  return null;
}

export function makeThreadKey(keyA, keyB) {
  return [keyA, keyB].sort().join("__");
}

function loadInitialState() {
  const empty = { users: new Map(), threads: new Map(), aiLogs: [] };
  if (IS_VERCEL) return empty;
  try {
    if (!fs.existsSync(STORE_FILE)) return empty;
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    const users = new Map();
    const threads = new Map();
    if (Array.isArray(raw?.users)) {
      raw.users.forEach((u) => {
        if (u?.key && u?.name) users.set(u.key, u);
      });
    }
    if (raw?.threads && typeof raw.threads === "object") {
      Object.entries(raw.threads).forEach(([k, list]) => {
        if (Array.isArray(list)) threads.set(k, list);
      });
    }
    const aiLogs = Array.isArray(raw?.aiLogs) ? raw.aiLogs.slice(-MAX_AI_LOGS) : [];
    return { users, threads, aiLogs };
  } catch (err) {
    console.warn("[JARVIS Store] Starting with fresh in-memory store:", err?.message);
    return empty;
  }
}

const state = loadInitialState();

let savePending = false;
function persistSoon() {
  if (IS_VERCEL || savePending) return;
  savePending = true;
  setTimeout(() => {
    savePending = false;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const snapshot = {
        users: Array.from(state.users.values()),
        threads: Object.fromEntries(state.threads.entries()),
        aiLogs: state.aiLogs,
      };
      fs.writeFileSync(STORE_FILE, JSON.stringify(snapshot, null, 2), "utf8");
    } catch (err) {
      console.warn("[JARVIS Store] Could not write store.json:", err?.message);
    }
  }, 150);
}

export function listUsers() {
  return Array.from(state.users.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function getUser(rawNameOrKey) {
  const key = normalizeKey(rawNameOrKey);
  return key ? state.users.get(key) || null : null;
}

export function upsertUser(rawName, profilePatch = null) {
  const name = cleanText(rawName, 30);
  const key = normalizeKey(name);
  if (!key || name.length < 2) return null;

  if (!state.users.has(key) && state.users.size >= MAX_USERS) {
    const oldestKey = state.users.keys().next().value;
    state.users.delete(oldestKey);
  }

  const now = new Date().toISOString();
  const existing = state.users.get(key) || {
    key,
    name,
    avatar: "",
    phone: "",
    email: "",
    location: "",
    bio: "",
    interests: [],
    createdAt: now,
    lastSeen: now,
  };

  const next = {
    ...existing,
    name: existing.name || name,
    lastSeen: now,
  };

  if (profilePatch && typeof profilePatch === "object") {
    if (profilePatch.name !== undefined) {
      const updatedName = cleanText(profilePatch.name, 30);
      if (updatedName.length >= 2) next.name = updatedName;
    }
    if (profilePatch.phone !== undefined) next.phone = cleanText(profilePatch.phone, 24);
    if (profilePatch.email !== undefined) next.email = cleanText(profilePatch.email, 80);
    if (profilePatch.location !== undefined) next.location = cleanText(profilePatch.location, 60);
    if (profilePatch.bio !== undefined) next.bio = cleanMultilineText(profilePatch.bio, 260);
    if (profilePatch.interests !== undefined) {
      const list = Array.isArray(profilePatch.interests)
        ? profilePatch.interests
        : String(profilePatch.interests || "").split(",");
      next.interests = list
        .map((item) => cleanText(item, 28))
        .filter(Boolean)
        .slice(0, 12);
    }
    if (profilePatch.avatar !== undefined) {
      const cleaned = cleanAvatarUrl(profilePatch.avatar);
      if (cleaned !== null) next.avatar = cleaned;
    }
  }

  state.users.set(key, next);
  persistSoon();
  return next;
}

export function deleteUserByKey(rawKey) {
  const key = normalizeKey(rawKey);
  if (!key || !state.users.has(key)) return false;
  state.users.delete(key);
  persistSoon();
  return true;
}

export function getThreadMessages(keyA, keyB) {
  const threadKey = makeThreadKey(keyA, keyB);
  return { threadKey, messages: state.threads.get(threadKey) || [] };
}

export function getInboxForUser(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return null;
  const userThreads = [];
  for (const [threadKey, messages] of state.threads.entries()) {
    if (!threadKey.split("__").includes(userKey)) continue;
    userThreads.push({ threadKey, messages });
  }
  return {
    users: listUsers(),
    threads: userThreads,
  };
}

export function addDirectMessage(fromName, toName, rawText) {
  const from = upsertUser(fromName);
  const to = upsertUser(toName);
  const text = cleanMultilineText(rawText, 1000);
  if (!from || !to) return { error: "Valid sender and recipient names are required (2–30 chars)." };
  if (from.key === to.key) return { error: "Choose a friend other than yourself to send a message." };
  if (!text) return { error: "Message must be between 1 and 1000 characters." };

  const threadKey = makeThreadKey(from.key, to.key);
  const list = state.threads.get(threadKey) || [];
  const message = {
    id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fromKey: from.key,
    fromName: from.name,
    toKey: to.key,
    toName: to.name,
    text,
    timestamp: new Date().toISOString(),
  };

  list.push(message);
  if (list.length > MAX_MESSAGES_PER_THREAD) {
    list.splice(0, list.length - MAX_MESSAGES_PER_THREAD);
  }
  state.threads.set(threadKey, list);
  persistSoon();
  return { threadKey, message };
}

export function recordAiInteraction({ userName, conversationId, userMessage, assistantMessage, model, usedWebSearch = false, sources = [] }) {
  const user = upsertUser(userName || "Guest");
  const entry = {
    id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userKey: user?.key || "guest",
    userName: user?.name || cleanText(userName || "Guest", 30),
    conversationId: cleanText(conversationId || "default", 64),
    userMessage: cleanMultilineText(userMessage, 4000),
    assistantMessage: cleanMultilineText(assistantMessage, 8000),
    model: cleanText(model || "openrouter/free", 100),
    usedWebSearch: Boolean(usedWebSearch),
    sources: Array.isArray(sources) ? sources.slice(0, 5) : [],
    timestamp: new Date().toISOString(),
  };

  state.aiLogs.push(entry);
  if (state.aiLogs.length > MAX_AI_LOGS) {
    state.aiLogs.splice(0, state.aiLogs.length - MAX_AI_LOGS);
  }
  persistSoon();
  return entry;
}

export function deleteAiLogById(id) {
  const idx = state.aiLogs.findIndex((item) => item.id === id);
  if (idx < 0) return false;
  state.aiLogs.splice(idx, 1);
  persistSoon();
  return true;
}

export function getAdminOverview() {
  const allUsers = listUsers();
  const allThreads = [];
  let totalDirectMessages = 0;

  const dmCounts = new Map();
  const aiCounts = new Map();

  for (const [threadKey, messages] of state.threads.entries()) {
    totalDirectMessages += messages.length;
    const [a, b] = threadKey.split("__");
    dmCounts.set(a, (dmCounts.get(a) || 0) + messages.length);
    dmCounts.set(b, (dmCounts.get(b) || 0) + messages.length);
    allThreads.push({
      threadKey,
      participants: [
        state.users.get(a)?.name || a,
        state.users.get(b)?.name || b,
      ],
      messages,
      lastTimestamp: messages[messages.length - 1]?.timestamp || "",
    });
  }

  allThreads.sort((x, y) => String(y.lastTimestamp).localeCompare(String(x.lastTimestamp)));

  for (const log of state.aiLogs) {
    aiCounts.set(log.userKey, (aiCounts.get(log.userKey) || 0) + 1);
  }

  const enrichedUsers = allUsers.map((u) => ({
    ...u,
    aiChatCount: aiCounts.get(u.key) || 0,
    directMessageCount: dmCounts.get(u.key) || 0,
  }));

  return {
    stats: {
      totalUsers: enrichedUsers.length,
      totalAiInteractions: state.aiLogs.length,
      totalDirectThreads: allThreads.length,
      totalDirectMessages,
      serverTime: new Date().toISOString(),
    },
    users: enrichedUsers,
    aiLogs: [...state.aiLogs].reverse(),
    directThreads: allThreads,
  };
}
