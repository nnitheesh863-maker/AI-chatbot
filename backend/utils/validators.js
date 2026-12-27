export const MAX_MESSAGES = 40;
export const MAX_USER_MESSAGE_LENGTH = 4000;
export const MAX_ASSISTANT_MESSAGE_LENGTH = 12000;
export const MAX_IMAGE_DATA_URL_LENGTH = 1_800_000; // ~1.35 MB binary after base64
export const ALLOWED_CLIENT_ROLES = new Set(["user", "assistant"]);
export const DEFAULT_IMAGE_PROMPT = "Analyze this image in detail and describe clearly what you see.";

const IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/**
 * Remove null bytes and normalize line endings while preserving user formatting.
 */
export function sanitizeMessageText(text) {
  return String(text || "").replace(/\0/g, "").replace(/\r\n/g, "\n").trim();
}

/**
 * Strictly validate an uploaded image data URL (rejects SVGs, HTML, and external URLs).
 */
export function isValidImageDataUrl(value) {
  if (typeof value !== "string") return false;
  if (value.length < 32 || value.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
  return IMAGE_DATA_URL_REGEX.test(value);
}

/**
 * Validate the body of POST /api/chat.
 * Supports optional `image` (base64 data URL) on user messages for vision analysis.
 */
export function validateChatRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, message: "Request body must be a JSON object." };
  }

  const { messages, temperature } = body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return { valid: false, message: "The 'messages' field must be a non-empty array." };
  }

  if (messages.length > MAX_MESSAGES) {
    return {
      valid: false,
      message: `Conversation history exceeds the maximum of ${MAX_MESSAGES} messages per request.`,
    };
  }

  const cleanedMessages = [];

  for (let i = 0; i < messages.length; i++) {
    const entry = messages[i];
    if (!entry || typeof entry !== "object") {
      return { valid: false, message: `Message at index ${i} must be an object.` };
    }

    const { role, content, image } = entry;
    if (typeof role !== "string" || !ALLOWED_CLIENT_ROLES.has(role)) {
      return {
        valid: false,
        message: `Invalid role at index ${i}. Allowed roles are 'user' and 'assistant'.`,
      };
    }

    let validImage = null;
    if (image !== undefined && image !== null && image !== "") {
      if (role !== "user") {
        return { valid: false, message: "Only user messages may attach images." };
      }
      if (!isValidImageDataUrl(image)) {
        return {
          valid: false,
          message: "Attached image must be a valid PNG, JPEG, WebP, or GIF under 1.3 MB.",
        };
      }
      validImage = image;
    }

    if (typeof content !== "string" && !validImage) {
      return { valid: false, message: `Message content at index ${i} must be a string.` };
    }

    let cleaned = sanitizeMessageText(content);
    if (!cleaned && validImage) {
      cleaned = DEFAULT_IMAGE_PROMPT;
    }
    if (!cleaned) {
      return { valid: false, message: "Messages cannot be empty or whitespace only." };
    }

    const maxLen = role === "user" ? MAX_USER_MESSAGE_LENGTH : MAX_ASSISTANT_MESSAGE_LENGTH;
    if (cleaned.length > maxLen) {
      return {
        valid: false,
        message: `Message at index ${i} exceeds the maximum length of ${maxLen} characters.`,
      };
    }

    cleanedMessages.push({
      role,
      content: cleaned,
      ...(validImage ? { image: validImage } : {}),
    });
  }

  const lastMessage = cleanedMessages[cleanedMessages.length - 1];
  if (lastMessage.role !== "user") {
    return { valid: false, message: "The final message in the conversation must be from the user." };
  }

  let safeTemperature = 0.7;
  if (temperature !== undefined) {
    const parsedTemp = Number(temperature);
    if (!Number.isFinite(parsedTemp) || parsedTemp < 0 || parsedTemp > 1.5) {
      return { valid: false, message: "Temperature must be a number between 0 and 1.5." };
    }
    safeTemperature = parsedTemp;
  }

  return {
    valid: true,
    messages: cleanedMessages,
    options: { temperature: safeTemperature },
  };
}
