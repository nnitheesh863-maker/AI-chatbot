/**
 * Conversation Controller
 * -----------------------
 * Manages active chat state, conversation context, localStorage persistence,
 * typewriter reveal animation, regeneration, and error recovery.
 */

import { sendChatMessage, API_BASE } from "./api.js";
import { renderMarkdown } from "./markdown.js";
import {
  loadConversations,
  saveConversations,
  loadActiveConversationId,
  saveActiveConversationId,
  clearAllStoredConversations,
} from "./storage.js";
import {
  createMessageElement,
  renderHistoryList,
  setCoreVisualState,
  triggerSonarRipple,
  showToast,
  setSidebarOpen,
} from "./ui.js";

const MAX_CONTEXT_MESSAGES = 24;

function makeId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildTitleFromPrompt(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 42) return cleaned;
  return `${cleaned.slice(0, 42).trim()}…`;
}

export class ChatManager {
  constructor({ getSettings, getCores, getUserKey, getCurrentUser }) {
    this.getSettings = getSettings;
    this.getCores = getCores;
    this.getUserKey = getUserKey || (() => "guest");
    this.getCurrentUser = getCurrentUser || (() => null);
    this.userKey = this.getUserKey();
    this.conversations = loadConversations(this.userKey);
    this.activeId = loadActiveConversationId(this.userKey);
    this.searchQuery = "";
    this.isGenerating = false;

    // Validate stored active ID
    if (this.activeId && !this.conversations.some((c) => c.id === this.activeId)) {
      this.activeId = this.conversations[0]?.id || null;
    }

    this.welcomeScreen = document.getElementById("welcome-screen");
    this.messagesList = document.getElementById("messages-list");
    this.chatTitle = document.getElementById("chat-title");
    this.typingIndicator = document.getElementById("typing-indicator");
    this.chatViewport = document.getElementById("chat-viewport");
    this.sendBtn = document.getElementById("send-btn");
    this.messageInput = document.getElementById("message-input");
    this.hudFloat = document.getElementById("hud-float");
  }

  switchUser(userKey) {
    if (this.isGenerating) return;
    this.userKey = userKey;
    this.conversations = loadConversations(this.userKey);
    this.activeId = loadActiveConversationId(this.userKey);
    if (this.activeId && !this.conversations.some((c) => c.id === this.activeId)) {
      this.activeId = this.conversations[0]?.id || null;
    }
    this.searchQuery = "";
    this.renderSidebar();
    this.renderChatView();
    setCoreVisualState("idle", this.getCores());
    this.syncFromServer();
  }

  /**
   * Pull this user's saved AI conversations from MongoDB and merge cleanly
   * with localStorage so chat history follows the user across devices/refreshes.
   */
  async syncFromServer() {
    const userKey = this.userKey;
    if (!userKey || userKey === "guest") return;
    try {
      const res = await fetch(`${API_BASE}/history?user=${encodeURIComponent(userKey)}`);
      if (!res.ok) return;
      const json = await res.json();
      const remoteList = json?.data?.conversations;
      if (!Array.isArray(remoteList) || this.userKey !== userKey) return;

      const merged = new Map();
      this.conversations.forEach((c) => merged.set(c.id, c));
      remoteList.forEach((rc) => {
        if (!rc?.id || !Array.isArray(rc.messages)) return;
        const local = merged.get(rc.id);
        if (!local || String(rc.updatedAt || "") >= String(local.updatedAt || "")) {
          merged.set(rc.id, rc);
        }
      });

      this.conversations = Array.from(merged.values()).sort((a, b) =>
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
      );
      if (this.activeId && !this.conversations.some((c) => c.id === this.activeId)) {
        this.activeId = this.conversations[0]?.id || null;
      }
      this.persist();
      this.renderSidebar();
      this.renderChatView();
    } catch {
      // Offline / fallback keeps localStorage history working smoothly
    }
  }

  async _syncConversationToServer(conv) {
    if (!conv || !this.userKey || this.userKey === "guest") return;
    try {
      await fetch(`${API_BASE}/history`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: this.userKey, conversation: conv }),
      });
    } catch {
      // Keep local copy even if offline
    }
  }

  async _deleteConversationOnServer(convId) {
    if (!convId || !this.userKey || this.userKey === "guest") return;
    try {
      await fetch(`${API_BASE}/history/${encodeURIComponent(convId)}?user=${encodeURIComponent(this.userKey)}`, {
        method: "DELETE",
      });
    } catch {}
  }

  async _clearConversationsOnServer() {
    if (!this.userKey || this.userKey === "guest") return;
    try {
      await fetch(`${API_BASE}/history?user=${encodeURIComponent(this.userKey)}`, {
        method: "DELETE",
      });
    } catch {}
  }

  getActiveConversation() {
    return this.conversations.find((c) => c.id === this.activeId) || null;
  }

  persist() {
    saveConversations(this.conversations, this.userKey);
    saveActiveConversationId(this.activeId, this.userKey);
  }

  renderSidebar() {
    renderHistoryList(this.conversations, this.activeId, this.searchQuery, {
      onSelect: (id) => this.selectConversation(id),
      onDelete: (id) => this.deleteConversation(id),
    });
  }

  renderChatView() {
    const conv = this.getActiveConversation();
    const hasMessages = Boolean(conv && conv.messages.length > 0);

    if (this.welcomeScreen) this.welcomeScreen.hidden = hasMessages;
    if (this.messagesList) this.messagesList.hidden = !hasMessages;
    if (this.chatTitle) this.chatTitle.textContent = conv ? conv.title : "New Conversation";

    if (!hasMessages) {
      if (this.messagesList) this.messagesList.innerHTML = "";
      this.getCores().forEach((c) => c?.resize());
      return;
    }

    this.messagesList.innerHTML = "";
    const lastIdx = conv.messages.length - 1;
    const activeUser = this.getCurrentUser();
    conv.messages.forEach((msg, idx) => {
      const isLastAssistant = idx === lastIdx && msg.role === "assistant";
      const el = createMessageElement(msg, {
        isLastAssistant,
        onRegenerate: isLastAssistant ? () => this.regenerateLast() : null,
        userName: activeUser?.name || "U",
        userAvatar: activeUser?.avatar || "",
      });
      this.messagesList.appendChild(el);
    });

    this.scrollToBottom(false);
  }

  scrollToBottom(smooth = true) {
    if (!this.chatViewport) return;
    requestAnimationFrame(() => {
      this.chatViewport.scrollTo({
        top: this.chatViewport.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    });
  }

  startNewChat() {
    if (this.isGenerating) return;
    this.activeId = null;
    this.persist();
    this.renderSidebar();
    this.renderChatView();
    setSidebarOpen(false);
    this.messageInput?.focus();
    setCoreVisualState("idle", this.getCores());
    triggerSonarRipple();
  }

  selectConversation(id) {
    if (this.isGenerating || id === this.activeId) {
      setSidebarOpen(false);
      return;
    }
    this.activeId = id;
    this.persist();
    this.renderSidebar();
    this.renderChatView();
    setSidebarOpen(false);
    setCoreVisualState("idle", this.getCores());
  }

  deleteConversation(id) {
    if (this.isGenerating) {
      showToast("Wait for the current response before deleting.", "error");
      return;
    }
    this.conversations = this.conversations.filter((c) => c.id !== id);
    if (this.activeId === id) {
      this.activeId = this.conversations[0]?.id || null;
    }
    this.persist();
    this._deleteConversationOnServer(id);
    this.renderSidebar();
    this.renderChatView();
    showToast("Conversation deleted.");
  }

  clearCurrentConversation() {
    const conv = this.getActiveConversation();
    if (!conv) return;
    this.deleteConversation(conv.id);
  }

  clearAllConversations() {
    this.conversations = [];
    this.activeId = null;
    clearAllStoredConversations(this.userKey);
    this._clearConversationsOnServer();
    this.renderSidebar();
    this.renderChatView();
    setCoreVisualState("idle", this.getCores());
    showToast("All conversations cleared.");
  }

  setSearchQuery(query) {
    this.searchQuery = query;
    this.renderSidebar();
  }

  _setLoading(loading) {
    this.isGenerating = loading;
    if (this.typingIndicator) this.typingIndicator.hidden = !loading;
    if (this.sendBtn) {
      this.sendBtn.classList.toggle("is-loading", loading);
      this.sendBtn.disabled = loading || !this.messageInput?.value.trim();
    }
    setCoreVisualState(loading ? "thinking" : "idle", this.getCores());
    if (loading) this.scrollToBottom(true);
  }

  _ensureActiveConversation(firstPrompt) {
    let conv = this.getActiveConversation();
    if (!conv) {
      const now = new Date().toISOString();
      conv = {
        id: makeId("chat"),
        title: buildTitleFromPrompt(firstPrompt),
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      this.conversations.unshift(conv);
      this.activeId = conv.id;
    }
    return conv;
  }

  _buildContextPayload(conv) {
    // Only send real non-error messages, capped to a sensible context window.
    // Attach image payload only for the latest image-bearing message to stay fast.
    const filtered = conv.messages
      .filter((m) => !m.isError && (m.role === "user" || m.role === "assistant"))
      .slice(-MAX_CONTEXT_MESSAGES);

    let lastImgIdx = -1;
    filtered.forEach((m, idx) => {
      if (m.role === "user" && m.image) lastImgIdx = idx;
    });

    return filtered.map((m, idx) => ({
      role: m.role,
      content: m.content,
      ...(m.role === "user" && m.image && idx === lastImgIdx ? { image: m.image } : {}),
    }));
  }

  async _animateTypewriter(mdElement, fullMarkdown) {
    const settings = this.getSettings();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!settings.typewriter || reduced || fullMarkdown.length > 900) {
      mdElement.innerHTML = renderMarkdown(fullMarkdown);
      return;
    }

    const step = Math.max(24, Math.ceil(fullMarkdown.length / 14));
    let cursor = 0;

    await new Promise((resolve) => {
      const tick = () => {
        cursor = Math.min(fullMarkdown.length, cursor + step);
        mdElement.innerHTML = renderMarkdown(fullMarkdown.slice(0, cursor));
        this.scrollToBottom(false);
        if (cursor < fullMarkdown.length) {
          setTimeout(tick, 10);
        } else {
          resolve();
        }
      };
      tick();
    });
  }

  async sendMessage(rawText, imageDataUrl = null) {
    const hasImage = Boolean(imageDataUrl);
    const content = rawText.trim() || (hasImage ? "Analyze this image in detail and describe clearly what you see." : "");
    if (!content || this.isGenerating) return;

    const conv = this._ensureActiveConversation(hasImage && !rawText.trim() ? "Image Analysis" : content);
    const userMessage = {
      id: makeId("msg"),
      role: "user",
      content,
      ...(hasImage ? { image: imageDataUrl } : {}),
      timestamp: new Date().toISOString(),
    };

    conv.messages.push(userMessage);
    conv.updatedAt = userMessage.timestamp;
    this._moveToTop(conv.id);
    this.persist();
    this._syncConversationToServer(conv);
    this.renderSidebar();
    this.renderChatView();
    triggerSonarRipple();

    await this._requestAssistantReply(conv);
  }

  async regenerateLast() {
    if (this.isGenerating) return;
    const conv = this.getActiveConversation();
    if (!conv || conv.messages.length === 0) return;

    const last = conv.messages[conv.messages.length - 1];
    if (last.role === "assistant") {
      conv.messages.pop();
    }
    if (conv.messages.length === 0 || conv.messages[conv.messages.length - 1].role !== "user") {
      return;
    }

    this.persist();
    this.renderChatView();
    await this._requestAssistantReply(conv);
  }

  async _requestAssistantReply(conv) {
    this._setLoading(true);
    const contextMessages = this._buildContextPayload(conv);
    const settings = this.getSettings();

    const activeUser = this.getCurrentUser();
    try {
      const reply = await sendChatMessage(contextMessages, {
        temperature: settings.temperature,
        userName: activeUser?.name || "",
        conversationId: conv.id,
        userProfile: activeUser
          ? {
              name: activeUser.name,
              location: activeUser.location || "",
              bio: activeUser.bio || "",
              interests: activeUser.interests || [],
            }
          : null,
      });

      const assistantMsg = {
        id: makeId("msg"),
        role: "assistant",
        content: reply.content,
        reasoning: reply.reasoning || null,
        model: reply.model || null,
        usedWebSearch: Boolean(reply.usedWebSearch),
        sources: Array.isArray(reply.sources) ? reply.sources : [],
        ...(reply.intelligence ? { intelligence: reply.intelligence } : {}),
        timestamp: new Date().toISOString(),
      };

      conv.messages.push(assistantMsg);
      conv.updatedAt = assistantMsg.timestamp;
      this.persist();
      this._syncConversationToServer(conv);

      if (this.typingIndicator) this.typingIndicator.hidden = true;
      setCoreVisualState("responding", this.getCores());

      // Append message directly and animate markdown reveal
      const row = createMessageElement(assistantMsg, {
        isLastAssistant: true,
        onRegenerate: () => this.regenerateLast(),
      });
      this._clearPreviousRegenerateButtons();
      this.messagesList.appendChild(row);

      const mdEl = row.querySelector(".md-content");
      if (mdEl) {
        await this._animateTypewriter(mdEl, assistantMsg.content);
      }

      this.isGenerating = false;
      if (this.sendBtn) {
        this.sendBtn.classList.remove("is-loading");
        this.sendBtn.disabled = !this.messageInput?.value.trim();
      }
      setCoreVisualState("idle", this.getCores());
      this.renderSidebar();
      this.scrollToBottom(true);
    } catch (error) {
      const errorMsg = {
        id: makeId("msg"),
        role: "assistant",
        content: error?.message || "Unable to generate a response right now.",
        isError: true,
        timestamp: new Date().toISOString(),
      };
      conv.messages.push(errorMsg);
      conv.updatedAt = errorMsg.timestamp;
      this.persist();

      this.isGenerating = false;
      if (this.typingIndicator) this.typingIndicator.hidden = true;
      if (this.sendBtn) {
        this.sendBtn.classList.remove("is-loading");
        this.sendBtn.disabled = !this.messageInput?.value.trim();
      }
      this.renderChatView();
      setCoreVisualState("error", this.getCores());
      showToast(errorMsg.content, "error");
    }
  }

  _clearPreviousRegenerateButtons() {
    this.messagesList?.querySelectorAll(".msg-action-btn").forEach((btn) => {
      const text = btn.textContent.trim();
      if (text === "Regenerate" || text === "Retry") {
        btn.remove();
      }
    });
  }

  _moveToTop(id) {
    const idx = this.conversations.findIndex((c) => c.id === id);
    if (idx > 0) {
      const [item] = this.conversations.splice(idx, 1);
      this.conversations.unshift(item);
    }
  }

  exportConversationsJson() {
    if (this.conversations.length === 0) {
      showToast("No conversations to export yet.");
      return;
    }
    const blob = new Blob([JSON.stringify(this.conversations, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jarvis-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Conversations exported as JSON.", "success");
  }
}
