import { generateChatResponse } from "../services/aiService.js";
import { validateChatRequest } from "../utils/validators.js";
import { HF_MODEL, HF_PROVIDER, isTokenConfigured } from "../config/huggingface.js";

/**
 * POST /api/chat
 * Accepts validated conversation history and returns a real Hugging Face AI completion.
 */
export async function handleChat(req, res, next) {
  try {
    const validation = validateChatRequest(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: {
          message: validation.message,
        },
      });
    }

    const reply = await generateChatResponse(validation.messages, validation.options);

    return res.status(200).json({
      success: true,
      data: {
        role: reply.role,
        content: reply.content,
        ...(reply.reasoning ? { reasoning: reply.reasoning } : {}),
        model: reply.model,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/health
 * Safe status endpoint revealing server health and model configuration
 * without ever exposing secrets or tokens.
 */
export function handleHealth(_req, res) {
  res.status(200).json({
    success: true,
    data: {
      status: "online",
      model: HF_MODEL,
      provider: HF_PROVIDER,
      configured: isTokenConfigured(),
      timestamp: new Date().toISOString(),
    },
  });
}
