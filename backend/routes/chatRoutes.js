import { Router } from "express";
import {
  handleChat,
  handleHealth,
  handleLiveTime,
  handleLiveScrape,
} from "../controllers/chatController.js";

const router = Router();

router.get("/health", handleHealth);
router.get("/live/time", handleLiveTime);
router.get("/live/scrape", handleLiveScrape);
router.post("/chat", handleChat);

export default router;
