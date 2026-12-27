import { Router } from "express";
import {
  isAdminConfigured,
  verifyAdminPassword,
  issueAdminToken,
  requireAdmin,
} from "../config/adminAuth.js";
import {
  getAdminOverview,
  getAdminUserDetail,
  deleteUserByKey,
  deleteAiLogById,
} from "../services/storeService.js";

const router = Router();

// POST /api/admin/login — authenticate admin with ADMIN_PASSWORD
router.post("/admin/login", (req, res) => {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      success: false,
      error: {
        message: "Admin password is not configured. Set ADMIN_PASSWORD in backend/.env (or Vercel env vars).",
      },
    });
  }

  const password = String(req.body?.password || "");
  if (!verifyAdminPassword(password)) {
    return res.status(401).json({
      success: false,
      error: { message: "Invalid admin password." },
    });
  }

  const token = issueAdminToken();
  return res.status(200).json({
    success: true,
    data: { token },
  });
});

// GET /api/admin/overview — full snapshot of all accounts, AI chats & direct messages
router.get("/admin/overview", requireAdmin, async (_req, res, next) => {
  try {
    const data = await getAdminOverview();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

// GET /api/admin/export — downloadable JSON audit export
router.get("/admin/export", requireAdmin, async (_req, res, next) => {
  try {
    const snapshot = await getAdminOverview();
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="jarvis-admin-audit-${new Date().toISOString().slice(0, 10)}.json"`);
    return res.status(200).send(JSON.stringify(snapshot, null, 2));
  } catch (error) {
    return next(error);
  }
});

// GET /api/admin/users/:key — complete dossier for a single user
router.get("/admin/users/:key", requireAdmin, async (req, res, next) => {
  try {
    const detail = await getAdminUserDetail(req.params.key);
    if (!detail) {
      return res.status(404).json({
        success: false,
        error: { message: "User account not found." },
      });
    }
    return res.status(200).json({ success: true, data: detail });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/admin/users/:key — remove an account from directory & its chats
router.delete("/admin/users/:key", requireAdmin, async (req, res, next) => {
  try {
    const deleted = await deleteUserByKey(req.params.key);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: { message: "User account not found." },
      });
    }
    return res.status(200).json({ success: true, data: { deleted: req.params.key } });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/admin/ai-logs/:id — remove a single AI interaction log
router.delete("/admin/ai-logs/:id", requireAdmin, async (req, res, next) => {
  try {
    const deleted = await deleteAiLogById(req.params.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: { message: "AI log entry not found." },
      });
    }
    return res.status(200).json({ success: true, data: { deleted: req.params.id } });
  } catch (error) {
    return next(error);
  }
});

export default router;
