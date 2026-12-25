import { Router } from "express";
import {
  listUsers,
  upsertUser,
  getInboxForUser,
  getThreadMessages,
  addDirectMessage,
  normalizeKey,
  cleanAvatarUrl,
} from "../services/storeService.js";

const router = Router();

// GET /api/users — list all registered operator accounts (safe public profile fields)
router.get("/users", (_req, res) => {
  res.status(200).json({
    success: true,
    data: { users: listUsers() },
  });
});

// POST /api/users/register — register/ping an operator account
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
      users: listUsers(),
    },
  });
});

// POST /api/users/profile — update normal user's profile picture, phone, email, bio, location & interests
router.post("/users/profile", (req, res) => {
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
      error: { message: "Profile image must be a PNG, JPEG, WebP, or GIF under 130 KB." },
    });
  }

  const updated = upsertUser(targetName, {
    name: body.name,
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

  return res.status(200).json({
    success: true,
    data: {
      user: updated,
      users: listUsers(),
    },
  });
});

// GET /api/messages/inbox?user=<key> — return all threads & users for an operator
router.get("/messages/inbox", (req, res) => {
  const inbox = getInboxForUser(req.query?.user);
  if (!inbox) {
    return res.status(400).json({
      success: false,
      error: { message: "Valid 'user' query parameter is required." },
    });
  }
  return res.status(200).json({ success: true, data: inbox });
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
  return res.status(200).json({
    success: true,
    data: getThreadMessages(userKey, friendKey),
  });
});

// POST /api/messages — send a direct message visible to both sender and recipient
router.post("/messages", (req, res) => {
  const result = addDirectMessage(req.body?.from, req.body?.to, req.body?.text);
  if (result.error) {
    return res.status(400).json({
      success: false,
      error: { message: result.error },
    });
  }
  return res.status(201).json({
    success: true,
    data: result,
  });
});

export default router;
