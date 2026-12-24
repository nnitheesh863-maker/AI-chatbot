/**
 * Vercel Serverless Function Entrypoint
 * -------------------------------------
 * Exports the Express application so Vercel routes all `/api/*` requests
 * through the existing backend middleware, validation, and OpenRouter service.
 */

import app from "../backend/server.js";

export default app;
