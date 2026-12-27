import { Router } from "express";
import {
  listUsers,
  upsertUser,
  getInboxForUser,
  getThreadMessages,
  addDirectMessage,
  setTypingStatus,
  scheduleDirectMessage,
  cancelScheduledMessage,
  listUserConversations,
  saveUserConversation,
  deleteUserConversation,
  clearUserConversations,
  normalizeKey,
  cleanAvatarUrl,
} from "../services/storeService.js";

const router = Router();

// GET /api/users — list all registered operator accounts (safe public profile fields)
router.get("/users", async (_req, res, next) => {
  try {
    const users = await listUsers();
    res.status(200).json({ success: true, data: { users } });
  } catch (error) {
    next(error);
  }
});

// POST /api/users/register — register/ping an operator account
router.post("/users/register", async (req, res, next) => {
  try {
    const record = await upsertUser(req.body?.name);
    if (!record) {
      return res.status(400).json({
        success: false,
        error: { message: "Name must be between 2 and 30 characters with letters or numbers." },
      });
    }
    const users = await listUsers();
    return res.status(200).json({
      success: true,
      data: { user: record, users },
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/users/profile — update normal user's profile picture, phone, email, bio, location & interests
router.post("/users/profile", async (req, res, next) => {
  try {
    const body = req.body || {};
    const targetName = body.originalName || body.name;
    if (!targetName || !normalizeKey(targetName)) {
      return res.status(400).json({
        success: false,
        error: { message: "A valid user name is required." },
      });
    }

    if (body.avatar !== undefined && cleanAvatarUrl(body.avatar) === null) {
      return res.status(400).json({
        success: false,
        error: { message: "Profile image must be a lightweight PNG, JPEG, WebP, or GIF under 90 KB." },
      });
    }

    const updated = await upsertUser(targetName, {
      name: body.name,
      handle: body.handle,
      phone: body.phone,
      email: body.email,
      location: body.location,
      bio: body.bio,
      interests: body.interests,
      ...(body.avatar !== undefined ? { avatar: body.avatar } : {}),
    });

    if (!updated) {
      return res.status(400).json({
        success: false,
        error: { message: "Invalid profile details provided." },
      });
    }

    const users = await listUsers();
    return res.status(200).json({
      success: true,
      data: { user: updated, users },
    });
  } catch (error) {
    return next(error);
  }
});

// ---- Persistent Per-User AI Chat History (MongoDB) ----

// GET /api/history?user=<name>
router.get("/history", async (req, res, next) => {
  try {
    const userKey = normalizeKey(req.query?.user);
    if (!userKey) {
      return res.status(400).json({
        success: false,
        error: { message: "Valid 'user' query parameter is required." },
      });
    }
    const conversations = await listUserConversations(userKey);
    return res.status(200).json({ success: true, data: { conversations } });
  } catch (error) {
    return next(error);
  }
});

// POST /api/history — save or update a conversation thread for a user
router.post("/history", async (req, res, next) => {
  try {
    const userName = req.body?.user;
    const conversation = req.body?.conversation;
    if (!userName || !normalizeKey(userName) || !conversation?.id) {
      return res.status(400).json({
        success: false,
        error: { message: "Valid 'user' and 'conversation' (with id) are required." },
      });
    }
    const saved = await saveUserConversation(userName, conversation);
    return res.status(200).json({ success: true, data: { conversation: saved } });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/history/:id?user=<name>
router.delete("/history/:id", async (req, res, next) => {
  try {
    const userKey = normalizeKey(req.query?.user);
    if (!userKey) {
      return res.status(400).json({
        success: false,
        error: { message: "Valid 'user' query parameter is required." },
      });
    }
    const deleted = await deleteUserConversation(userKey, req.params.id);
    return res.status(200).json({ success: true, data: { deleted } });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/history?user=<name> — clear all AI chat history for one user
router.delete("/history", async (req, res, next) => {
  try {
    const userKey = normalizeKey(req.query?.user);
    if (!userKey) {
      return res.status(400).json({
        success: false,
        error: { message: "Valid 'user' query parameter is required." },
      });
    }
    await clearUserConversations(userKey);
    return res.status(200).json({ success: true, data: { cleared: true } });
  } catch (error) {
    return next(error);
  }
});

// ---- Direct Messages (Instagram-style Shared 1-on-1 DMs) ----

// GET /api/messages/inbox?user=<key>
router.get("/messages/inbox", async (req, res, next) => {
  try {
    const inbox = await getInboxForUser(req.query?.user);
    if (!inbox) {
      return res.status(400).json({
        success: false,
        error: { message: "Valid 'user' query parameter is required." },
      });
    }
    return res.status(200).json({ success: true, data: inbox });
  } catch (error) {
    return next(error);
  }
});

// GET /api/messages?user=<name>&friend=<name>
router.get("/messages", async (req, res, next) => {
  try {
    const userKey = normalizeKey(req.query?.user);
    const friendKey = normalizeKey(req.query?.friend);
    if (!userKey || !friendKey) {
      return res.status(400).json({
        success: false,
        error: { message: "Both 'user' and 'friend' query parameters are required." },
      });
    }
    const data = await getThreadMessages(userKey, friendKey);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

// POST /api/messages (supports text, image, and/or voice note)
router.post("/messages", async (req, res, next) => {
  try {
    const result = await addDirectMessage(req.body?.from, req.body?.to, req.body?.text, {
      image: req.body?.image,
      audio: req.body?.audio,
      audioDuration: req.body?.audioDuration,
    });
    if (result.error) {
      return res.status(400).json({
        success: false,
        error: { message: result.error },
      });
    }
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
});

// POST /api/messages/typing — update live typing heartbeat
router.post("/messages/typing", async (req, res, next) => {
  try {
    const ok = await setTypingStatus(req.body?.from, req.body?.to, Boolean(req.body?.typing));
    return res.status(200).json({ success: true, data: { updated: ok } });
  } catch (error) {
    return next(error);
  }
});

// POST /api/messages/schedule — schedule a message for future delivery (long-press Send)
router.post("/messages/schedule", async (req, res, next) => {
  try {
    const result = await scheduleDirectMessage(req.body?.from, req.body?.to, {
      text: req.body?.text,
      image: req.body?.image,
      audio: req.body?.audio,
      audioDuration: req.body?.audioDuration,
      deliverAt: req.body?.deliverAt,
    });
    if (result.error) {
      return res.status(400).json({
        success: false,
        error: { message: result.error },
      });
    }
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/messages/schedule/:id?user=<key> — cancel a pending scheduled message
router.delete("/messages/schedule/:id", async (req, res, next) => {
  try {
    const userKey = normalizeKey(req.query?.user);
    if (!userKey) {
      return res.status(400).json({ success: false, error: { message: "Valid 'user' query parameter is required." } });
    }
    const deleted = await cancelScheduledMessage(userKey, req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: { message: "Scheduled message not found." } });
    }
    return res.status(200).json({ success: true, data: { deleted: req.params.id } });
  } catch (error) {
    return next(error);
  }
});

export default router;
