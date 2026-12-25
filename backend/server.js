import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HF_MODEL, isTokenConfigured } from "./config/huggingface.js";
import chatRoutes from "./routes/chatRoutes.js";
import messageRoutes from "./routes/messageRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_DIR = path.resolve(__dirname, "../frontend");
const IS_VERCEL = Boolean(process.env.VERCEL);

const defaultOrigins = [
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  "http://localhost:5500",
  "http://127.0.0.1:5500",
];

// Automatically trust Vercel preview and production origins when deployed
if (process.env.VERCEL_URL) {
  defaultOrigins.push(`https://${process.env.VERCEL_URL}`);
}
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  defaultOrigins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
}
if (process.env.APP_URL) {
  defaultOrigins.push(process.env.APP_URL.trim().replace(/\/+$/, ""));
}

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const originAllowList = new Set([...defaultOrigins, ...allowedOrigins]);

const app = express();

// Trust first proxy (required on Vercel / reverse proxies for accurate rate limiting)
app.set("trust proxy", 1);

// Security headers with CSP tuned for the JARVIS AI frontend + WebGL + Google Fonts
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'", ...originAllowList],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// Controlled CORS access (also permits same-origin Vercel deployment domains)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || originAllowList.has(origin)) {
        return callback(null, true);
      }
      if (IS_VERCEL && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS_ORIGIN_NOT_ALLOWED"));
    },
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  })
);

// Body parsing with strict size limit (allows small compressed profile avatars)
app.use(express.json({ limit: "512kb" }));

// Rate limiting on chat API to prevent abuse
const chatLimiter = rateLimit({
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

app.use("/api/chat", chatLimiter);
app.use("/api", chatRoutes);
app.use("/api", messageRoutes);
app.use("/api", adminRoutes);

// API 404 handler
app.use("/api", notFoundHandler);

// Local development serves the static frontend directly.
// On Vercel, static assets are served from `frontend/` via vercel.json `outputDirectory`.
if (!IS_VERCEL) {
  app.use(
    express.static(FRONTEND_DIR, {
      extensions: ["html"],
      index: "index.html",
    })
  );

  app.get("*", (_req, res) => {
    res.sendFile(path.join(FRONTEND_DIR, "index.html"));
  });
}

// Global error handler
app.use(errorHandler);

// Only bind a TCP port when running locally (Vercel invokes the exported app directly)
if (!IS_VERCEL) {
  app.listen(PORT, () => {
    console.log("========================================");
    console.log("  JARVIS AI Backend Server Online");
    console.log(`  URL:   http://localhost:${PORT}`);
    console.log(`  Model: ${HF_MODEL}`);
    console.log(`  Token: ${isTokenConfigured() ? "Configured" : "NOT SET (add OPENROUTER_API_KEY to backend/.env)"}`);
    console.log("========================================");
  });
}

export default app;
