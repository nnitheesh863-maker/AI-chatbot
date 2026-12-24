/**
 * Friend Direct Messages Controller
 * ---------------------------------
 * Enables 1-on-1 friend messaging between operators inside JARVIS AI.
 * Hybrid sync: uses Express `/api/messages` when available and persists
 * seamlessly in `localStorage` so threads stay visible across user switches
 * on the same device or offline.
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

export class MessagesManager {
  constructor({ getCurrentUser }) {
    this.getCurrentUser = getCurrentUser;
    this.activeFriendKey = null;
    this.pollTimer = null;
    this.isOpen = false;

    this.modal = document.getElementById("messages-modal");
    this.friendsList = document.getElementById("dm-friends-list");
    this.threadEl = document.getElementById("dm-thread");
    this.activeNameEl = document.getElementById("dm-active-name");
    this.activeAvatarEl = document.getElementById("dm-active-avatar");
    this.composerForm = document.getElementById("dm-form");
    this.inputEl = document.getElementById("dm-input");
    this.sendBtn = document.getElementById("dm-send-btn");
    this.addFriendForm = document.getElementById("dm-add-friend-form");
    this.addFriendInput = document.getElementById("dm-add-friend-input");
    this.unreadBadge = document.getElementById("messages-unread-badge");
    this.paneEl = document.getElementById("dm-shell");
    this.backBtn = document.getElementById("dm-back-btn");

    this._bindEvents();
  }

  _bindEvents() {
    document.getElementById("messages-close-btn")?.addEventListener("click", () => this.close());
    this.modal?.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    this.backBtn?.addEventListener("click", () => {
      this.paneEl?.classList.remove("has-active-thread");
    });

    this.addFriendForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawName = this.addFriendInput?.value.trim() || "";
      const me = this.getCurrentUser();
      if (!me) return;
      const key = normalizeUserKey(rawName);
      if (!key || rawName.length < 2) {
        showToast("Enter a valid friend name (2+ characters).", "error");
        return;
      }
      if (key === me.key) {
        showToast("That's you! Enter a friend's name.", "error");
        return;
      }
      const friend = registerLocalUser(rawName);
      this.addFriendInput.value = "";
      this._registerRemoteUser(friend.name);
      this.selectFriend(friend.key);
      showToast(`Opened chat with ${friend.name}.`, "success");
    });

    this.inputEl?.addEventListener("input", () => {
      if (this.sendBtn) {
        this.sendBtn.disabled = !this.activeFriendKey || !this.inputEl.value.trim();
      }
    });

    this.composerForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this.sendDirectMessage();
    });
  }

  async _registerRemoteUser(name) {
    try {
      await fetch(`${API_BASE}/users/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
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
        mergeUsers(json.data.users);
      }

      if (Array.isArray(json.data.threads)) {
        const localMap = loadAllDirectThreads();
        for (const remote of json.data.threads) {
          if (!remote?.threadKey || !Array.isArray(remote.messages)) continue;
          const existing = Array.isArray(localMap[remote.threadKey]) ? localMap[remote.threadKey] : [];
          const byId = new Map();
          existing.forEach((m) => byId.set(m.id, m));
          remote.messages.forEach((m) => byId.set(m.id, m));
          localMap[remote.threadKey] = Array.from(byId.values()).sort((a, b) =>
            String(a.timestamp).localeCompare(String(b.timestamp))
          );
        }
        saveAllDirectThreads(localMap);
      }
    } catch {
      // Silently stay in localStorage sync mode
    }
    this.updateUnreadBadge();
    if (this.isOpen) {
      this.renderFriends();
      if (this.activeFriendKey) this.renderThread();
    }
  }

  getFriends() {
    const me = this.getCurrentUser();
    if (!me) return [];
    const threads = loadAllDirectThreads();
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
    if (!this.unreadBadge) return;
    this.unreadBadge.hidden = total === 0;
    this.unreadBadge.textContent = total > 9 ? "9+" : String(total);
  }

  async open() {
    const me = this.getCurrentUser();
    if (!me || !this.modal) return;
    this.isOpen = true;
    this.modal.hidden = false;
    this._registerRemoteUser(me.name);
    await this.syncFromServer();
    this.renderFriends();

    const friends = this.getFriends();
    if (this.activeFriendKey && friends.some((f) => f.key === this.activeFriendKey)) {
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
    this.pollTimer = setInterval(() => this.syncFromServer(), 5000);
  }

  close() {
    this.isOpen = false;
    if (this.modal) this.modal.hidden = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.updateUnreadBadge();
  }

  resetForUserSwitch() {
    this.activeFriendKey = null;
    this.paneEl?.classList.remove("has-active-thread");
    const me = this.getCurrentUser();
    if (me) this._registerRemoteUser(me.name);
    this.updateUnreadBadge();
    if (this.isOpen) {
      this.renderFriends();
      this.renderEmptyThread();
    }
  }

  selectFriend(friendKey) {
    this.activeFriendKey = friendKey;
    this._markRead(friendKey);
    this.paneEl?.classList.add("has-active-thread");
    this.renderFriends();
    this.renderThread();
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
    const friends = this.getFriends();
    this.friendsList.innerHTML = "";

    if (friends.length === 0) {
      const empty = document.createElement("div");
      empty.className = "dm-empty-friends";
      empty.textContent = "No friends yet. Add a friend's name above or switch users to start messaging!";
      this.friendsList.appendChild(empty);
      return;
    }

    for (const f of friends) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `dm-friend ${f.key === this.activeFriendKey ? "is-active" : ""}`;

      const avatar = document.createElement("span");
      avatar.className = "dm-friend__avatar";
      avatar.textContent = f.name.charAt(0).toUpperCase();

      const info = document.createElement("span");
      info.className = "dm-friend__info";

      const name = document.createElement("span");
      name.className = "dm-friend__name";
      name.textContent = f.name;

      const preview = document.createElement("span");
      preview.className = "dm-friend__preview";
      preview.textContent = f.lastMsg
        ? `${f.lastMsg.fromKey === this.getCurrentUser()?.key ? "You: " : ""}${f.lastMsg.text}`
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
    if (this.activeNameEl) this.activeNameEl.textContent = "Select a friend";
    if (this.activeAvatarEl) this.activeAvatarEl.textContent = "F";
    if (this.inputEl) this.inputEl.disabled = true;
    if (this.sendBtn) this.sendBtn.disabled = true;
    if (this.threadEl) {
      this.threadEl.innerHTML = "";
      const empty = document.createElement("div");
      empty.className = "dm-empty-thread";
      empty.textContent = "Pick a friend on the left or add a friend by name to exchange direct messages.";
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
    if (this.activeAvatarEl) this.activeAvatarEl.textContent = friend.name.charAt(0).toUpperCase();
    if (this.inputEl) this.inputEl.disabled = false;
    if (this.sendBtn) this.sendBtn.disabled = !this.inputEl?.value.trim();

    const threadKey = makeThreadKey(me.key, friend.key);
    const msgs = Array.isArray(loadAllDirectThreads()[threadKey])
      ? loadAllDirectThreads()[threadKey]
      : [];

    if (!this.threadEl) return;
    this.threadEl.innerHTML = "";

    if (msgs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "dm-empty-thread";
      empty.textContent = `Start a conversation with ${friend.name}. Messages here are visible to both ${me.name} and ${friend.name}.`;
      this.threadEl.appendChild(empty);
      return;
    }

    for (const msg of msgs) {
      const isMine = msg.fromKey === me.key;
      const row = document.createElement("div");
      row.className = `dm-msg ${isMine ? "dm-msg--mine" : "dm-msg--theirs"}`;

      const bubble = document.createElement("div");
      bubble.className = "dm-msg__bubble";
      bubble.textContent = msg.text;

      const meta = document.createElement("div");
      meta.className = "dm-msg__meta";
      meta.textContent = `${isMine ? "You" : msg.fromName} · ${formatTime(msg.timestamp)}`;

      row.append(bubble, meta);
      this.threadEl.appendChild(row);
    }

    this.threadEl.scrollTop = this.threadEl.scrollHeight;
  }

  async sendDirectMessage() {
    const me = this.getCurrentUser();
    const friend = loadUsers().find((u) => u.key === this.activeFriendKey);
    const text = this.inputEl?.value.trim() || "";
    if (!me || !friend || !text) return;

    this.inputEl.value = "";
    if (this.sendBtn) this.sendBtn.disabled = true;

    const threadKey = makeThreadKey(me.key, friend.key);
    const localMsg = {
      id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fromKey: me.key,
      fromName: me.name,
      toKey: friend.key,
      toName: friend.name,
      text,
      timestamp: new Date().toISOString(),
    };

    // Save immediately to shared localStorage thread (instant optimistic UX)
    const threads = loadAllDirectThreads();
    const list = Array.isArray(threads[threadKey]) ? threads[threadKey] : [];
    list.push(localMsg);
    threads[threadKey] = list.slice(-120);
    saveAllDirectThreads(threads);
    this._markRead(friend.key);
    this.renderFriends();
    this.renderThread();

    // Sync to Express backend for active multi-browser visibility
    try {
      const res = await fetch(`${API_BASE}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: me.name, to: friend.name, text }),
      });
      if (res.ok) {
        const json = await res.json();
        const serverMsg = json?.data?.message;
        if (serverMsg?.id) {
          const updated = loadAllDirectThreads();
          const uList = updated[threadKey] || [];
          const idx = uList.findIndex((m) => m.id === localMsg.id);
          if (idx >= 0) uList[idx] = serverMsg;
          updated[threadKey] = uList;
          saveAllDirectThreads(updated);
        }
      }
    } catch {
      // Saved locally even if server isn't reachable
    }
  }
}
