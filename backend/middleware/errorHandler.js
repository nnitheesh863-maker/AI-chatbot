/**
 * Handle unknown API routes with a consistent JSON response.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: {
      message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    },
  });
}

/**
 * Global error handler that never leaks stack traces or sensitive secrets.
 */
export function errorHandler(err, _req, res, _next) {
  // Handle malformed JSON bodies cleanly
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      error: {
        message: "Malformed JSON in request body.",
      },
    });
  }

  // Handle CORS rejection
  if (err?.message === "CORS_ORIGIN_NOT_ALLOWED") {
    return res.status(403).json({
      success: false,
      error: {
        message: "Request origin is not allowed by server CORS policy.",
      },
    });
  }

  // Handle oversized payloads
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      error: {
        message: "Request payload exceeds the maximum allowed size.",
      },
    });
  }

  const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
  const safeMessage =
    statusCode >= 500 && !err?.code
      ? "Unable to generate a response."
      : err?.message || "Unable to generate a response.";

  if (statusCode >= 500) {
    console.error("[JARVIS Server Error]", err?.code || err?.name || "UNKNOWN", safeMessage);
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      message: safeMessage,
    },
  });
}
