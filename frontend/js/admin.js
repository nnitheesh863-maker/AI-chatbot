/**
 * JARVIS AI — Admin Command Center Controller
 * -------------------------------------------
 * Authenticates via POST /api/admin/login, tracks every registered account,
 * every AI conversation turn, and every 1-on-1 direct message thread.
 */

const TOKEN_KEY = "jarvis_admin_session_token";

function resolveApiBase() {
  const { protocol, hostname, port } = window.location;
  if (protocol === "file:") return "http://localhost:5000/api";
  if ((hostname === "localhost" || hostname === "127.0.0.1") && port && port !== "5000") {
    return `http://${hostname}:5000/api`;
  }
  return "/api";
}

const API_BASE = resolveApiBase();

let adminToken = sessionStorage.getItem(TOKEN_KEY) || "";
let latestSnapshot = null;
let activeTab = "accounts";
let refreshTimer = null;

const loginScreen = document.getElementById("admin-login-screen");
const dashboard = document.getElementById("admin-dashboard");
const loginForm = document.getElementById("admin-login-form");
const passwordInput = document.getElementById("admin-password-input");
const loginError = document.getElementById("admin-login-error");
const searchInput = document.getElementById("admin-search");
const autoRefreshToggle = document.getElementById("auto-refresh-toggle");
const liveClock = document.getElementById("admin-live-clock");

function showToast(msg, isError = false) {
  const stack = document.getElementById("admin-toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${isError ? "is-error" : ""}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function updateClock() {
  if (!liveClock) return;
  liveClock.textContent = `LIVE: ${new Date().toLocaleString([], {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })}`;
}
setInterval(updateClock, 1000);
updateClock();

function showLogin() {
  if (loginScreen) loginScreen.hidden = false;
  if (dashboard) dashboard.hidden = true;
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function showDashboard() {
  if (loginScreen) loginScreen.hidden = true;
  if (dashboard) dashboard.hidden = false;
  startAutoRefresh();
}

function startAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  if (autoRefreshToggle?.checked) {
    refreshTimer = setInterval(fetchOverview, 5000);
  }
}

async function fetchOverview() {
  if (!adminToken) return;
  try {
    const res = await fetch(`${API_BASE}/admin/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      adminToken = "";
      showLogin();
      showToast("Admin session expired. Please sign in again.", true);
      return;
    }
    const json = await res.json();
    if (!res.ok || !json?.success) {
      showToast(json?.error?.message || "Failed to load admin overview.", true);
      return;
    }
    latestSnapshot = json.data;
    renderAll();
  } catch {
    showToast("Cannot reach backend server.", true);
  }
}

function renderAvatar(user) {
  if (user.avatar && user.avatar.startsWith("data:image/")) {
    const img = document.createElement("img");
    img.src = user.avatar;
    img.alt = user.name;
    img.className = "op-avatar";
    return img;
  }
  const span = document.createElement("span");
  span.className = "op-avatar";
  span.textContent = (user.name || "?").charAt(0).toUpperCase();
  return span;
}

function renderAll() {
  if (!latestSnapshot) return;
  const { stats, users = [], aiLogs = [], directThreads = [] } = latestSnapshot;
  const q = (searchInput?.value || "").trim().toLowerCase();

  document.getElementById("kpi-users").textContent = String(stats.totalUsers);
  document.getElementById("kpi-ai").textContent = String(stats.totalAiInteractions);
  document.getElementById("kpi-threads").textContent = String(stats.totalDirectThreads);
  document.getElementById("kpi-dms").textContent = String(stats.totalDirectMessages);

  const dbNote = document.getElementById("admin-db-note");
  if (dbNote) {
    dbNote.textContent = stats.databaseMode === "mongodb"
      ? "Storage: MongoDB Atlas LIVE — all accounts, AI chat histories, audit logs & DMs persist permanently."
      : "Storage: Local fallback mode (set MONGODB_URI to enable permanent MongoDB Atlas storage).";
  }

  // 1. Accounts Table
  const tbody = document.getElementById("accounts-tbody");
  if (tbody) {
    tbody.innerHTML = "";
    const filteredUsers = q
      ? users.filter((u) =>
          [u.name, u.phone, u.email, u.location, u.bio, (u.interests || []).join(" ")]
            .join(" ")
            .toLowerCase()
            .includes(q)
        )
      : users;

    if (filteredUsers.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 8;
      td.style.textAlign = "center";
      td.style.padding = "28px";
      td.style.color = "var(--muted)";
      td.textContent = "No accounts found yet.";
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const u of filteredUsers) {
        const tr = document.createElement("tr");

        const opTd = document.createElement("td");
        const cell = document.createElement("div");
        cell.className = "op-cell";
        cell.appendChild(renderAvatar(u));
        const info = document.createElement("div");
        const nm = document.createElement("strong");
        nm.textContent = u.name;
        info.appendChild(nm);
        if (u.bio) {
          const bio = document.createElement("div");
          bio.className = "op-bio";
          bio.textContent = u.bio;
          bio.title = u.bio;
          info.appendChild(bio);
        }
        cell.appendChild(info);
        opTd.appendChild(cell);

        const phoneTd = document.createElement("td");
        phoneTd.textContent = u.phone || "—";

        const emailTd = document.createElement("td");
        emailTd.textContent = u.email || "—";

        const locTd = document.createElement("td");
        locTd.textContent = u.location || "—";

        const intTd = document.createElement("td");
        if (Array.isArray(u.interests) && u.interests.length > 0) {
          const wrap = document.createElement("div");
          wrap.className = "tag-list";
          u.interests.forEach((tag) => {
            const chip = document.createElement("span");
            chip.className = "tag";
            chip.textContent = tag;
            wrap.appendChild(chip);
          });
          intTd.appendChild(wrap);
        } else {
          intTd.textContent = "—";
        }

        const countsTd = document.createElement("td");
        countsTd.textContent = `${u.aiChatCount || 0} / ${u.directMessageCount || 0}`;

        const seenTd = document.createElement("td");
        seenTd.textContent = formatDateTime(u.lastSeen);

        const actTd = document.createElement("td");
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-row-del";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => deleteUser(u.key, u.name));
        actTd.appendChild(delBtn);

        tr.append(opTd, phoneTd, emailTd, locTd, intTd, countsTd, seenTd, actTd);
        tbody.appendChild(tr);
      }
    }
  }

  // 2. AI Chat Logs
  const aiList = document.getElementById("ai-logs-list");
  if (aiList) {
    aiList.innerHTML = "";
    const filteredLogs = q
      ? aiLogs.filter((l) =>
          [l.userName, l.userMessage, l.assistantMessage, l.model].join(" ").toLowerCase().includes(q)
        )
      : aiLogs;

    if (filteredLogs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No AI chat logs recorded yet.";
      aiList.appendChild(empty);
    } else {
      for (const log of filteredLogs) {
        const card = document.createElement("article");
        card.className = "log-card";

        const head = document.createElement("div");
        head.className = "log-card__head";

        const left = document.createElement("div");
        left.style.display = "flex";
        left.style.alignItems = "center";
        left.style.gap = "8px";
        const u = document.createElement("span");
        u.className = "log-card__user";
        u.textContent = log.userName;
        const m = document.createElement("span");
        m.textContent = `· ${log.model}`;
        left.append(u, m);
        if (log.usedWebSearch) {
          const wb = document.createElement("span");
          wb.className = "log-web-badge";
          wb.textContent = "LIVE WEB";
          left.appendChild(wb);
        }

        const right = document.createElement("div");
        right.style.display = "flex";
        right.style.alignItems = "center";
        right.style.gap = "10px";
        const ts = document.createElement("span");
        ts.textContent = formatDateTime(log.timestamp);
        const del = document.createElement("button");
        del.type = "button";
        del.className = "btn-row-del";
        del.textContent = "Delete";
        del.addEventListener("click", () => deleteAiLog(log.id));
        right.append(ts, del);

        head.append(left, right);

        const qEl = document.createElement("div");
        qEl.className = "log-msg log-msg--user";
        qEl.textContent = `USER: ${log.userMessage}`;

        const aEl = document.createElement("div");
        aEl.className = "log-msg log-msg--ai";
        aEl.textContent = `JARVIS: ${log.assistantMessage}`;

        card.append(head, qEl, aEl);
        aiList.appendChild(card);
      }
    }
  }

  // 3. Direct Message Threads
  const dmList = document.getElementById("dm-threads-list");
  if (dmList) {
    dmList.innerHTML = "";
    const filteredThreads = q
      ? directThreads.filter((t) => {
          const hay = [
            t.participants.join(" "),
            ...t.messages.map((m) => `${m.fromName} ${m.toName} ${m.text}`),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        })
      : directThreads;

    if (filteredThreads.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No direct messages recorded yet.";
      dmList.appendChild(empty);
    } else {
      for (const thread of filteredThreads) {
        const card = document.createElement("div");
        card.className = "thread-card";

        const head = document.createElement("div");
        head.className = "thread-card__head";
        const title = document.createElement("span");
        title.textContent = `${thread.participants[0]} ↔ ${thread.participants[1]}`;
        const count = document.createElement("span");
        count.textContent = `${thread.messages.length} msgs`;
        head.append(title, count);

        const body = document.createElement("div");
        body.className = "thread-card__body";
        for (const msg of thread.messages) {
          const row = document.createElement("div");
          row.className = "dm-audit-row";
          const meta = document.createElement("div");
          meta.className = "dm-audit-meta";
          meta.textContent = `${msg.fromName} → ${msg.toName} · ${formatDateTime(msg.timestamp)}`;
          const txt = document.createElement("div");
          txt.textContent = msg.text;
          row.append(meta, txt);
          body.appendChild(row);
        }

        card.append(head, body);
        dmList.appendChild(card);
      }
    }
  }
}

async function deleteUser(key, name) {
  if (!window.confirm(`Remove operator "${name}" from the directory?`)) return;
  const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(key)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (res.ok) {
    showToast(`Deleted user "${name}".`);
    fetchOverview();
  } else {
    showToast("Failed to delete user.", true);
  }
}

async function deleteAiLog(id) {
  const res = await fetch(`${API_BASE}/admin/ai-logs/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (res.ok) {
    showToast("Deleted AI log entry.");
    fetchOverview();
  } else {
    showToast("Failed to delete log entry.", true);
  }
}

// Password visibility toggle
const togglePwBtn = document.getElementById("toggle-password-btn");
togglePwBtn?.addEventListener("click", () => {
  if (!passwordInput) return;
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  togglePwBtn.setAttribute("aria-pressed", String(!showing));
  togglePwBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  togglePwBtn.setAttribute("title", showing ? "Show password" : "Hide password");
  const openIcon = togglePwBtn.querySelector(".eye-open");
  const closedIcon = togglePwBtn.querySelector(".eye-closed");
  if (openIcon) openIcon.hidden = !showing;
  if (closedIcon) closedIcon.hidden = showing;
});

// Login submit
loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (loginError) loginError.hidden = true;
  const password = passwordInput?.value || "";
  try {
    const res = await fetch(`${API_BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const json = await res.json();
    if (!res.ok || !json?.success) {
      if (loginError) {
        loginError.textContent = json?.error?.message || "Invalid password.";
        loginError.hidden = false;
      }
      return;
    }
    adminToken = json.data.token;
    sessionStorage.setItem(TOKEN_KEY, adminToken);
    passwordInput.value = "";
    showDashboard();
    fetchOverview();
  } catch {
    if (loginError) {
      loginError.textContent = "Cannot connect to backend server.";
      loginError.hidden = false;
    }
  }
});

// Tabs
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach((t) => {
      const selected = t.dataset.tab === activeTab;
      t.classList.toggle("is-active", selected);
      t.setAttribute("aria-selected", String(selected));
    });
    document.getElementById("panel-accounts").hidden = activeTab !== "accounts";
    document.getElementById("panel-ai-logs").hidden = activeTab !== "ai-logs";
    document.getElementById("panel-dms").hidden = activeTab !== "dms";
  });
});

searchInput?.addEventListener("input", renderAll);
autoRefreshToggle?.addEventListener("change", startAutoRefresh);
document.getElementById("refresh-btn")?.addEventListener("click", () => {
  fetchOverview();
  showToast("Refreshed.");
});
document.getElementById("logout-btn")?.addEventListener("click", () => {
  sessionStorage.removeItem(TOKEN_KEY);
  adminToken = "";
  latestSnapshot = null;
  showLogin();
});
document.getElementById("export-btn")?.addEventListener("click", () => {
  if (!latestSnapshot) return;
  const blob = new Blob([JSON.stringify(latestSnapshot, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `jarvis-admin-audit-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Audit snapshot exported.");
});

// Auto-resume active session
if (adminToken) {
  showDashboard();
  fetchOverview();
} else {
  showLogin();
}
