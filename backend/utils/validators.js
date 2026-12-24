export const MAX_MESSAGES = 40;
export const MAX_USER_MESSAGE_LENGTH = 4000;
export const MAX_ASSISTANT_MESSAGE_LENGTH = 12000;
export const ALLOWED_CLIENT_ROLES = new Set(["user", "assistant"]);

/**
 * Remove null bytes and normalize line endings while preserving user formatting.
 */
export function sanitizeMessageText(text) {
  return text.replace(/\0/g, "").replace(/\r\n/g, "\n").trim();
}

/**
 * Validate the body of POST /api/chat.
 * Returns { valid: true, messages, options } or { valid: false, message }.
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

    const { role, content } = entry;
    if (typeof role !== "string" || !ALLOWED_CLIENT_ROLES.has(role)) {
      return {
        valid: false,
        message: `Invalid role at index ${i}. Allowed roles are 'user' and 'assistant'.`,
      };
    }

    if (typeof content !== "string") {
      return { valid: false, message: `Message content at index ${i} must be a string.` };
    }

    const cleaned = sanitizeMessageText(content);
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

    cleanedMessages.push({ role, content: cleaned });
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
