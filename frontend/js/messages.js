/**
 * Friend Direct Messages Controller (Instagram-style Notifications + All-User Directory)
 * --------------------------------------------------------------------------------------
 * - Every registered user is visible to every other user
 * - Real-time incoming message popup notifications (click to jump straight to that DM)
 * - Unread badges on both sidebar Messages button and topbar DM icon
 * - Chrome tab title badge when unread messages arrive
 * - Subtle harmonic chime on new incoming messages (Web Audio API, no audio files)
 * - Instant cross-tab sync via `storage` event + Express `/api/messages` sync
 */

import { API_BASE } from "./api.js";
import {
  normalizeUserKey,
  makeThreadKey,
  loadUsers,
  registerLocalUser,
  mergeUsers,
  loadAllDirectThreads,
  saveAllDirectThreads,
  loadLastReadMap,
  saveLastReadMap,
} from "./storage.js";
import { formatTime, showToast } from "./ui.js";

const BASE_DOC_TITLE = "JARVIS AI — Doomsday Arc Core";
const TYPING_STORAGE_KEY = "jarvis_ai_dm_typing_v1";
const TYPING_TTL_MS = 5500;
const MAX_VOICE_SECONDS = 25;
const LONG_PRESS_MS = 500;

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function formatScheduledTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function toDatetimeLocalValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function describeMessagePreview(msg) {
  if (!msg) return "";
  if (msg.text) return msg.text;
  if (msg.image && msg.audio) return "📷 Photo & 🎤 Voice message";
  if (msg.image) return "📷 Photo";
  if (msg.audio) return `🎤 Voice message${msg.audioDuration ? ` (${formatDuration(msg.audioDuration)})` : ""}`;
  return "";
}

function isSafeImageDataUrl(url) {
  return typeof url === "string" && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url);
}

function isSafeAudioDataUrl(url) {
  return (
    typeof url === "string" &&
    /^data:audio\/(webm|ogg|mp4|mpeg|wav|x-wav|mp4a-latm|m4a|aac)(?:;[a-z0-9=,._-]+)?;base64,[A-Za-z0-9+/=]+$/i.test(url)
  );
}

const DOWNLOAD_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;

function downloadMediaDataUrl(dataUrl, prefix = "jarvis-media") {
  try {
    const [meta, b64] = String(dataUrl || "").split(",");
    if (!meta || !b64) return false;
    const mime = (meta.match(/^data:([^;]+);/i) || [])[1] || "application/octet-stream";
    let ext = (mime.split("/")[1] || "bin").toLowerCase().replace("jpeg", "jpg").replace("x-wav", "wav");
    if (!/^[a-z0-9]{2,5}$/.test(ext)) ext = "bin";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `${prefix}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    return true;
  } catch {
    return false;
  }
}

async function compressDmImage(file) {
  if (!file || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    throw new Error("Please select a PNG, JPEG, WebP, or GIF image.");
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = dataUrl;
  });

  const maxDim = 960;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);

  let out = "";
  for (const quality of [0.82, 0.7, 0.56, 0.44]) {
    out = canvas.toDataURL("image/webp", quality);
    if (!out.startsWith("data:image/webp")) {
      out = canvas.toDataURL("image/jpeg", quality);
    }
    if (out.length <= 360000) break;
  }
  if (out.length > 440000) {
    throw new Error("Image is too large even after compression. Try a smaller photo.");
  }
  return out;
}

function playIncomingChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(988, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Autoplay policy may block before user gesture — fail silently
  }
}

export class MessagesManager {
  constructor({ getCurrentUser }) {
    this.getCurrentUser = getCurrentUser;
    this.activeFriendKey = null;
    this.searchText = "";
    this.pollTimer = null;
    this.bgPollTimer = null;
    this.isOpen = false;
    this.hasSeededSeen = false;
    this.hasSeededUsers = false;
    this.seenIncomingIds = new Set();
    this.seenUserKeys = new Set();
    this.threadsCache = loadAllDirectThreads();
    this._lastRenderedThreadSig = "";
    this.typingMap = {}; // { [threadKey]: userKey }
    this.scheduledList = [];
    this.pendingImage = null;
    this.pendingAudio = null;
    this.pendingAudioDuration = 0;
    this.lastTypingSentAt = 0;
    this.typingIdleTimer = null;
    this.mediaRecorder = null;
    this.mediaStream = null;
    this.recordChunks = [];
    this.recordStartAt = 0;
    this.recordTimer = null;
    this.recordCancelled = false;
    this.holdTimer = null;
    this.longPressTriggered = false;

    this.modal = document.getElementById("messages-modal");
    this.friendsList = document.getElementById("dm-friends-list");
    this.threadEl = document.getElementById("dm-thread");
    this.activeNameEl = document.getElementById("dm-active-name");
    this.activeAvatarEl = document.getElementById("dm-active-avatar");
    this.typingStatusEl = document.getElementById("dm-typing-status");
    this.scheduledBarEl = document.getElementById("dm-scheduled-bar");
    this.attachmentPreviewEl = document.getElementById("dm-attachment-preview");
    this.recordingBarEl = document.getElementById("dm-recording-bar");
    this.recTimerEl = document.getElementById("dm-rec-timer");
    this.composerForm = document.getElementById("dm-form");
    this.inputEl = document.getElementById("dm-input");
    this.sendBtn = document.getElementById("dm-send-btn");
    this.imageBtn = document.getElementById("dm-image-btn");
    this.imageInput = document.getElementById("dm-image-input");
    this.voiceBtn = document.getElementById("dm-voice-btn");
    this.scheduleModal = document.getElementById("dm-schedule-modal");
    this.scheduleInput = document.getElementById("dm-schedule-input");
    this.scheduleSummary = document.getElementById("dm-schedule-summary");
    this.addFriendForm = document.getElementById("dm-add-friend-form");
    this.addFriendInput = document.getElementById("dm-add-friend-input");
    this.unreadBadge = document.getElementById("messages-unread-badge");
    this.topbarBadge = document.getElementById("topbar-dm-badge");
    this.notifyStack = document.getElementById("dm-notify-stack");
    this.paneEl = document.getElementById("dm-shell");
    this.backBtn = document.getElementById("dm-back-btn");

    this._seedSeenMessages();
    this._seedSeenUsers();
    this._bindEvents();
    this._startBackgroundSync();
  }

  _seedSeenUsers() {
    this.seenUserKeys.clear();
    loadUsers().forEach((u) => {
      if (u?.key) this.seenUserKeys.add(u.key);
    });
    this.hasSeededUsers = true;
  }

  _getThreads() {
    if (!this.threadsCache || typeof this.threadsCache !== "object") {
      this.threadsCache = loadAllDirectThreads();
    }
    return this.threadsCache;
  }

  _setThreads(map) {
    this.threadsCache = map && typeof map === "object" ? map : {};
    saveAllDirectThreads(this.threadsCache);
  }

  _seedSeenMessages(onlyReadForUserKey = null) {
    this.seenIncomingIds.clear();
    const threads = this._getThreads();
    const readMap = onlyReadForUserKey ? loadLastReadMap(onlyReadForUserKey) : {};

    for (const [threadKey, msgs] of Object.entries(threads)) {
      if (!Array.isArray(msgs)) continue;
      const lastRead = onlyReadForUserKey ? (readMap[threadKey] || "") : null;
      msgs.forEach((m) => {
        if (!m?.id) return;
        // If checking for a specific logged-in user, leave unread messages for them unseen so they notify!
        if (onlyReadForUserKey && m.toKey === onlyReadForUserKey && String(m.timestamp) > String(lastRead)) {
          return;
        }
        this.seenIncomingIds.add(m.id);
      });
    }
    this.hasSeededSeen = true;
  }

  _bindEvents() {
    document.getElementById("messages-close-btn")?.addEventListener("click", () => this.close());
    this.modal?.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    this.backBtn?.addEventListener("click", () => {
      this.paneEl?.classList.remove("has-active-thread");
    });

    this.addFriendInput?.addEventListener("input", () => {
      this.searchText = this.addFriendInput.value.trim();
      this.renderFriends();
    });

    this.addFriendForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this._openByTypedName(this.addFriendInput?.value.trim() || "");
    });

    this.inputEl?.addEventListener("input", () => {
      this._updateComposerButtons();
      this._handleLocalTyping();
    });

    this.inputEl?.addEventListener("blur", () => {
      this._sendTypingHeartbeat(false);
    });

    // Paste image straight into DM composer
    this.inputEl?.addEventListener("paste", async (e) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((i) => i.type && i.type.startsWith("image/"));
      if (imgItem && this.activeFriendKey) {
        e.preventDefault();
        const file = imgItem.getAsFile();
        if (file) await this._attachImageFile(file);
      }
    });

    // Drag & drop image onto DM thread
    this.threadEl?.addEventListener("dragover", (e) => {
      if (this.activeFriendKey) {
        e.preventDefault();
        this.threadEl.classList.add("is-dragover");
      }
    });
    this.threadEl?.addEventListener("dragleave", () => {
      this.threadEl?.classList.remove("is-dragover");
    });
    this.threadEl?.addEventListener("drop", async (e) => {
      e.preventDefault();
      this.threadEl?.classList.remove("is-dragover");
      const file = Array.from(e.dataTransfer?.files || []).find((f) => f.type?.startsWith("image/"));
      if (file && this.activeFriendKey) await this._attachImageFile(file);
    });

    // Image picker
    this.imageBtn?.addEventListener("click", () => {
      if (this.activeFriendKey) this.imageInput?.click();
    });
    this.imageInput?.addEventListener("change", async () => {
      const file = this.imageInput.files?.[0];
      this.imageInput.value = "";
      if (file) await this._attachImageFile(file);
    });

    // Voice message controls
    this.voiceBtn?.addEventListener("click", () => {
      if (this.mediaRecorder) {
        this._stopRecording(false);
      } else {
        this._startRecording();
      }
    });
    document.getElementById("dm-rec-cancel")?.addEventListener("click", () => this._stopRecording(true));
    document.getElementById("dm-rec-stop")?.addEventListener("click", () => this._stopRecording(false));

    // Long-press Send (500ms) or right-click opens Schedule Delivery picker
    const startHold = (e) => {
      if (!this._canSendCurrent() || (e.type === "pointerdown" && e.button !== 0)) return;
      this.longPressTriggered = false;
      this.sendBtn?.classList.add("is-holding");
      clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        this.longPressTriggered = true;
        this.sendBtn?.classList.remove("is-holding");
        this._openScheduleModal();
      }, LONG_PRESS_MS);
    };
    const cancelHold = () => {
      clearTimeout(this.holdTimer);
      this.sendBtn?.classList.remove("is-holding");
    };
    this.sendBtn?.addEventListener("pointerdown", startHold);
    this.sendBtn?.addEventListener("pointerup", cancelHold);
    this.sendBtn?.addEventListener("pointerleave", cancelHold);
    this.sendBtn?.addEventListener("pointercancel", cancelHold);
    this.sendBtn?.addEventListener("contextmenu", (e) => {
      if (!this._canSendCurrent()) return;
      e.preventDefault();
      cancelHold();
      this._openScheduleModal();
    });

    // Schedule modal events
    document.getElementById("dm-schedule-close")?.addEventListener("click", () => this._closeScheduleModal());
    document.getElementById("dm-schedule-cancel")?.addEventListener("click", () => this._closeScheduleModal());
    this.scheduleModal?.addEventListener("click", (e) => {
      if (e.target === this.scheduleModal) this._closeScheduleModal();
    });
    this.scheduleModal?.querySelectorAll("[data-mins], [data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        let target = new Date();
        if (btn.dataset.mins) {
          target = new Date(Date.now() + Number(btn.dataset.mins) * 60000);
        } else if (btn.dataset.preset === "tomorrow9") {
          target = new Date();
          target.setDate(target.getDate() + 1);
          target.setHours(9, 0, 0, 0);
        }
        if (this.scheduleInput) this.scheduleInput.value = toDatetimeLocalValue(target);
      });
    });
    document.getElementById("dm-schedule-confirm")?.addEventListener("click", () => this._confirmScheduleSend());

    this.composerForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (this.longPressTriggered) {
        this.longPressTriggered = false;
        return;
      }
      await this.sendDirectMessage();
    });

    // Instant Instagram-style cross-tab sync + live notification popups + instant typing
    window.addEventListener("storage", (e) => {
      if (!e.key) return;
      if (e.key === TYPING_STORAGE_KEY) {
        this._syncLocalTypingSnapshot();
        if (this.isOpen) {
          this.renderFriends();
          this._renderTypingBanner();
        }
        return;
      }
      if (e.key.includes("jarvis_ai_users_")) {
        this._checkForNewUsers(loadUsers());
        if (this.isOpen) this.renderFriends();
      }
      if (e.key.includes("jarvis_ai_direct_messages_")) {
        const stored = loadAllDirectThreads();
        for (const [tk, list] of Object.entries(stored)) {
          if (Array.isArray(list) && list.length > 0) {
            const cur = this.threadsCache[tk] || [];
            // Avoid overwriting full in-memory media with compacted localStorage backups
            const hasFullMedia = list.some((m) => m.image || m.audio);
            if (hasFullMedia || list.length >= cur.length) {
              this.threadsCache[tk] = list;
            }
          }
        }
        this._checkForNewIncoming();
        this.updateUnreadBadge();
        if (this.isOpen) {
          this.renderFriends();
          if (this.activeFriendKey) {
            this._markRead(this.activeFriendKey);
            this.renderThread();
          }
        }
      }
    });
  }

  _startBackgroundSync() {
    if (this.bgPollTimer) clearInterval(this.bgPollTimer);
    this.bgPollTimer = setInterval(() => {
      if (!this.isOpen && this.getCurrentUser()) {
        this.syncFromServer();
      }
    }, 6000);
  }

  _showIncomingNotification(msg) {
    if (!this.notifyStack) return;

    // Limit stack to 3 visible cards like Instagram
    while (this.notifyStack.children.length >= 3) {
      this.notifyStack.firstElementChild?.remove();
    }

    const card = document.createElement("button");
    card.type = "button";
    card.className = "dm-notify-card";
    card.setAttribute("aria-label", `New message from ${msg.fromName}. Click to reply.`);

    const avatar = document.createElement("span");
    avatar.className = "dm-notify-card__avatar";
    const senderProfile = loadUsers().find((u) => u.key === msg.fromKey);
    if (senderProfile?.avatar && senderProfile.avatar.startsWith("data:image/")) {
      const img = document.createElement("img");
      img.src = senderProfile.avatar;
      img.alt = msg.fromName;
      img.className = "avatar-img";
      avatar.appendChild(img);
    } else {
      avatar.textContent = (msg.fromName || "?").charAt(0).toUpperCase();
    }

    const body = document.createElement("span");
    body.className = "dm-notify-card__body";

    const top = document.createElement("span");
    top.className = "dm-notify-card__top";

    const sender = document.createElement("span");
    sender.className = "dm-notify-card__sender";
    sender.textContent = msg.fromName;

    const tag = document.createElement("span");
    tag.className = "dm-notify-card__tag";
    tag.textContent = "NEW MESSAGE";

    const preview = document.createElement("span");
    preview.className = "dm-notify-card__text";
    preview.textContent = describeMessagePreview(msg);

    const hint = document.createElement("span");
    hint.className = "dm-notify-card__hint";
    hint.textContent = "Click to open chat & reply";

    top.append(sender, tag);
    body.append(top, preview, hint);
    card.append(avatar, body);

    const dismissCard = () => {
      card.classList.add("is-leaving");
      setTimeout(() => card.remove(), 260);
    };

    card.addEventListener("click", () => {
      dismissCard();
      this.open(msg.fromKey);
    });

    this.notifyStack.appendChild(card);
    playIncomingChime();
    setTimeout(dismissCard, 6000);
  }

  _showNewUserNotification(user) {
    if (!this.notifyStack || !user?.key) return;

    while (this.notifyStack.children.length >= 3) {
      this.notifyStack.firstElementChild?.remove();
    }

    const card = document.createElement("button");
    card.type = "button";
    card.className = "dm-notify-card";
    card.setAttribute("aria-label", `${user.name} joined JARVIS AI. Click to send a message.`);

    const avatar = document.createElement("span");
    avatar.className = "dm-notify-card__avatar";
    if (user.avatar && user.avatar.startsWith("data:image/")) {
      const img = document.createElement("img");
      img.src = user.avatar;
      img.alt = user.name;
      img.className = "avatar-img";
      avatar.appendChild(img);
    } else {
      avatar.textContent = (user.name || "?").charAt(0).toUpperCase();
    }

    const body = document.createElement("span");
    body.className = "dm-notify-card__body";

    const top = document.createElement("span");
    top.className = "dm-notify-card__top";

    const sender = document.createElement("span");
    sender.className = "dm-notify-card__sender";
    sender.textContent = user.name;

    const tag = document.createElement("span");
    tag.className = "dm-notify-card__tag";
    tag.textContent = "NEW USER";

    const preview = document.createElement("span");
    preview.className = "dm-notify-card__text";
    preview.textContent = `${user.name} just joined JARVIS AI`;

    const hint = document.createElement("span");
    hint.className = "dm-notify-card__hint";
    hint.textContent = "Click to message them";

    top.append(sender, tag);
    body.append(top, preview, hint);
    card.append(avatar, body);

    const dismissCard = () => {
      card.classList.add("is-leaving");
      setTimeout(() => card.remove(), 260);
    };

    card.addEventListener("click", () => {
      dismissCard();
      this.open(user.key);
    });

    this.notifyStack.appendChild(card);
    playIncomingChime();
    setTimeout(dismissCard, 6000);
  }

  _checkForNewUsers(usersList) {
    const me = this.getCurrentUser();
    if (!me || !Array.isArray(usersList) || !this.hasSeededUsers) return;

    const newcomers = [];
    for (const u of usersList) {
      if (!u?.key || this.seenUserKeys.has(u.key)) continue;
      this.seenUserKeys.add(u.key);
      if (u.key !== me.key) {
        newcomers.push(u);
      }
    }
    // Cap burst to 2 cards so it never floods the screen
    newcomers.slice(-2).forEach((u) => this._showNewUserNotification(u));
  }

  _checkForNewIncoming() {
    const me = this.getCurrentUser();
    if (!me || !this.hasSeededSeen) return;

    const threads = this._getThreads();
    const freshMessages = [];

    for (const msgs of Object.values(threads)) {
      if (!Array.isArray(msgs)) continue;
      for (const msg of msgs) {
        if (!msg?.id || this.seenIncomingIds.has(msg.id)) continue;
        this.seenIncomingIds.add(msg.id);

        if (msg.toKey === me.key && msg.fromKey !== me.key) {
          const currentlyViewing = this.isOpen && this.activeFriendKey === msg.fromKey;
          if (!currentlyViewing) {
            freshMessages.push(msg);
          }
        }
      }
    }

    // Show notification card for each new incoming message (cap burst at 2)
    freshMessages.slice(-2).forEach((msg) => this._showIncomingNotification(msg));
  }

  async _openByTypedName(rawName) {
    const me = this.getCurrentUser();
    if (!me) return;
    const key = normalizeUserKey(rawName);
    if (!key || rawName.length < 2) {
      showToast("Enter a friend's name (at least 2 characters).", "error");
      return;
    }
    if (key === me.key) {
      showToast("That's you! Enter another person's name.", "error");
      return;
    }
    const friend = registerLocalUser(rawName);
    this.searchText = "";
    if (this.addFriendInput) this.addFriendInput.value = "";
    await this._registerRemoteUser(friend.name);
    this.selectFriend(friend.key);
    showToast(`Opened chat with ${friend.name}.`, "success");
  }

  async _registerRemoteUser(name) {
    try {
      const res = await fetch(`${API_BASE}/users/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.data?.users)) {
          mergeUsers(json.data.users);
        }
      }
    } catch {
      // Offline / local-only mode works seamlessly
    }
  }

  async syncFromServer() {
    const me = this.getCurrentUser();
    if (!me) return;
    try {
      const res = await fetch(`${API_BASE}/messages/inbox?user=${encodeURIComponent(me.key)}`);
      if (!res.ok) return;
      const json = await res.json();
      if (!json?.success || !json?.data) return;

      if (Array.isArray(json.data.users)) {
        const merged = mergeUsers(json.data.users, true);
        const liveKeys = new Set(merged.map((u) => u.key));

        // If the currently open friend was deleted by Admin, close their thread cleanly
        if (this.activeFriendKey && !liveKeys.has(this.activeFriendKey)) {
          this.activeFriendKey = null;
          this.paneEl?.classList.remove("has-active-thread");
        }

        if (!this.hasSeededUsers) {
          this.seenUserKeys.clear();
          liveKeys.forEach((k) => this.seenUserKeys.add(k));
          this.hasSeededUsers = true;
        } else {
          // Prune deleted users so they never trigger stale state
          for (const k of Array.from(this.seenUserKeys)) {
            if (!liveKeys.has(k)) this.seenUserKeys.delete(k);
          }
          this._checkForNewUsers(merged);
        }
      }

      if (Array.isArray(json.data.threads)) {
        const liveMap = { ...this._getThreads() };
        const remoteThreadKeys = new Set();
        for (const remote of json.data.threads) {
          if (!remote?.threadKey || !Array.isArray(remote.messages)) continue;
          remoteThreadKeys.add(remote.threadKey);
          liveMap[remote.threadKey] = [...remote.messages].sort((a, b) =>
            String(a.timestamp).localeCompare(String(b.timestamp))
          );
        }
        // Remove cached threads for this user that no longer exist on the server
        for (const tk of Object.keys(liveMap)) {
          if (tk.split("__").includes(me.key) && !remoteThreadKeys.has(tk)) {
            delete liveMap[tk];
          }
        }
        this._setThreads(liveMap);
      }
      if (json.data.typing && typeof json.data.typing === "object") {
        this.typingMap = { ...this._readLocalTypingMap(), ...json.data.typing };
      } else {
        this.typingMap = this._readLocalTypingMap();
      }
      if (Array.isArray(json.data.scheduled)) {
        this.scheduledList = json.data.scheduled;
      }
    } catch {
      // Stay in localStorage sync mode silently
      this.typingMap = this._readLocalTypingMap();
    }

    this._checkForNewIncoming();
    this.updateUnreadBadge();
    if (this.isOpen) {
      this.renderFriends();
      this._renderTypingBanner();
      this._renderScheduledBar();
      if (this.activeFriendKey) {
        this._markRead(this.activeFriendKey);
        this.renderThread();
      }
    }
  }

  getFriends() {
    const me = this.getCurrentUser();
    if (!me) return [];
    const threads = this._getThreads();
    const readMap = loadLastReadMap(me.key);
    return loadUsers()
      .filter((u) => u.key !== me.key)
      .map((u) => {
        const threadKey = makeThreadKey(me.key, u.key);
        const msgs = Array.isArray(threads[threadKey]) ? threads[threadKey] : [];
        const lastMsg = msgs[msgs.length - 1] || null;
        const lastRead = readMap[threadKey] || "";
        const unread = msgs.filter(
          (m) => m.fromKey !== me.key && String(m.timestamp) > String(lastRead)
        ).length;
        return { ...u, lastMsg, unread, threadKey };
      })
      .sort((a, b) => {
        const ta = a.lastMsg?.timestamp || "";
        const tb = b.lastMsg?.timestamp || "";
        if (ta !== tb) return tb.localeCompare(ta);
        return a.name.localeCompare(b.name);
      });
  }

  updateUnreadBadge() {
    const total = this.getFriends().reduce((sum, f) => sum + f.unread, 0);
    const label = total > 9 ? "9+" : String(total);

    if (this.unreadBadge) {
      this.unreadBadge.hidden = total === 0;
      this.unreadBadge.textContent = label;
    }
    if (this.topbarBadge) {
      this.topbarBadge.hidden = total === 0;
      this.topbarBadge.textContent = label;
    }
    // Update Chrome tab title like Instagram
    document.title = total > 0 ? `(${total}) New message · JARVIS AI` : BASE_DOC_TITLE;
  }

  async open(targetFriendKey = null) {
    const me = this.getCurrentUser();
    if (!me || !this.modal) return;
    this.isOpen = true;
    this.searchText = "";
    if (this.addFriendInput) this.addFriendInput.value = "";
    this.modal.hidden = false;

    await this._registerRemoteUser(me.name);
    await this.syncFromServer();
    this.renderFriends();

    const friends = this.getFriends();
    if (targetFriendKey && friends.some((f) => f.key === targetFriendKey)) {
      this.selectFriend(targetFriendKey);
    } else if (this.activeFriendKey && friends.some((f) => f.key === this.activeFriendKey)) {
      this._markRead(this.activeFriendKey);
      this.renderFriends();
      this.renderThread();
    } else if (friends.length > 0) {
      this.activeFriendKey = friends[0].key;
      this._markRead(this.activeFriendKey);
      this.renderFriends();
      this.renderThread();
    } else {
      this.activeFriendKey = null;
      this.renderEmptyThread();
    }

    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.syncFromServer(), 2400);
  }

  close() {
    this._sendTypingHeartbeat(false);
    this._stopRecording(true);
    this._closeScheduleModal();
    this.isOpen = false;
    if (this.modal) this.modal.hidden = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.updateUnreadBadge();
  }

  async resetForUserSwitch() {
    this.activeFriendKey = null;
    this.searchText = "";
    if (this.addFriendInput) this.addFriendInput.value = "";
    this.paneEl?.classList.remove("has-active-thread");
    const me = this.getCurrentUser();
    // Seed only already-read messages so any unread DM waiting for this user pops up immediately!
    this._seedSeenMessages(me?.key || null);
    this.hasSeededUsers = false;
    if (me) {
      await this._registerRemoteUser(me.name);
      await this.syncFromServer();
    }
    this._checkForNewIncoming();
    this.updateUnreadBadge();
    if (this.isOpen) {
      this.renderFriends();
      this.renderEmptyThread();
    }
  }

  selectFriend(friendKey) {
    if (this.activeFriendKey && this.activeFriendKey !== friendKey) {
      this._sendTypingHeartbeat(false);
      this._clearAttachments();
    }
    this.activeFriendKey = friendKey;
    this._lastRenderedThreadSig = "";
    this._markRead(friendKey);
    this.paneEl?.classList.add("has-active-thread");
    this.renderFriends();
    this.renderThread();
    this._renderTypingBanner();
    this._renderScheduledBar();
    this.inputEl?.focus();
    this.updateUnreadBadge();
  }

  _markRead(friendKey) {
    const me = this.getCurrentUser();
    if (!me || !friendKey) return;
    const threadKey = makeThreadKey(me.key, friendKey);
    const readMap = loadLastReadMap(me.key);
    readMap[threadKey] = new Date().toISOString();
    saveLastReadMap(me.key, readMap);
  }

  renderFriends() {
    if (!this.friendsList) return;
    const me = this.getCurrentUser();
    const query = this.searchText.trim();
    const qLower = query.toLowerCase();
    const qKey = normalizeUserKey(query);

    const allFriends = this.getFriends();
    const filtered = query
      ? allFriends.filter((f) => f.name.toLowerCase().includes(qLower) || f.key.includes(qKey))
      : allFriends;

    this.friendsList.innerHTML = "";

    const exactExists =
      qKey && (allFriends.some((f) => f.key === qKey) || me?.key === qKey);

    if (query.length >= 2 && qKey && !exactExists) {
      const startBtn = document.createElement("button");
      startBtn.type = "button";
      startBtn.className = "dm-friend is-new";

      const av = document.createElement("span");
      av.className = "dm-friend__avatar";
      av.textContent = "+";

      const info = document.createElement("span");
      info.className = "dm-friend__info";

      const nm = document.createElement("span");
      nm.className = "dm-friend__name";
      nm.textContent = `Message ${query}`;

      const sub = document.createElement("span");
      sub.className = "dm-friend__preview";
      sub.textContent = "Click to start a direct chat";

      info.append(nm, sub);
      startBtn.append(av, info);
      startBtn.addEventListener("click", () => this._openByTypedName(query));
      this.friendsList.appendChild(startBtn);
    }

    if (filtered.length === 0 && !query) {
      const empty = document.createElement("div");
      empty.className = "dm-empty-friends";
      empty.textContent = "All registered users appear here automatically. Type a name above to message someone new.";
      this.friendsList.appendChild(empty);
      return;
    }

    for (const f of filtered) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `dm-friend ${f.key === this.activeFriendKey ? "is-active" : ""}`;

      const avatar = document.createElement("span");
      avatar.className = "dm-friend__avatar";
      if (f.avatar && f.avatar.startsWith("data:image/")) {
        const img = document.createElement("img");
        img.src = f.avatar;
        img.alt = f.name;
        img.className = "avatar-img";
        avatar.appendChild(img);
      } else {
        avatar.textContent = f.name.charAt(0).toUpperCase();
      }

      const info = document.createElement("span");
      info.className = "dm-friend__info";

      const name = document.createElement("span");
      name.className = "dm-friend__name";
      name.textContent = f.name;

      const preview = document.createElement("span");
      const isFriendTyping = Boolean(this.typingMap[f.threadKey] && this.typingMap[f.threadKey] === f.key);
      preview.className = `dm-friend__preview ${isFriendTyping ? "is-typing" : ""}`;
      preview.textContent = isFriendTyping
        ? "typing..."
        : f.lastMsg
          ? `${f.lastMsg.fromKey === me?.key ? "You: " : ""}${describeMessagePreview(f.lastMsg)}`
          : "Click to message";

      info.append(name, preview);
      btn.append(avatar, info);

      if (f.unread > 0) {
        const badge = document.createElement("span");
        badge.className = "dm-badge";
        badge.textContent = String(f.unread);
        btn.appendChild(badge);
      }

      btn.addEventListener("click", () => this.selectFriend(f.key));
      this.friendsList.appendChild(btn);
    }
  }

  renderEmptyThread() {
    this._lastRenderedThreadSig = "";
    if (this.activeNameEl) this.activeNameEl.textContent = "Select a person";
    if (this.activeAvatarEl) this.activeAvatarEl.textContent = "F";
    if (this.inputEl) this.inputEl.disabled = true;
    if (this.imageBtn) this.imageBtn.disabled = true;
    if (this.voiceBtn) this.voiceBtn.disabled = true;
    if (this.sendBtn) this.sendBtn.disabled = true;
    if (this.typingStatusEl) this.typingStatusEl.hidden = true;
    if (this.scheduledBarEl) this.scheduledBarEl.hidden = true;
    if (this.threadEl) {
      this.threadEl.innerHTML = "";
      const empty = document.createElement("div");
      empty.className = "dm-empty-thread";
      empty.textContent = "Click any name on the left — or type a name above — to start messaging them.";
      this.threadEl.appendChild(empty);
    }
  }

  renderThread() {
    const me = this.getCurrentUser();
    const friend = loadUsers().find((u) => u.key === this.activeFriendKey);
    if (!me || !friend) {
      this.renderEmptyThread();
      return;
    }

    if (this.activeNameEl) this.activeNameEl.textContent = friend.name;
    if (this.activeAvatarEl) {
      this.activeAvatarEl.innerHTML = "";
      if (friend.avatar && friend.avatar.startsWith("data:image/")) {
        const img = document.createElement("img");
        img.src = friend.avatar;
        img.alt = friend.name;
        img.className = "avatar-img";
        this.activeAvatarEl.appendChild(img);
      } else {
        this.activeAvatarEl.textContent = friend.name.charAt(0).toUpperCase();
      }
    }
    if (this.inputEl) this.inputEl.disabled = false;
    if (this.imageBtn) this.imageBtn.disabled = false;
    if (this.voiceBtn) this.voiceBtn.disabled = false;
    this._updateComposerButtons();
    this._renderTypingBanner();
    this._renderScheduledBar();

    const threadKey = makeThreadKey(me.key, friend.key);
    const msgs = Array.isArray(this._getThreads()[threadKey])
      ? this._getThreads()[threadKey]
      : [];

    if (!this.threadEl) return;
    const sig = `${threadKey}::${msgs.length}::${msgs.map((m) => `${m.id}:${m.image ? m.image.length : 0}:${m.audio ? m.audio.length : 0}`).join("|")}`;
    if (sig === this._lastRenderedThreadSig) {
      return;
    }
    this._lastRenderedThreadSig = sig;
    const wasNearBottom = this.threadEl.scrollHeight - this.threadEl.scrollTop - this.threadEl.clientHeight < 90;
    this.threadEl.innerHTML = "";

    if (msgs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "dm-empty-thread";
      empty.textContent = `Say hello to ${friend.name}. Messages here are visible to both ${me.name} and ${friend.name}.`;
      this.threadEl.appendChild(empty);
      return;
    }

    for (const msg of msgs) {
      const isMine = msg.fromKey === me.key;
      const row = document.createElement("div");
      row.className = `dm-msg ${isMine ? "dm-msg--mine" : "dm-msg--theirs"}`;

      const bubble = document.createElement("div");
      bubble.className = "dm-msg__bubble";

      if (msg.image && isSafeImageDataUrl(msg.image)) {
        const imgWrap = document.createElement("div");
        imgWrap.className = "dm-msg__image-wrap";

        const imgBtn = document.createElement("button");
        imgBtn.type = "button";
        imgBtn.className = "dm-msg__image-btn";
        imgBtn.title = "Click to zoom image";
        const img = document.createElement("img");
        img.src = msg.image;
        img.alt = "Shared photo";
        img.className = "dm-msg__image";
        imgBtn.appendChild(img);
        imgBtn.addEventListener("click", () => {
          const box = document.getElementById("image-lightbox");
          const boxImg = document.getElementById("lightbox-img");
          if (box && boxImg) {
            boxImg.src = msg.image;
            box.hidden = false;
          }
        });

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "dm-download-btn";
        dlBtn.setAttribute("aria-label", "Download image");
        dlBtn.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Download</span>`;
        dlBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const ok = downloadMediaDataUrl(msg.image, `jarvis-photo-${msg.id || Date.now()}`);
          if (ok) showToast("Image downloaded.", "success");
          else showToast("Could not download image.", "error");
        });

        imgWrap.append(imgBtn, dlBtn);
        bubble.appendChild(imgWrap);
      }

      if (msg.audio && isSafeAudioDataUrl(msg.audio)) {
        const voiceWrap = document.createElement("div");
        voiceWrap.className = "dm-msg__voice";
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "metadata";
        audio.src = msg.audio;
        audio.className = "dm-msg__audio";
        voiceWrap.appendChild(audio);
        if (msg.audioDuration) {
          const dur = document.createElement("span");
          dur.className = "dm-msg__dur";
          dur.textContent = formatDuration(msg.audioDuration);
          voiceWrap.appendChild(dur);
        }
        bubble.appendChild(voiceWrap);
      }

      if (msg.text) {
        const txt = document.createElement("div");
        txt.className = "dm-msg__text";
        txt.textContent = msg.text;
        bubble.appendChild(txt);
      }

      const meta = document.createElement("div");
      meta.className = "dm-msg__meta";
      const scheduledTag = msg.scheduledFrom ? " · Scheduled" : "";
      meta.textContent = `${isMine ? "You" : msg.fromName} · ${formatTime(msg.timestamp)}${scheduledTag}`;

      row.append(bubble, meta);
      this.threadEl.appendChild(row);
    }

    if (wasNearBottom || msgs.length <= 12) {
      this.threadEl.scrollTop = this.threadEl.scrollHeight;
    }
  }

  _canSendCurrent() {
    return Boolean(
      this.activeFriendKey &&
        (this.inputEl?.value.trim() || this.pendingImage || this.pendingAudio)
    );
  }

  _updateComposerButtons() {
    if (this.sendBtn) this.sendBtn.disabled = !this._canSendCurrent();
  }

  _readLocalTypingMap() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(TYPING_STORAGE_KEY) || "{}");
      const now = Date.now();
      const me = this.getCurrentUser();
      const out = {};
      for (const [k, v] of Object.entries(raw || {})) {
        if (!v || now - Number(v.at) > TYPING_TTL_MS) continue;
        if (me && v.userKey !== me.key && k.split("__").includes(me.key)) {
          out[k] = v.userKey;
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  _syncLocalTypingSnapshot() {
    this.typingMap = { ...this.typingMap, ...this._readLocalTypingMap() };
  }

  _writeLocalTypingBroadcast(threadKey, userKey, isTyping) {
    try {
      const raw = JSON.parse(window.localStorage.getItem(TYPING_STORAGE_KEY) || "{}");
      if (isTyping) {
        raw[threadKey] = { userKey, at: Date.now() };
      } else if (raw[threadKey]?.userKey === userKey) {
        delete raw[threadKey];
      }
      window.localStorage.setItem(TYPING_STORAGE_KEY, JSON.stringify(raw));
    } catch {}
  }

  _handleLocalTyping() {
    const me = this.getCurrentUser();
    if (!me || !this.activeFriendKey) return;
    const hasText = Boolean(this.inputEl?.value.trim());
    if (!hasText) {
      this._sendTypingHeartbeat(false);
      return;
    }
    const now = Date.now();
    if (now - this.lastTypingSentAt >= 2000) {
      this._sendTypingHeartbeat(true);
    }
    clearTimeout(this.typingIdleTimer);
    this.typingIdleTimer = setTimeout(() => this._sendTypingHeartbeat(false), 3200);
  }

  _sendTypingHeartbeat(isTyping) {
    const me = this.getCurrentUser();
    const friendKey = this.activeFriendKey;
    if (!me || !friendKey) return;
    if (isTyping) this.lastTypingSentAt = Date.now();
    else {
      this.lastTypingSentAt = 0;
      clearTimeout(this.typingIdleTimer);
    }
    const threadKey = makeThreadKey(me.key, friendKey);
    this._writeLocalTypingBroadcast(threadKey, me.key, isTyping);
    fetch(`${API_BASE}/messages/typing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: me.key, to: friendKey, typing: Boolean(isTyping) }),
    }).catch(() => {});
  }

  _renderTypingBanner() {
    if (!this.typingStatusEl) return;
    const me = this.getCurrentUser();
    if (!me || !this.activeFriendKey) {
      this.typingStatusEl.hidden = true;
      return;
    }
    const threadKey = makeThreadKey(me.key, this.activeFriendKey);
    const active = this.typingMap[threadKey] === this.activeFriendKey;
    this.typingStatusEl.hidden = !active;
  }

  _renderScheduledBar() {
    if (!this.scheduledBarEl) return;
    const me = this.getCurrentUser();
    if (!me || !this.activeFriendKey) {
      this.scheduledBarEl.hidden = true;
      return;
    }
    const threadKey = makeThreadKey(me.key, this.activeFriendKey);
    const items = (this.scheduledList || []).filter((s) => s.threadKey === threadKey);
    if (items.length === 0) {
      this.scheduledBarEl.hidden = true;
      this.scheduledBarEl.innerHTML = "";
      return;
    }

    this.scheduledBarEl.hidden = false;
    this.scheduledBarEl.innerHTML = "";
    items.slice(0, 3).forEach((s) => {
      const chip = document.createElement("div");
      chip.className = "dm-scheduled-chip";

      const txt = document.createElement("span");
      const preview = s.text
        ? s.text.slice(0, 28)
        : s.hasAudio
          ? "Voice note"
          : s.hasImage
            ? "Photo"
            : "Message";
      txt.textContent = `⏰ ${preview} · ${formatScheduledTime(s.deliverAt)}`;

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "dm-scheduled-cancel";
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", () => this._cancelScheduled(s.id));

      chip.append(txt, cancel);
      this.scheduledBarEl.appendChild(chip);
    });
  }

  async _cancelScheduled(id) {
    const me = this.getCurrentUser();
    if (!me || !id) return;
    try {
      const res = await fetch(`${API_BASE}/messages/schedule/${encodeURIComponent(id)}?user=${encodeURIComponent(me.key)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        this.scheduledList = this.scheduledList.filter((s) => s.id !== id);
        this._renderScheduledBar();
        showToast("Scheduled message canceled.", "success");
      }
    } catch {
      showToast("Could not cancel scheduled message.", "error");
    }
  }

  async _attachImageFile(file) {
    try {
      const compressed = await compressDmImage(file);
      this.pendingImage = compressed;
      this._renderAttachmentPreview();
      this._updateComposerButtons();
      showToast("Image attached. Tap Send or hold to schedule.");
    } catch (err) {
      showToast(err?.message || "Could not attach image.", "error");
    }
  }

  async _startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showToast("Voice recording is not supported in this browser.", "error");
      return;
    }
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const pickedMime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      this.mediaRecorder = new MediaRecorder(
        this.mediaStream,
        pickedMime ? { mimeType: pickedMime, audioBitsPerSecond: 32000 } : undefined
      );
      this.recordChunks = [];
      this.recordCancelled = false;
      this.recordStartAt = Date.now();

      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.recordChunks.push(ev.data);
      };
      this.mediaRecorder.onstop = () => {
        const elapsed = (Date.now() - this.recordStartAt) / 1000;
        const chunks = this.recordChunks;
        const mime = this.mediaRecorder?.mimeType || pickedMime || "audio/webm";
        const wasCancelled = this.recordCancelled;
        this._cleanupRecorderUI();
        if (wasCancelled || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mime });
        if (blob.size > 460000) {
          showToast("Voice note is too large. Keep it under ~20 seconds.", "error");
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          this.pendingAudio = String(reader.result || "");
          this.pendingAudioDuration = Math.min(MAX_VOICE_SECONDS, Math.round(elapsed * 10) / 10);
          this._renderAttachmentPreview();
          this._updateComposerButtons();
          showToast("Voice note ready. Tap Send or hold to schedule.");
        };
        reader.readAsDataURL(blob);
      };

      this.mediaRecorder.start(250);
      this.voiceBtn?.classList.add("is-recording");
      if (this.recordingBarEl) this.recordingBarEl.hidden = false;
      if (this.recTimerEl) this.recTimerEl.textContent = "00:00";

      clearInterval(this.recordTimer);
      this.recordTimer = setInterval(() => {
        const secs = Math.floor((Date.now() - this.recordStartAt) / 1000);
        if (this.recTimerEl) this.recTimerEl.textContent = formatDuration(secs);
        if (secs >= MAX_VOICE_SECONDS) this._stopRecording(false);
      }, 400);
    } catch {
      showToast("Microphone permission denied or unavailable.", "error");
      this._cleanupRecorderUI();
    }
  }

  _stopRecording(cancel = false) {
    this.recordCancelled = cancel;
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      try { this.mediaRecorder.stop(); } catch {}
    } else {
      this._cleanupRecorderUI();
    }
  }

  _cleanupRecorderUI() {
    clearInterval(this.recordTimer);
    this.recordTimer = null;
    this.mediaRecorder = null;
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    this.voiceBtn?.classList.remove("is-recording");
    if (this.recordingBarEl) this.recordingBarEl.hidden = true;
  }

  _renderAttachmentPreview() {
    if (!this.attachmentPreviewEl) return;
    if (!this.pendingImage && !this.pendingAudio) {
      this.attachmentPreviewEl.hidden = true;
      this.attachmentPreviewEl.innerHTML = "";
      return;
    }
    this.attachmentPreviewEl.hidden = false;
    this.attachmentPreviewEl.innerHTML = "";

    if (this.pendingImage) {
      const chip = document.createElement("div");
      chip.className = "dm-att-chip";
      const thumb = document.createElement("img");
      thumb.src = this.pendingImage;
      thumb.alt = "Attached image";
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.title = "Remove image";
      rm.addEventListener("click", () => {
        this.pendingImage = null;
        this._renderAttachmentPreview();
        this._updateComposerButtons();
      });
      chip.append(thumb, rm);
      this.attachmentPreviewEl.appendChild(chip);
    }

    if (this.pendingAudio) {
      const chip = document.createElement("div");
      chip.className = "dm-att-chip dm-att-chip--audio";
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = this.pendingAudio;
      const dur = document.createElement("span");
      dur.textContent = formatDuration(this.pendingAudioDuration);
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.title = "Remove voice note";
      rm.addEventListener("click", () => {
        this.pendingAudio = null;
        this.pendingAudioDuration = 0;
        this._renderAttachmentPreview();
        this._updateComposerButtons();
      });
      chip.append(audio, dur, rm);
      this.attachmentPreviewEl.appendChild(chip);
    }
  }

  _clearAttachments() {
    this.pendingImage = null;
    this.pendingAudio = null;
    this.pendingAudioDuration = 0;
    this._renderAttachmentPreview();
    this._updateComposerButtons();
  }

  _openScheduleModal() {
    const friend = loadUsers().find((u) => u.key === this.activeFriendKey);
    if (!this.scheduleModal || !friend || !this._canSendCurrent()) return;
    const defTime = new Date(Date.now() + 10 * 60000);
    if (this.scheduleInput) {
      this.scheduleInput.min = toDatetimeLocalValue(new Date(Date.now() + 60000));
      this.scheduleInput.value = toDatetimeLocalValue(defTime);
    }
    if (this.scheduleSummary) {
      this.scheduleSummary.textContent = `Schedule delivery to ${friend.name}. It will deliver automatically at your chosen time.`;
    }
    this.scheduleModal.hidden = false;
  }

  _closeScheduleModal() {
    if (this.scheduleModal) this.scheduleModal.hidden = true;
  }

  async _confirmScheduleSend() {
    const me = this.getCurrentUser();
    const friend = loadUsers().find((u) => u.key === this.activeFriendKey);
    const val = this.scheduleInput?.value;
    if (!me || !friend || !val) {
      showToast("Pick a valid future date and time.", "error");
      return;
    }
    const deliverDate = new Date(val);
    if (Number.isNaN(deliverDate.getTime()) || deliverDate.getTime() < Date.now() + 5000) {
      showToast("Scheduled time must be in the future.", "error");
      return;
    }

    const payload = {
      from: me.name,
      to: friend.name,
      text: this.inputEl?.value.trim() || "",
      ...(this.pendingImage ? { image: this.pendingImage } : {}),
      ...(this.pendingAudio ? { audio: this.pendingAudio, audioDuration: this.pendingAudioDuration } : {}),
      deliverAt: deliverDate.toISOString(),
    };

    try {
      const res = await fetch(`${API_BASE}/messages/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        showToast(json?.error?.message || "Failed to schedule message.", "error");
        return;
      }
      if (json.data?.scheduled) {
        this.scheduledList.push(json.data.scheduled);
        this.scheduledList.sort((a, b) => String(a.deliverAt).localeCompare(String(b.deliverAt)));
      }
      if (this.inputEl) this.inputEl.value = "";
      this._clearAttachments();
      this._sendTypingHeartbeat(false);
      this._closeScheduleModal();
      this._renderScheduledBar();
      showToast(`Scheduled for ${formatScheduledTime(deliverDate.toISOString())}.`, "success");
    } catch {
      showToast("Network error while scheduling message.", "error");
    }
  }

  async sendDirectMessage() {
    const me = this.getCurrentUser();
    const friend = loadUsers().find((u) => u.key === this.activeFriendKey);
    const text = this.inputEl?.value.trim() || "";
    const image = this.pendingImage;
    const audio = this.pendingAudio;
    const audioDuration = this.pendingAudioDuration;
    if (!me || !friend || (!text && !image && !audio)) return;

    this.inputEl.value = "";
    this._clearAttachments();
    this._sendTypingHeartbeat(false);

    const threadKey = makeThreadKey(me.key, friend.key);
    const localMsg = {
      id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fromKey: me.key,
      fromName: me.name,
      toKey: friend.key,
      toName: friend.name,
      text,
      ...(image ? { image } : {}),
      ...(audio ? { audio, audioDuration } : {}),
      timestamp: new Date().toISOString(),
    };
    this.seenIncomingIds.add(localMsg.id);

    const threads = { ...this._getThreads() };
    const list = Array.isArray(threads[threadKey]) ? [...threads[threadKey]] : [];
    list.push(localMsg);
    threads[threadKey] = list.slice(-120);
    this._setThreads(threads);
    this._markRead(friend.key);
    this.renderFriends();
    this.renderThread();
    this.threadEl.scrollTop = this.threadEl.scrollHeight;

    try {
      const res = await fetch(`${API_BASE}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: me.name,
          to: friend.name,
          text,
          ...(image ? { image } : {}),
          ...(audio ? { audio, audioDuration } : {}),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const serverMsg = json?.data?.message;
        if (serverMsg?.id) {
          this.seenIncomingIds.add(serverMsg.id);
          const updated = { ...this._getThreads() };
          const uList = Array.isArray(updated[threadKey]) ? [...updated[threadKey]] : [];
          const idx = uList.findIndex((m) => m.id === localMsg.id);
          if (idx >= 0) uList[idx] = serverMsg;
          updated[threadKey] = uList;
          this._setThreads(updated);
        }
      } else {
        let errText = `Failed to send message (HTTP ${res.status}).`;
        try {
          const errJson = await res.json();
          if (errJson?.error?.message) errText = errJson.error.message;
        } catch {}
        showToast(errText, "error");
      }
    } catch {
      showToast("Network error — message saved locally only.", "error");
    }
  }
}
