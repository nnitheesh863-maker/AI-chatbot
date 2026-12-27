import rateLimit from "express-rate-limit";

/**
 * Rate limiter for POST /api/chat (protects OpenRouter quota & scraper engine).
 */
export const chatRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: "Too many requests. Please wait a minute before sending more messages.",
    },
  },
});

/**
 * Rate limiter for direct live-scrape endpoints.
 */
export const scrapeRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: "Too many live web scraping requests. Please wait a moment.",
    },
  },
});
