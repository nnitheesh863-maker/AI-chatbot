import { Router } from "express";
import {
  isAdminConfigured,
  verifyAdminPassword,
  issueAdminToken,
  requireAdmin,
} from "../config/adminAuth.js";
import {
  getAdminOverview,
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
router.get("/admin/overview", requireAdmin, (_req, res) => {
  return res.status(200).json({
    success: true,
    data: getAdminOverview(),
  });
});

// GET /api/admin/export — downloadable JSON audit export
router.get("/admin/export", requireAdmin, (_req, res) => {
  const snapshot = getAdminOverview();
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="jarvis-admin-audit-${new Date().toISOString().slice(0, 10)}.json"`);
  return res.status(200).send(JSON.stringify(snapshot, null, 2));
});

// DELETE /api/admin/users/:key — remove an account from directory
router.delete("/admin/users/:key", requireAdmin, (req, res) => {
  const deleted = deleteUserByKey(req.params.key);
  if (!deleted) {
    return res.status(404).json({
      success: false,
      error: { message: "User account not found." },
    });
  }
  return res.status(200).json({ success: true, data: { deleted: req.params.key } });
});

// DELETE /api/admin/ai-logs/:id — remove a single AI interaction log
router.delete("/admin/ai-logs/:id", requireAdmin, (req, res) => {
  const deleted = deleteAiLogById(req.params.id);
  if (!deleted) {
    return res.status(404).json({
      success: false,
      error: { message: "AI log entry not found." },
    });
  }
  return res.status(200).json({ success: true, data: { deleted: req.params.id } });
});

export default router;
