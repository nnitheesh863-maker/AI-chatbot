/**
 * Friend Direct Messages Controller
 * ---------------------------------
 * Enables instant 1-on-1 friend messaging inside JARVIS AI.
 * - Live search/filter as you type a name
 * - Click any entered user's name to open their shared chat thread immediately
 * - Cross-tab instant sync via `storage` event + Express `/api/messages` sync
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
    this.searchText = "";
    this.pollTimer = null;
    this.bgPollTimer = null;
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
    this._startBackgroundSync();
  }

  _bindEvents() {
    document.getElementById("messages-close-btn")?.addEventListener("click", () => this.close());
    this.modal?.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    this.backBtn?.addEventListener("click", () => {
      this.paneEl?.classList.remove("has-active-thread");
    });

    // Live filter + quick-create row as user types a name
    this.addFriendInput?.addEventListener("input", () => {
      this.searchText = this.addFriendInput.value.trim();
      this.renderFriends();
    });

    this.addFriendForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this._openByTypedName(this.addFriendInput?.value.trim() || "");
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

    // Instant sync across multiple tabs in the same browser
    window.addEventListener("storage", (e) => {
      if (!e.key) return;
      if (
        e.key.includes("jarvis_ai_users_") ||
        e.key.includes("jarvis_ai_direct_messages_")
      ) {
        this.updateUnreadBadge();
        if (this.isOpen) {
          this.renderFriends();
          if (this.activeFriendKey) this.renderThread();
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
    }, 12000);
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
      // Stay in localStorage sync mode silently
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
    this.searchText = "";
    if (this.addFriendInput) this.addFriendInput.value = "";
    this.modal.hidden = false;

    await this._registerRemoteUser(me.name);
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
    this.pollTimer = setInterval(() => this.syncFromServer(), 3500);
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

  async resetForUserSwitch() {
    this.activeFriendKey = null;
    this.searchText = "";
    if (this.addFriendInput) this.addFriendInput.value = "";
    this.paneEl?.classList.remove("has-active-thread");
    const me = this.getCurrentUser();
    if (me) {
      await this._registerRemoteUser(me.name);
      await this.syncFromServer();
    }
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
    const me = this.getCurrentUser();
    const query = this.searchText.trim();
    const qLower = query.toLowerCase();
    const qKey = normalizeUserKey(query);

    const allFriends = this.getFriends();
    const filtered = query
      ? allFriends.filter((f) => f.name.toLowerCase().includes(qLower) || f.key.includes(qKey))
      : allFriends;

    this.friendsList.innerHTML = "";

    // Show instant clickable row when typing a new name not yet in the list
    const exactExists =
      qKey &&
      (allFriends.some((f) => f.key === qKey) || me?.key === qKey);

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
      empty.textContent = "Type a person's name above or sign in as another user to see them listed here.";
      this.friendsList.appendChild(empty);
      return;
    }

    for (const f of filtered) {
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
        ? `${f.lastMsg.fromKey === me?.key ? "You: " : ""}${f.lastMsg.text}`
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
    if (this.activeNameEl) this.activeNameEl.textContent = "Select a person";
    if (this.activeAvatarEl) this.activeAvatarEl.textContent = "F";
    if (this.inputEl) this.inputEl.disabled = true;
    if (this.sendBtn) this.sendBtn.disabled = true;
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
    if (this.activeAvatarEl) this.activeAvatarEl.textContent = friend.name.charAt(0).toUpperCase();
    if (this.inputEl) this.inputEl.disabled = false;
    if (this.sendBtn) this.sendBtn.disabled = !this.inputEl?.value.trim();

    const threadKey = makeThreadKey(me.key, friend.key);
    const msgs = Array.isArray(loadAllDirectThreads()[threadKey])
      ? loadAllDirectThreads()[threadKey]
      : [];

    if (!this.threadEl) return;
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
      bubble.textContent = msg.text;

      const meta = document.createElement("div");
      meta.className = "dm-msg__meta";
      meta.textContent = `${isMine ? "You" : msg.fromName} · ${formatTime(msg.timestamp)}`;

      row.append(bubble, meta);
      this.threadEl.appendChild(row);
    }

    if (wasNearBottom || msgs.length <= 12) {
      this.threadEl.scrollTop = this.threadEl.scrollHeight;
    }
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

    const threads = loadAllDirectThreads();
    const list = Array.isArray(threads[threadKey]) ? threads[threadKey] : [];
    list.push(localMsg);
    threads[threadKey] = list.slice(-120);
    saveAllDirectThreads(threads);
    this._markRead(friend.key);
    this.renderFriends();
    this.renderThread();
    this.threadEl.scrollTop = this.threadEl.scrollHeight;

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
