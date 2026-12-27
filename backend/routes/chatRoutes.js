import { Router } from "express";
import {
  handleChat,
  handleHealth,
  handleLiveTime,
  handleLiveScrape,
  handleLiveMarket,
} from "../controllers/chatController.js";
import { scrapeRateLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.get("/health", handleHealth);
router.get("/live/time", handleLiveTime);
router.get("/live/scrape", scrapeRateLimiter, handleLiveScrape);
router.get("/live/market", scrapeRateLimiter, handleLiveMarket);
router.post("/chat", handleChat);

export default router;
