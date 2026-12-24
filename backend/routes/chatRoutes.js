import { Router } from "express";
import { handleChat, handleHealth } from "../controllers/chatController.js";

const router = Router();

router.get("/health", handleHealth);
router.post("/chat", handleChat);

export default router;
