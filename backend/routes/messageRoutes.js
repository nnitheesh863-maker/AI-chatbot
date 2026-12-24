import { Router } from "express";

const router = Router();

// In-memory store for active server sessions (frontend also mirrors to localStorage).
// For permanent cross-device persistence on Vercel serverless, connect a database like Supabase/Redis.
const users = new Map(); // userKey -> { key, name, lastSeen }
const threads = new Map(); // sortedPairKey -> Array<{ id, fromKey, fromName, toKey, toName, text, timestamp }>

const MAX_USERS = 200;
const MAX_MESSAGES_PER_THREAD = 120;
const MAX_NAME_LEN = 30;
const MAX_TEXT_LEN = 1000;

function normalizeKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

function cleanDisplayName(name) {
  return String(name || "").replace(/\0/g, "").replace(/\s+/g, " ").trim();
}

function makeThreadKey(keyA, keyB) {
  return [keyA, keyB].sort().join("__");
}

function upsertUser(rawName) {
  const name = cleanDisplayName(rawName);
  const key = normalizeKey(name);
  if (!key || name.length < 2 || name.length > MAX_NAME_LEN) return null;

  if (!users.has(key) && users.size >= MAX_USERS) {
    const oldestKey = users.keys().next().value;
    users.delete(oldestKey);
  }
  const existing = users.get(key);
  const record = {
    key,
    name: existing?.name || name,
    lastSeen: new Date().toISOString(),
  };
  users.set(key, record);
  return record;
}

// GET /api/users — list registered operator names
router.get("/users", (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      users: Array.from(users.values()).sort((a, b) => a.name.localeCompare(b.name)),
    },
  });
});

// POST /api/users/register — register/ping an operator name
router.post("/users/register", (req, res) => {
  const record = upsertUser(req.body?.name);
  if (!record) {
    return res.status(400).json({
      success: false,
      error: { message: "Name must be between 2 and 30 characters with letters or numbers." },
    });
  }
  return res.status(200).json({
    success: true,
    data: {
      user: record,
      users: Array.from(users.values()).sort((a, b) => a.name.localeCompare(b.name)),
    },
  });
});

// GET /api/messages/inbox?user=<key> — return all threads & summaries for a user
router.get("/messages/inbox", (req, res) => {
  const userKey = normalizeKey(req.query?.user);
  if (!userKey) {
    return res.status(400).json({
      success: false,
      error: { message: "Valid 'user' query parameter is required." },
    });
  }

  const userThreads = [];
  for (const [threadKey, msgs] of threads.entries()) {
    if (!threadKey.split("__").includes(userKey)) continue;
    userThreads.push({ threadKey, messages: msgs });
  }

  return res.status(200).json({
    success: true,
    data: {
      users: Array.from(users.values()),
      threads: userThreads,
    },
  });
});

// GET /api/messages?user=<name>&friend=<name> — fetch 1-on-1 DM thread
router.get("/messages", (req, res) => {
  const userKey = normalizeKey(req.query?.user);
  const friendKey = normalizeKey(req.query?.friend);
  if (!userKey || !friendKey) {
    return res.status(400).json({
      success: false,
      error: { message: "Both 'user' and 'friend' query parameters are required." },
    });
  }

  const threadKey = makeThreadKey(userKey, friendKey);
  return res.status(200).json({
    success: true,
    data: {
      threadKey,
      messages: threads.get(threadKey) || [],
    },
  });
});

// POST /api/messages — send a direct message visible to both sender and recipient
router.post("/messages", (req, res) => {
  const from = upsertUser(req.body?.from);
  const to = upsertUser(req.body?.to);
  const text = String(req.body?.text || "").replace(/\0/g, "").trim();

  if (!from || !to) {
    return res.status(400).json({
      success: false,
      error: { message: "Valid sender and recipient names are required (2–30 chars)." },
    });
  }
  if (from.key === to.key) {
    return res.status(400).json({
      success: false,
      error: { message: "Choose a friend other than yourself to send a message." },
    });
  }
  if (!text || text.length > MAX_TEXT_LEN) {
    return res.status(400).json({
      success: false,
      error: { message: `Message must be between 1 and ${MAX_TEXT_LEN} characters.` },
    });
  }

  const threadKey = makeThreadKey(from.key, to.key);
  const list = threads.get(threadKey) || [];
  const msg = {
    id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fromKey: from.key,
    fromName: from.name,
    toKey: to.key,
    toName: to.name,
    text,
    timestamp: new Date().toISOString(),
  };

  list.push(msg);
  if (list.length > MAX_MESSAGES_PER_THREAD) {
    list.splice(0, list.length - MAX_MESSAGES_PER_THREAD);
  }
  threads.set(threadKey, list);

  return res.status(201).json({
    success: true,
    data: { threadKey, message: msg },
  });
});

export default router;
