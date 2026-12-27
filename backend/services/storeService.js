/**
 * Unified Persistence Store (MongoDB Atlas + Graceful Local Fallback)
 * -------------------------------------------------------------------
 * Permanently stores in MongoDB Atlas (`jarvis_ai` database):
 *   - users           : profiles, avatars, phone, email, location, interests, bio
 *   - conversations   : full per-user AI chat threads & messages
 *   - direct_messages : 1-on-1 friend DM threads
 *   - ai_logs         : Admin Console audit log of every AI turn
 *
 * Automatically falls back to local JSON (dev) / in-memory (serverless) if
 * MongoDB is unconfigured or temporarily unreachable.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "../config/mongodb.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = path.resolve(__dirname, "../data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

const MAX_USERS = 300;
const MAX_CONVERSATIONS_PER_USER = 100;
const MAX_MESSAGES_PER_CONVERSATION = 100;
const MAX_MESSAGES_PER_THREAD = 150;
const MAX_AI_LOGS = 500;
const MAX_AVATAR_DATA_URL_LEN = 120000; // Lightweight <= ~90 KB binary avatar limit
const MAX_DM_IMAGE_DATA_URL_LEN = 460000; // <= ~340 KB compressed binary image
const MAX_DM_AUDIO_DATA_URL_LEN = 650000; // <= ~480 KB compressed voice note (~25-30s)
const MAX_SCHEDULE_FUTURE_MS = 30 * 24 * 60 * 60 * 1000; // Up to 30 days ahead
const TYPING_TTL_MS = 6000;

// ============================================================================
// Validation & Normalization Helpers
// ============================================================================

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
  if (raw.length > MAX_AVATAR_DATA_URL_LEN) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw;
  }
  return null;
}

export function cleanDmImageUrl(value) {
  if (value === null || value === undefined || value === "") return "";
  const raw = String(value).trim();
  if (raw.length > MAX_DM_IMAGE_DATA_URL_LEN) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw;
  }
  return null;
}

export function cleanDmAudioUrl(value) {
  if (value === null || value === undefined || value === "") return "";
  const raw = String(value).trim();
  if (raw.length > MAX_DM_AUDIO_DATA_URL_LEN) return null;
  if (/^data:audio\/(webm|ogg|mp4|mpeg|wav|x-wav|mp4a-latm|m4a|aac)(?:;[a-z0-9=,._-]+)?;base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }
  return null;
}

function cleanAudioDuration(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(180, Math.round(n * 10) / 10);
}

export function makeThreadKey(keyA, keyB) {
  return [keyA, keyB].sort().join("__");
}

function stripMongoId(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

// ============================================================================
// Local Fallback State (used only if MongoDB is unavailable)
// ============================================================================

function loadFallbackState() {
  const empty = { users: new Map(), threads: new Map(), conversations: new Map(), aiLogs: [], scheduled: [], typing: new Map() };
  if (IS_VERCEL) return empty;
  try {
    if (!fs.existsSync(STORE_FILE)) return empty;
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    const users = new Map();
    const threads = new Map();
    const conversations = new Map();
    if (Array.isArray(raw?.users)) {
      raw.users.forEach((u) => { if (u?.key && u?.name) users.set(u.key, u); });
    }
    if (raw?.threads && typeof raw.threads === "object") {
      Object.entries(raw.threads).forEach(([k, list]) => {
        if (Array.isArray(list)) threads.set(k, list);
      });
    }
    if (raw?.conversations && typeof raw.conversations === "object") {
      Object.entries(raw.conversations).forEach(([k, list]) => {
        if (Array.isArray(list)) conversations.set(k, list);
      });
    }
    const aiLogs = Array.isArray(raw?.aiLogs) ? raw.aiLogs.slice(-MAX_AI_LOGS) : [];
    const scheduled = Array.isArray(raw?.scheduled) ? raw.scheduled.slice(-200) : [];
    return { users, threads, conversations, aiLogs, scheduled, typing: new Map() };
  } catch {
    return empty;
  }
}

const fallback = loadFallbackState();
let savePending = false;

function persistFallbackSoon() {
  if (IS_VERCEL || savePending) return;
  savePending = true;
  setTimeout(() => {
    savePending = false;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(
        STORE_FILE,
        JSON.stringify(
          {
            users: Array.from(fallback.users.values()),
            threads: Object.fromEntries(fallback.threads.entries()),
            conversations: Object.fromEntries(fallback.conversations.entries()),
            aiLogs: fallback.aiLogs,
            scheduled: fallback.scheduled,
          },
          null,
          2
        ),
        "utf8"
      );
    } catch {
      // Ignore fallback write error
    }
  }, 150);
}

// ============================================================================
// Users & Profiles
// ============================================================================

export async function listUsers() {
  const db = await getDb();
  if (db) {
    const docs = await db.collection("users").find({}, { projection: { _id: 0 } }).sort({ name: 1 }).limit(MAX_USERS).toArray();
    return docs;
  }
  return Array.from(fallback.users.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getUser(rawNameOrKey) {
  const key = normalizeKey(rawNameOrKey);
  if (!key) return null;
  const db = await getDb();
  if (db) {
    const doc = await db.collection("users").findOne({ key }, { projection: { _id: 0 } });
    return doc || null;
  }
  return fallback.users.get(key) || null;
}

export async function upsertUser(rawName, profilePatch = null) {
  const name = cleanText(rawName, 30);
  const key = normalizeKey(name);
  if (!key || name.length < 2) return null;

  const now = new Date().toISOString();
  const patch = { lastSeen: now };
  if (profilePatch && typeof profilePatch === "object") {
    if (profilePatch.name !== undefined) {
      const updatedName = cleanText(profilePatch.name, 30);
      if (updatedName.length >= 2) patch.name = updatedName;
    }
    if (profilePatch.handle !== undefined) {
      const cleanHandle = String(profilePatch.handle || "")
        .toLowerCase()
        .replace(/^@+/, "")
        .replace(/[^a-z0-9._]/g, "")
        .slice(0, 24);
      patch.handle = cleanHandle;
    }
    if (profilePatch.phone !== undefined) patch.phone = cleanText(profilePatch.phone, 24);
    if (profilePatch.email !== undefined) patch.email = cleanText(profilePatch.email, 80);
    if (profilePatch.location !== undefined) patch.location = cleanText(profilePatch.location, 60);
    if (profilePatch.bio !== undefined) patch.bio = cleanMultilineText(profilePatch.bio, 160);
    if (profilePatch.interests !== undefined) {
      const list = Array.isArray(profilePatch.interests)
        ? profilePatch.interests
        : String(profilePatch.interests || "").split(",");
      patch.interests = list.map((item) => cleanText(item, 28)).filter(Boolean).slice(0, 12);
    }
    if (profilePatch.avatar !== undefined) {
      const cleaned = cleanAvatarUrl(profilePatch.avatar);
      if (cleaned !== null) patch.avatar = cleaned;
    }
  }

  const db = await getDb();
  if (db) {
    const defaults = {
      key,
      name,
      handle: key,
      avatar: "",
      phone: "",
      email: "",
      location: "",
      bio: "",
      interests: [],
      createdAt: now,
    };
    // Avoid conflict between $set and $setOnInsert for the same field
    for (const k of Object.keys(patch)) {
      if (k in defaults) delete defaults[k];
    }

    const result = await db.collection("users").findOneAndUpdate(
      { key },
      { $set: patch, $setOnInsert: defaults },
      { upsert: true, returnDocument: "after", projection: { _id: 0 } }
    );
    return result;
  }

  if (!fallback.users.has(key) && fallback.users.size >= MAX_USERS) {
    fallback.users.delete(fallback.users.keys().next().value);
  }
  const existing = fallback.users.get(key) || {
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
  const next = { ...existing, ...patch };
  fallback.users.set(key, next);
  persistFallbackSoon();
  return next;
}

export async function deleteUserByKey(rawKey) {
  const key = normalizeKey(rawKey);
  if (!key) return false;

  const db = await getDb();
  if (db) {
    const [res] = await Promise.all([
      db.collection("users").deleteOne({ key }),
      db.collection("conversations").deleteMany({ userKey: key }),
      db.collection("ai_logs").deleteMany({ userKey: key }),
      db.collection("direct_messages").deleteMany({ $or: [{ fromKey: key }, { toKey: key }] }),
      db.collection("scheduled_messages").deleteMany({ $or: [{ fromKey: key }, { toKey: key }] }),
      db.collection("typing_status").deleteMany({ userKey: key }),
    ]);
    return res.deletedCount > 0;
  }

  if (!fallback.users.has(key)) return false;
  fallback.users.delete(key);
  fallback.conversations.delete(key);
  fallback.aiLogs = fallback.aiLogs.filter((l) => l.userKey !== key);
  fallback.scheduled = fallback.scheduled.filter((s) => s.fromKey !== key && s.toKey !== key);
  for (const threadKey of Array.from(fallback.threads.keys())) {
    if (threadKey.split("__").includes(key)) {
      fallback.threads.delete(threadKey);
    }
  }
  for (const tk of Array.from(fallback.typing.keys())) {
    if (tk.includes(key)) fallback.typing.delete(tk);
  }
  persistFallbackSoon();
  return true;
}

// ============================================================================
// Per-User AI Conversations & Persistent Chat History
// ============================================================================

function sanitizeSourceList(list, limit = 8) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => s && typeof s.url === "string" && /^https?:\/\//i.test(s.url))
    .slice(0, limit)
    .map((s) => ({
      title: cleanText(s.title || s.domain || s.url, 160),
      url: s.url.slice(0, 500),
      domain: cleanText(s.domain || "", 80),
      publishedAt: typeof s.publishedAt === "string" ? s.publishedAt.slice(0, 40) : null,
      updatedAt: typeof s.updatedAt === "string" ? s.updatedAt.slice(0, 40) : null,
      retrievedAt: typeof s.retrievedAt === "string" ? s.retrievedAt.slice(0, 40) : null,
      sourceType: cleanText(s.sourceType || "web", 32),
      reliability: cleanText(s.reliability || "standard", 24),
    }));
}

function sanitizeIntelligence(raw) {
  if (!raw || typeof raw !== "object") return null;
  const cmp = raw.comparison && typeof raw.comparison === "object" ? raw.comparison : {};
  return {
    category: cleanText(raw.category || "GENERAL_KNOWLEDGE", 40),
    retrievalStatus: cleanText(raw.retrievalStatus || "skipped", 24),
    retrievedCount: Number.isFinite(Number(raw.retrievedCount)) ? Math.min(20, Math.max(0, Number(raw.retrievedCount))) : 0,
    retrievedAt: typeof raw.retrievedAt === "string" ? raw.retrievedAt.slice(0, 40) : null,
    verificationNote: cleanText(raw.verificationNote || "", 260),
    comparison: {
      applicable: Boolean(cmp.applicable),
      status: cleanText(cmp.status || "not_applicable", 32),
      comparisonNote: cleanText(cmp.comparisonNote || "", 260),
      historicalSources: sanitizeSourceList(cmp.historicalSources, 4),
      currentSources: sanitizeSourceList(cmp.currentSources, 5),
    },
    sources: sanitizeSourceList(raw.sources, 8),
  };
}

function sanitizeConversationMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_MESSAGES_PER_CONVERSATION)
    .map((m) => {
      const hasSafeImage =
        typeof m.image === "string" &&
        m.image.length <= 420_000 &&
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(m.image);
      const intelligence = sanitizeIntelligence(m.intelligence);
      return {
        id: cleanText(m.id || `msg_${Date.now()}`, 64),
        role: m.role,
        content: cleanMultilineText(m.content, 12000),
        ...(hasSafeImage ? { image: m.image } : {}),
        ...(m.model ? { model: cleanText(m.model, 100) } : {}),
        ...(m.isError ? { isError: true } : {}),
        ...(m.usedWebSearch ? { usedWebSearch: true } : {}),
        ...(Array.isArray(m.sources) ? { sources: sanitizeSourceList(m.sources, 8) } : {}),
        ...(intelligence ? { intelligence } : {}),
        timestamp: m.timestamp || new Date().toISOString(),
      };
    });
}

export async function listUserConversations(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return [];

  const db = await getDb();
  if (db) {
    return db
      .collection("conversations")
      .find({ userKey }, { projection: { _id: 0, userKey: 0 } })
      .sort({ updatedAt: -1 })
      .limit(MAX_CONVERSATIONS_PER_USER)
      .toArray();
  }

  return fallback.conversations.get(userKey) || [];
}

export async function saveUserConversation(rawUserName, conversation) {
  const userKey = normalizeKey(rawUserName);
  const convId = cleanText(conversation?.id, 64);
  if (!userKey || !convId) return null;

  const now = new Date().toISOString();
  const cleanConv = {
    id: convId,
    userKey,
    title: cleanText(conversation?.title || "New Conversation", 80),
    createdAt: conversation?.createdAt || now,
    updatedAt: conversation?.updatedAt || now,
    messages: sanitizeConversationMessages(conversation?.messages),
  };

  const db = await getDb();
  if (db) {
    await db.collection("conversations").updateOne(
      { userKey, id: convId },
      { $set: cleanConv },
      { upsert: true }
    );
    const { userKey: _uk, ...publicConv } = cleanConv;
    return publicConv;
  }

  const list = fallback.conversations.get(userKey) || [];
  const idx = list.findIndex((c) => c.id === convId);
  const { userKey: _uk, ...publicConv } = cleanConv;
  if (idx >= 0) list[idx] = publicConv;
  else list.unshift(publicConv);
  list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  fallback.conversations.set(userKey, list.slice(0, MAX_CONVERSATIONS_PER_USER));
  persistFallbackSoon();
  return publicConv;
}

export async function deleteUserConversation(rawUserKey, convId) {
  const userKey = normalizeKey(rawUserKey);
  const cleanId = cleanText(convId, 64);
  if (!userKey || !cleanId) return false;

  const db = await getDb();
  if (db) {
    const res = await db.collection("conversations").deleteOne({ userKey, id: cleanId });
    return res.deletedCount > 0;
  }

  const list = fallback.conversations.get(userKey) || [];
  const next = list.filter((c) => c.id !== cleanId);
  fallback.conversations.set(userKey, next);
  persistFallbackSoon();
  return next.length !== list.length;
}

export async function clearUserConversations(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return false;

  const db = await getDb();
  if (db) {
    await db.collection("conversations").deleteMany({ userKey });
    return true;
  }

  fallback.conversations.set(userKey, []);
  persistFallbackSoon();
  return true;
}

// ============================================================================
// Direct Messages (1-on-1 Shared Threads)
// ============================================================================

export async function getThreadMessages(keyA, keyB) {
  await flushDueScheduledMessages();
  const threadKey = makeThreadKey(keyA, keyB);
  const db = await getDb();
  if (db) {
    const [messages, typing] = await Promise.all([
      db
        .collection("direct_messages")
        .find({ threadKey }, { projection: { _id: 0, threadKey: 0 } })
        .sort({ timestamp: 1 })
        .limit(MAX_MESSAGES_PER_THREAD)
        .toArray(),
      getTypingUsersForUser(keyA),
    ]);
    return { threadKey, messages, typingBy: typing[threadKey] || null };
  }
  const typing = await getTypingUsersForUser(keyA);
  return { threadKey, messages: fallback.threads.get(threadKey) || [], typingBy: typing[threadKey] || null };
}

export async function getInboxForUser(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return null;

  await flushDueScheduledMessages();
  const db = await getDb();
  if (db) {
    const [users, allMsgs, typing, scheduled] = await Promise.all([
      listUsers(),
      db
        .collection("direct_messages")
        .find({ $or: [{ fromKey: userKey }, { toKey: userKey }] }, { projection: { _id: 0 } })
        .sort({ timestamp: 1 })
        .limit(500)
        .toArray(),
      getTypingUsersForUser(userKey),
      listScheduledForUser(userKey),
    ]);

    const grouped = new Map();
    for (const msg of allMsgs) {
      const { threadKey, ...cleanMsg } = msg;
      const list = grouped.get(threadKey) || [];
      list.push(cleanMsg);
      grouped.set(threadKey, list);
    }

    return {
      users,
      threads: Array.from(grouped.entries()).map(([threadKey, messages]) => ({ threadKey, messages })),
      typing,
      scheduled,
    };
  }

  const userThreads = [];
  for (const [threadKey, messages] of fallback.threads.entries()) {
    if (!threadKey.split("__").includes(userKey)) continue;
    userThreads.push({ threadKey, messages });
  }
  return {
    users: await listUsers(),
    threads: userThreads,
    typing: await getTypingUsersForUser(userKey),
    scheduled: await listScheduledForUser(userKey),
  };
}

export async function addDirectMessage(fromName, toName, rawText, media = {}) {
  const from = await upsertUser(fromName);
  const to = await upsertUser(toName);
  const text = cleanMultilineText(rawText, 1000);
  const image = cleanDmImageUrl(media?.image);
  const audio = cleanDmAudioUrl(media?.audio);
  const audioDuration = cleanAudioDuration(media?.audioDuration);

  if (!from || !to) return { error: "Valid sender and recipient names are required (2–30 chars)." };
  if (from.key === to.key) return { error: "Choose a friend other than yourself to send a message." };
  if (image === null) return { error: "Image must be a PNG, JPEG, WebP, or GIF under 340 KB." };
  if (audio === null) return { error: "Voice message must be a valid audio recording under 480 KB." };
  if (!text && !image && !audio) return { error: "Message text, image, or voice note is required." };

  const threadKey = makeThreadKey(from.key, to.key);
  const message = {
    id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fromKey: from.key,
    fromName: from.name,
    toKey: to.key,
    toName: to.name,
    text,
    ...(image ? { image } : {}),
    ...(audio ? { audio, ...(audioDuration !== null ? { audioDuration } : {}) } : {}),
    timestamp: new Date().toISOString(),
  };

  // Clear sender's typing indicator on send
  setTypingStatus(from.key, to.key, false).catch(() => {});

  const db = await getDb();
  if (db) {
    await db.collection("direct_messages").insertOne({ threadKey, ...message });
    return { threadKey, message };
  }

  const list = fallback.threads.get(threadKey) || [];
  list.push(message);
  if (list.length > MAX_MESSAGES_PER_THREAD) list.splice(0, list.length - MAX_MESSAGES_PER_THREAD);
  fallback.threads.set(threadKey, list);
  persistFallbackSoon();
  return { threadKey, message };
}

// ============================================================================
// Live Typing Indicators (Cross-Device MongoDB + Fallback)
// ============================================================================

export async function setTypingStatus(rawFrom, rawTo, isTyping = false) {
  const fromKey = normalizeKey(rawFrom);
  const toKey = normalizeKey(rawTo);
  if (!fromKey || !toKey || fromKey === toKey) return false;
  const threadKey = makeThreadKey(fromKey, toKey);
  const now = Date.now();

  const db = await getDb();
  if (db) {
    if (isTyping) {
      await db.collection("typing_status").updateOne(
        { threadKey, userKey: fromKey },
        { $set: { threadKey, userKey: fromKey, updatedAt: now } },
        { upsert: true }
      );
    } else {
      await db.collection("typing_status").deleteOne({ threadKey, userKey: fromKey });
    }
    return true;
  }

  const key = `${threadKey}::${fromKey}`;
  if (isTyping) {
    fallback.typing.set(key, { threadKey, userKey: fromKey, updatedAt: now });
  } else {
    fallback.typing.delete(key);
  }
  return true;
}

export async function getTypingUsersForUser(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return {};
  const cutoff = Date.now() - TYPING_TTL_MS;
  const result = {};

  const db = await getDb();
  if (db) {
    const docs = await db
      .collection("typing_status")
      .find({ updatedAt: { $gte: cutoff }, userKey: { $ne: userKey } }, { projection: { _id: 0 } })
      .toArray();
    for (const d of docs) {
      if (d.threadKey?.split("__").includes(userKey)) {
        result[d.threadKey] = d.userKey;
      }
    }
    return result;
  }

  for (const [k, v] of fallback.typing.entries()) {
    if (v.updatedAt < cutoff) {
      fallback.typing.delete(k);
      continue;
    }
    if (v.userKey !== userKey && v.threadKey.split("__").includes(userKey)) {
      result[v.threadKey] = v.userKey;
    }
  }
  return result;
}

// ============================================================================
// Scheduled Direct Messages (Long-Press Send)
// ============================================================================

export async function scheduleDirectMessage(fromName, toName, payload = {}) {
  const from = await upsertUser(fromName);
  const to = await upsertUser(toName);
  const text = cleanMultilineText(payload?.text, 1000);
  const image = cleanDmImageUrl(payload?.image);
  const audio = cleanDmAudioUrl(payload?.audio);
  const audioDuration = cleanAudioDuration(payload?.audioDuration);
  const deliverAtDate = new Date(payload?.deliverAt || "");

  if (!from || !to) return { error: "Valid sender and recipient names are required." };
  if (from.key === to.key) return { error: "Choose a friend other than yourself." };
  if (image === null) return { error: "Image must be a PNG, JPEG, WebP, or GIF under 340 KB." };
  if (audio === null) return { error: "Voice message must be a valid audio recording under 480 KB." };
  if (!text && !image && !audio) return { error: "Message text, image, or voice note is required." };
  if (Number.isNaN(deliverAtDate.getTime())) return { error: "Please choose a valid delivery date and time." };

  const diffMs = deliverAtDate.getTime() - Date.now();
  if (diffMs < 5000) return { error: "Scheduled time must be at least a few seconds in the future." };
  if (diffMs > MAX_SCHEDULE_FUTURE_MS) return { error: "Scheduled time cannot be more than 30 days ahead." };

  const threadKey = makeThreadKey(from.key, to.key);
  const item = {
    id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    threadKey,
    fromKey: from.key,
    fromName: from.name,
    toKey: to.key,
    toName: to.name,
    text,
    ...(image ? { image } : {}),
    ...(audio ? { audio, ...(audioDuration !== null ? { audioDuration } : {}) } : {}),
    deliverAt: deliverAtDate.toISOString(),
    createdAt: new Date().toISOString(),
  };

  const db = await getDb();
  if (db) {
    await db.collection("scheduled_messages").insertOne({ ...item });
    return {
      scheduled: {
        id: item.id,
        threadKey: item.threadKey,
        toKey: item.toKey,
        toName: item.toName,
        text: item.text,
        hasImage: Boolean(item.image),
        hasAudio: Boolean(item.audio),
        deliverAt: item.deliverAt,
      },
    };
  }

  fallback.scheduled.push(item);
  persistFallbackSoon();
  return {
    scheduled: {
      id: item.id,
      threadKey: item.threadKey,
      toKey: item.toKey,
      toName: item.toName,
      text: item.text,
      hasImage: Boolean(item.image),
      hasAudio: Boolean(item.audio),
      deliverAt: item.deliverAt,
    },
  };
}

export async function listScheduledForUser(rawUserKey) {
  const userKey = normalizeKey(rawUserKey);
  if (!userKey) return [];
  const db = await getDb();
  const docs = db
    ? await db
        .collection("scheduled_messages")
        .find({ fromKey: userKey }, { projection: { _id: 0, image: 0, audio: 0 } })
        .sort({ deliverAt: 1 })
        .limit(40)
        .toArray()
    : fallback.scheduled.filter((s) => s.fromKey === userKey).sort((a, b) => a.deliverAt.localeCompare(b.deliverAt));

  return docs.map((d) => ({
    id: d.id,
    threadKey: d.threadKey,
    toKey: d.toKey,
    toName: d.toName,
    text: d.text || "",
    hasImage: Boolean(d.image || d.hasImage),
    hasAudio: Boolean(d.audio || d.hasAudio),
    deliverAt: d.deliverAt,
  }));
}

export async function cancelScheduledMessage(rawUserKey, id) {
  const userKey = normalizeKey(rawUserKey);
  const cleanId = cleanText(id, 64);
  if (!userKey || !cleanId) return false;
  const db = await getDb();
  if (db) {
    const res = await db.collection("scheduled_messages").deleteOne({ id: cleanId, fromKey: userKey });
    return res.deletedCount > 0;
  }
  const idx = fallback.scheduled.findIndex((s) => s.id === cleanId && s.fromKey === userKey);
  if (idx < 0) return false;
  fallback.scheduled.splice(idx, 1);
  persistFallbackSoon();
  return true;
}

/**
 * Atomically move any scheduled messages whose deliverAt <= now into direct_messages.
 */
export async function flushDueScheduledMessages() {
  const nowIso = new Date().toISOString();
  const db = await getDb();
  let deliveredCount = 0;

  if (db) {
    for (let i = 0; i < 15; i++) {
      const due = await db.collection("scheduled_messages").findOneAndDelete(
        { deliverAt: { $lte: nowIso } },
        { sort: { deliverAt: 1 } }
      );
      if (!due) break;
      const msg = {
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        threadKey: due.threadKey,
        fromKey: due.fromKey,
        fromName: due.fromName,
        toKey: due.toKey,
        toName: due.toName,
        text: due.text || "",
        ...(due.image ? { image: due.image } : {}),
        ...(due.audio ? { audio: due.audio, ...(due.audioDuration !== undefined ? { audioDuration: due.audioDuration } : {}) } : {}),
        scheduledFrom: due.deliverAt,
        timestamp: nowIso,
      };
      await db.collection("direct_messages").insertOne(msg);
      deliveredCount++;
    }
    return deliveredCount;
  }

  const remaining = [];
  for (const s of fallback.scheduled) {
    if (s.deliverAt <= nowIso) {
      const list = fallback.threads.get(s.threadKey) || [];
      list.push({
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fromKey: s.fromKey,
        fromName: s.fromName,
        toKey: s.toKey,
        toName: s.toName,
        text: s.text || "",
        ...(s.image ? { image: s.image } : {}),
        ...(s.audio ? { audio: s.audio, ...(s.audioDuration !== undefined ? { audioDuration: s.audioDuration } : {}) } : {}),
        scheduledFrom: s.deliverAt,
        timestamp: nowIso,
      });
      if (list.length > MAX_MESSAGES_PER_THREAD) list.splice(0, list.length - MAX_MESSAGES_PER_THREAD);
      fallback.threads.set(s.threadKey, list);
      deliveredCount++;
    } else {
      remaining.push(s);
    }
  }
  if (deliveredCount > 0) {
    fallback.scheduled = remaining;
    persistFallbackSoon();
  }
  return deliveredCount;
}

// ============================================================================
// AI Interaction Audit Logs (Admin Console)
// ============================================================================

export async function recordAiInteraction({ userName, conversationId, userMessage, assistantMessage, model, usedWebSearch = false, hasImage = false, sources = [] }) {
  const user = await upsertUser(userName || "Guest");
  const entry = {
    id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userKey: user?.key || "guest",
    userName: user?.name || cleanText(userName || "Guest", 30),
    conversationId: cleanText(conversationId || "default", 64),
    userMessage: cleanMultilineText(userMessage, 4000),
    assistantMessage: cleanMultilineText(assistantMessage, 8000),
    model: cleanText(model || "openrouter/free", 100),
    usedWebSearch: Boolean(usedWebSearch),
    hasImage: Boolean(hasImage),
    sources: Array.isArray(sources) ? sources.slice(0, 5) : [],
    timestamp: new Date().toISOString(),
  };

  const db = await getDb();
  if (db) {
    await db.collection("ai_logs").insertOne(entry);
    return stripMongoId(entry);
  }

  fallback.aiLogs.push(entry);
  if (fallback.aiLogs.length > MAX_AI_LOGS) fallback.aiLogs.splice(0, fallback.aiLogs.length - MAX_AI_LOGS);
  persistFallbackSoon();
  return entry;
}

export async function deleteAiLogById(id) {
  const db = await getDb();
  if (db) {
    const res = await db.collection("ai_logs").deleteOne({ id });
    return res.deletedCount > 0;
  }

  const idx = fallback.aiLogs.findIndex((item) => item.id === id);
  if (idx < 0) return false;
  fallback.aiLogs.splice(idx, 1);
  persistFallbackSoon();
  return true;
}

// ============================================================================
// Admin Console Full Overview Snapshot
// ============================================================================

export async function getAdminOverview() {
  const db = await getDb();
  let allUsers = [];
  let aiLogs = [];
  let allThreads = [];
  let totalDirectMessages = 0;

  if (db) {
    const [uDocs, logDocs, dmDocs] = await Promise.all([
      db.collection("users").find({}, { projection: { _id: 0 } }).sort({ name: 1 }).limit(MAX_USERS).toArray(),
      db.collection("ai_logs").find({}, { projection: { _id: 0 } }).sort({ timestamp: -1 }).limit(MAX_AI_LOGS).toArray(),
      db.collection("direct_messages").find({}, { projection: { _id: 0 } }).sort({ timestamp: 1 }).limit(1000).toArray(),
    ]);

    allUsers = uDocs;
    aiLogs = logDocs;
    totalDirectMessages = dmDocs.length;

    const userNameMap = new Map(allUsers.map((u) => [u.key, u.name]));
    const grouped = new Map();
    for (const dm of dmDocs) {
      const list = grouped.get(dm.threadKey) || [];
      const { threadKey, ...cleanDm } = dm;
      list.push(cleanDm);
      grouped.set(threadKey, list);
    }

    for (const [threadKey, messages] of grouped.entries()) {
      const [a, b] = threadKey.split("__");
      allThreads.push({
        threadKey,
        participants: [userNameMap.get(a) || a, userNameMap.get(b) || b],
        messages,
        lastTimestamp: messages[messages.length - 1]?.timestamp || "",
      });
    }
  } else {
    allUsers = Array.from(fallback.users.values()).sort((a, b) => a.name.localeCompare(b.name));
    aiLogs = [...fallback.aiLogs].reverse();
    for (const [threadKey, messages] of fallback.threads.entries()) {
      totalDirectMessages += messages.length;
      const [a, b] = threadKey.split("__");
      allThreads.push({
        threadKey,
        participants: [fallback.users.get(a)?.name || a, fallback.users.get(b)?.name || b],
        messages,
        lastTimestamp: messages[messages.length - 1]?.timestamp || "",
      });
    }
  }

  allThreads.sort((x, y) => String(y.lastTimestamp).localeCompare(String(x.lastTimestamp)));

  const aiCounts = new Map();
  const dmCounts = new Map();
  for (const log of aiLogs) {
    aiCounts.set(log.userKey, (aiCounts.get(log.userKey) || 0) + 1);
  }
  for (const t of allThreads) {
    const [a, b] = t.threadKey.split("__");
    dmCounts.set(a, (dmCounts.get(a) || 0) + t.messages.length);
    dmCounts.set(b, (dmCounts.get(b) || 0) + t.messages.length);
  }

  const enrichedUsers = allUsers.map((u) => ({
    ...u,
    aiChatCount: aiCounts.get(u.key) || 0,
    directMessageCount: dmCounts.get(u.key) || 0,
  }));

  return {
    stats: {
      totalUsers: enrichedUsers.length,
      totalAiInteractions: aiLogs.length,
      totalDirectThreads: allThreads.length,
      totalDirectMessages,
      databaseMode: db ? "mongodb" : "local-fallback",
      serverTime: new Date().toISOString(),
    },
    users: enrichedUsers,
    aiLogs,
    directThreads: allThreads,
  };
}

/**
 * Return the complete dossier for a single user:
 * profile, activity metrics, saved AI conversations, AI audit logs, and DM threads.
 */
export async function getAdminUserDetail(rawKey) {
  const key = normalizeKey(rawKey);
  if (!key) return null;

  const user = await getUser(key);
  if (!user) return null;

  const db = await getDb();
  let conversations = [];
  let aiLogs = [];
  let directThreads = [];
  let sentCount = 0;
  let receivedCount = 0;

  if (db) {
    const [convDocs, logDocs, dmDocs, userDocs] = await Promise.all([
      db.collection("conversations").find({ userKey: key }, { projection: { _id: 0, userKey: 0 } }).sort({ updatedAt: -1 }).limit(100).toArray(),
      db.collection("ai_logs").find({ userKey: key }, { projection: { _id: 0 } }).sort({ timestamp: -1 }).limit(200).toArray(),
      db.collection("direct_messages").find({ $or: [{ fromKey: key }, { toKey: key }] }, { projection: { _id: 0 } }).sort({ timestamp: 1 }).limit(500).toArray(),
      db.collection("users").find({}, { projection: { _id: 0, key: 1, name: 1, avatar: 1, handle: 1 } }).toArray(),
    ]);

    conversations = convDocs;
    aiLogs = logDocs;

    const userMap = new Map(userDocs.map((u) => [u.key, u]));
    const grouped = new Map();
    for (const dm of dmDocs) {
      if (dm.fromKey === key) sentCount++;
      else receivedCount++;
      const list = grouped.get(dm.threadKey) || [];
      const { threadKey, ...cleanDm } = dm;
      list.push(cleanDm);
      grouped.set(threadKey, list);
    }

    for (const [threadKey, messages] of grouped.entries()) {
      const [a, b] = threadKey.split("__");
      const friendKey = a === key ? b : a;
      const friendInfo = userMap.get(friendKey);
      directThreads.push({
        threadKey,
        friendKey,
        friendName: friendInfo?.name || friendKey,
        friendHandle: friendInfo?.handle || friendKey,
        friendAvatar: friendInfo?.avatar || "",
        messages,
        lastTimestamp: messages[messages.length - 1]?.timestamp || "",
      });
    }
  } else {
    conversations = fallback.conversations.get(key) || [];
    aiLogs = fallback.aiLogs.filter((l) => l.userKey === key).reverse();
    for (const [threadKey, messages] of fallback.threads.entries()) {
      if (!threadKey.split("__").includes(key)) continue;
      const [a, b] = threadKey.split("__");
      const friendKey = a === key ? b : a;
      messages.forEach((m) => {
        if (m.fromKey === key) sentCount++;
        else receivedCount++;
      });
      directThreads.push({
        threadKey,
        friendKey,
        friendName: fallback.users.get(friendKey)?.name || friendKey,
        friendHandle: fallback.users.get(friendKey)?.handle || friendKey,
        friendAvatar: fallback.users.get(friendKey)?.avatar || "",
        messages,
        lastTimestamp: messages[messages.length - 1]?.timestamp || "",
      });
    }
  }

  directThreads.sort((x, y) => String(y.lastTimestamp).localeCompare(String(x.lastTimestamp)));

  const imageCount = aiLogs.filter((l) => l.hasImage).length;
  const webSearchCount = aiLogs.filter((l) => l.usedWebSearch).length;

  return {
    user,
    stats: {
      savedConversations: conversations.length,
      totalAiTurns: aiLogs.length,
      directThreads: directThreads.length,
      dmsSent: sentCount,
      dmsReceived: receivedCount,
      imagesAnalyzed: imageCount,
      webSearches: webSearchCount,
    },
    conversations,
    aiLogs,
    directThreads,
  };
}
