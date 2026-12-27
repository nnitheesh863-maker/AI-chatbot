/**
 * UI Rendering & Feedback Helpers
 * -------------------------------
 * Handles DOM creation, sidebar grouping, modals, toasts, and state badges.
 */

import { renderMarkdown, escapeHtml } from "./markdown.js";

const AI_ICON_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <circle cx="12" cy="12" r="9" stroke-dasharray="4 3" />
  </svg>
`;

const COPY_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
  </svg>
`;

const REGEN_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" />
  </svg>
`;

const CHAT_SVG = `
  <svg class="history-item__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
  </svg>
`;

const TRASH_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4h6v2" />
  </svg>
`;

function formatShortIsoDate(iso) {
  if (!iso || typeof iso !== "string") return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatSourceTypeTag(sourceType) {
  const map = {
    official_government: "GOV",
    official_docs: "DOCS",
    official_company: "OFFICIAL",
    live_data_api: "LIVE API",
    research_reference: "REF",
    news: "NEWS",
    web: "WEB",
  };
  return map[sourceType] || "WEB";
}

function formatCategoryLabel(category) {
  return String(category || "GENERAL_KNOWLEDGE").replace(/_/g, " ");
}

function buildSourceRow(s) {
  if (!s?.url || !/^https?:\/\//i.test(s.url)) return null;
  const item = document.createElement("a");
  item.className = "intel-source";
  item.href = s.url;
  item.target = "_blank";
  item.rel = "noopener noreferrer";

  const top = document.createElement("div");
  top.className = "intel-source__top";

  const tag = document.createElement("span");
  tag.className = `intel-tag intel-tag--${(s.sourceType || "web").replace(/[^a-z_]/gi, "")}`;
  tag.textContent = formatSourceTypeTag(s.sourceType);

  const title = document.createElement("span");
  title.className = "intel-source__title";
  title.textContent = s.title || s.domain || s.url;
  top.append(tag, title);

  const meta = document.createElement("div");
  meta.className = "intel-source__meta";
  const domain = document.createElement("span");
  domain.textContent = s.domain || "";
  const pubDate = formatShortIsoDate(s.publishedAt);
  const updDate = formatShortIsoDate(s.updatedAt);
  const dateEl = document.createElement("span");
  dateEl.className = pubDate || updDate ? "intel-source__date" : "intel-source__date is-unlisted";
  dateEl.textContent = pubDate ? `Pub: ${pubDate}` : updDate ? `Updated: ${updDate}` : "Date unlisted";
  meta.append(domain, dateEl);

  item.append(top, meta);
  return item;
}

function buildIntelligencePanel(intel, fallbackSources = []) {
  if (!intel || typeof intel !== "object") return null;

  const category = intel.category || "GENERAL_KNOWLEDGE";
  const status = intel.retrievalStatus || "skipped";
  const sources = Array.isArray(intel.sources) && intel.sources.length > 0
    ? intel.sources
    : Array.isArray(fallbackSources) ? fallbackSources : [];
  const hasComparison = Boolean(intel.comparison?.applicable);

  // Keep pure general knowledge responses uncluttered
  if (category === "GENERAL_KNOWLEDGE" && status === "skipped" && !hasComparison && sources.length === 0) {
    return null;
  }

  const panel = document.createElement("div");
  panel.className = "intel-panel";

  const header = document.createElement("div");
  header.className = "intel-header";

  const catBadge = document.createElement("span");
  catBadge.className = "intel-pill intel-pill--category";
  catBadge.textContent = formatCategoryLabel(category);
  header.appendChild(catBadge);

  const statusBadge = document.createElement("span");
  if (status === "success") {
    statusBadge.className = "intel-pill intel-pill--verified";
    statusBadge.textContent = `VERIFIED · ${sources.length} SOURCE${sources.length === 1 ? "" : "S"}`;
  } else if (status === "failed") {
    statusBadge.className = "intel-pill intel-pill--failed";
    statusBadge.textContent = "UNVERIFIED · LIVE FAILED";
  } else {
    statusBadge.className = "intel-pill intel-pill--skipped";
    statusBadge.textContent = "NO SCRAPE NEEDED";
  }
  header.appendChild(statusBadge);

  if (intel.retrievedAt && status !== "skipped") {
    const timeBadge = document.createElement("span");
    timeBadge.className = "intel-time";
    timeBadge.textContent = `Checked ${formatTime(intel.retrievedAt)}`;
    header.appendChild(timeBadge);
  }

  panel.appendChild(header);

  if (intel.verificationNote && (status === "failed" || hasComparison)) {
    const note = document.createElement("div");
    note.className = `intel-note ${status === "failed" ? "intel-note--warn" : ""}`;
    note.textContent = intel.verificationNote;
    panel.appendChild(note);
  }

  if (hasComparison) {
    const cmpDetails = document.createElement("details");
    cmpDetails.className = "intel-comparison";
    const cmpSummary = document.createElement("summary");
    const cmpStatusLabel = String(intel.comparison.status || "incomplete").replace(/_/g, " ").toUpperCase();
    cmpSummary.textContent = `Historical (≤ 2021) vs Current · ${cmpStatusLabel}`;
    cmpDetails.appendChild(cmpSummary);

    const grid = document.createElement("div");
    grid.className = "intel-cmp-grid";

    const histBox = document.createElement("div");
    histBox.className = "intel-cmp-col";
    const histTitle = document.createElement("div");
    histTitle.className = "intel-cmp-heading intel-cmp-heading--hist";
    histTitle.textContent = "HISTORICAL (≤ 2021)";
    histBox.appendChild(histTitle);
    const histItems = (intel.comparison.historicalSources || []).map(buildSourceRow).filter(Boolean);
    if (histItems.length > 0) {
      histItems.forEach((el) => histBox.appendChild(el));
    } else {
      const empty = document.createElement("div");
      empty.className = "intel-cmp-empty";
      empty.textContent = "No dated ≤ 2021 archive retrieved.";
      histBox.appendChild(empty);
    }

    const curBox = document.createElement("div");
    curBox.className = "intel-cmp-col";
    const curTitle = document.createElement("div");
    curTitle.className = "intel-cmp-heading intel-cmp-heading--cur";
    curTitle.textContent = "CURRENT REAL-WORLD";
    curBox.appendChild(curTitle);
    const curItems = (intel.comparison.currentSources || []).map(buildSourceRow).filter(Boolean);
    if (curItems.length > 0) {
      curItems.forEach((el) => curBox.appendChild(el));
    } else {
      const empty = document.createElement("div");
      empty.className = "intel-cmp-empty";
      empty.textContent = "No current source retrieved.";
      curBox.appendChild(empty);
    }

    grid.append(histBox, curBox);
    cmpDetails.appendChild(grid);
    panel.appendChild(cmpDetails);
  }

  if (sources.length > 0 && !hasComparison) {
    const srcDetails = document.createElement("details");
    srcDetails.className = "intel-sources-box";
    if (sources.length <= 4) srcDetails.open = true;
    const summary = document.createElement("summary");
    summary.textContent = `Sources (${sources.length})`;
    srcDetails.appendChild(summary);

    const list = document.createElement("div");
    list.className = "intel-source-list";
    sources.slice(0, 6).forEach((s) => {
      const row = buildSourceRow(s);
      if (row) list.appendChild(row);
    });
    if (list.children.length > 0) {
      srcDetails.appendChild(list);
      panel.appendChild(srcDetails);
    }
  }

  return panel;
}

export function formatTime(isoString) {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getDateGroupLabel(isoString) {
  const date = new Date(isoString);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const ts = date.getTime();
  if (ts >= startOfToday) return "Today";
  if (ts >= startOfYesterday) return "Yesterday";
  return "Earlier";
}

export function showToast(message, type = "info") {
  const stack = document.getElementById("toast-stack");
  if (!stack) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type !== "info" ? `toast--${type}` : ""}`;
  toast.textContent = message;
  stack.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), 240);
  }, 2800);
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function setCoreVisualState(state, cores = []) {
  const miniOrb = document.getElementById("mini-orb");
  const coreStage = document.getElementById("core-stage");
  const hudLabel = document.getElementById("hud-state-label");
  const telemetryStatus = document.getElementById("telemetry-status");

  if (miniOrb) miniOrb.dataset.state = state;
  if (coreStage) coreStage.dataset.state = state;
  if (hudLabel) hudLabel.textContent = state.toUpperCase();
  if (telemetryStatus) {
    telemetryStatus.textContent =
      state === "thinking" ? "PROCESSING" : state === "responding" ? "STREAMING" : state === "error" ? "ALERT" : "ONLINE";
  }

  cores.forEach((core) => core?.setState(state));
}

export function triggerSonarRipple() {
  const stage = document.getElementById("core-stage");
  if (!stage) return;
  const ripple = document.createElement("span");
  ripple.className = "sonar-ripple";
  stage.appendChild(ripple);
  setTimeout(() => ripple.remove(), 1000);
}

export function updateServerStatusUI(health) {
  const sidebarDot = document.getElementById("sidebar-status-dot");
  const headerDot = document.getElementById("header-status-dot");
  const sidebarText = document.getElementById("sidebar-status-text");
  const modelText = document.getElementById("model-badge-text");
  const telemetryModel = document.getElementById("telemetry-model");
  const banner = document.getElementById("system-banner");
  const bannerText = document.getElementById("system-banner-text");
  const settingsInfo = document.getElementById("settings-server-info");

  const setDot = (dot, mode) => {
    if (!dot) return;
    dot.className = `status-dot status-dot--${mode}`;
  };

  if (!health.ok) {
    setDot(sidebarDot, "offline");
    setDot(headerDot, "offline");
    if (sidebarText) sidebarText.textContent = "Backend offline";
    if (banner && bannerText) {
      banner.hidden = false;
      bannerText.textContent = health.error || "Cannot reach Express backend on port 5000.";
    }
    if (settingsInfo) settingsInfo.textContent = "Offline — start the server with npm start in backend/.";
    return;
  }

  const shortModel = (health.model || "DeepSeek-V4.1-Flash").split("/").pop();
  if (modelText) modelText.textContent = shortModel;
  if (telemetryModel) telemetryModel.textContent = shortModel.toUpperCase().slice(0, 14);

  if (health.configured) {
    const dbLabel = health.database?.connected ? "MongoDB Live" : "Local Store";
    setDot(sidebarDot, "online");
    setDot(headerDot, "online");
    if (sidebarText) sidebarText.textContent = health.database?.connected ? "AI + DB Online" : "AI Connected";
    if (banner) banner.hidden = true;
    if (settingsInfo) settingsInfo.textContent = `Connected · ${health.model} · ${dbLabel}`;
  } else {
    setDot(sidebarDot, "warning");
    setDot(headerDot, "warning");
    if (sidebarText) sidebarText.textContent = "HF_TOKEN not set";
    if (banner && bannerText) {
      banner.hidden = false;
      bannerText.textContent =
        "Server is running, but HF_TOKEN is not configured yet. Add your Hugging Face token to backend/.env and restart.";
    }
    if (settingsInfo) settingsInfo.textContent = "Server online · Add HF_TOKEN in backend/.env";
  }
}

export function renderHistoryList(conversations, activeId, searchQuery, callbacks) {
  const container = document.getElementById("history-list");
  if (!container) return;

  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? conversations.filter((c) => {
        if (c.title.toLowerCase().includes(query)) return true;
        return c.messages.some((m) => m.content.toLowerCase().includes(query));
      })
    : conversations;

  container.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = query ? "No matching conversations." : "Your conversations will appear here.";
    container.appendChild(empty);
    return;
  }

  const groups = { Today: [], Yesterday: [], Earlier: [] };
  filtered.forEach((conv) => {
    const label = getDateGroupLabel(conv.updatedAt || conv.createdAt);
    groups[label].push(conv);
  });

  Object.entries(groups).forEach(([label, items]) => {
    if (items.length === 0) return;

    const groupEl = document.createElement("div");
    groupEl.className = "history-group";

    const heading = document.createElement("div");
    heading.className = "history-group__label";
    heading.textContent = label;
    groupEl.appendChild(heading);

    items.forEach((conv) => {
      const item = document.createElement("div");
      item.className = `history-item ${conv.id === activeId ? "is-active" : ""}`;
      item.tabIndex = 0;
      item.setAttribute("role", "button");
      item.setAttribute("aria-label", `Open conversation: ${conv.title}`);
      item.innerHTML = `
        ${CHAT_SVG}
        <span class="history-item__title">${escapeHtml(conv.title)}</span>
        <button class="history-item__delete" type="button" aria-label="Delete conversation" title="Delete conversation">
          ${TRASH_SVG}
        </button>
      `;

      const openConv = () => callbacks.onSelect(conv.id);
      item.addEventListener("click", (e) => {
        if (e.target.closest(".history-item__delete")) return;
        openConv();
      });
      item.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openConv();
        }
      });

      const delBtn = item.querySelector(".history-item__delete");
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onDelete(conv.id);
      });

      groupEl.appendChild(item);
    });

    container.appendChild(groupEl);
  });
}

/**
 * Create a single message row DOM element.
 */
export function createMessageElement(message, options = {}) {
  const row = document.createElement("article");
  row.className = `message-row message-row--${message.role} ${message.isError ? "message-row--error" : ""}`;
  row.dataset.messageId = message.id || "";

  const avatar = document.createElement("div");
  avatar.className = `message-avatar ${message.role === "user" ? "message-avatar--user" : "message-avatar--ai"}`;
  if (message.role === "user") {
    if (options.userAvatar && options.userAvatar.startsWith("data:image/")) {
      const img = document.createElement("img");
      img.src = options.userAvatar;
      img.alt = options.userName || "User";
      img.className = "avatar-img";
      avatar.appendChild(img);
    } else {
      avatar.textContent = (options.userName || "U").charAt(0).toUpperCase();
    }
  } else {
    avatar.innerHTML = AI_ICON_SVG;
  }

  const wrap = document.createElement("div");
  wrap.className = "message-content-wrap";

  const bubble = document.createElement("div");
  bubble.className = `message-bubble ${message.role === "assistant" && !message.isError ? "markdown-body" : ""}`;

  if (message.role === "user" || message.isError) {
    if (message.role === "user" && message.image && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(message.image)) {
      const imgWrap = document.createElement("button");
      imgWrap.type = "button";
      imgWrap.className = "msg-image-btn";
      imgWrap.title = "Click to zoom image";
      const img = document.createElement("img");
      img.src = message.image;
      img.alt = "Uploaded image";
      img.className = "msg-image";
      imgWrap.appendChild(img);
      imgWrap.addEventListener("click", () => {
        const box = document.getElementById("image-lightbox");
        const boxImg = document.getElementById("lightbox-img");
        if (box && boxImg) {
          boxImg.src = message.image;
          box.hidden = false;
        }
      });
      bubble.appendChild(imgWrap);
    }
    const textDiv = document.createElement("div");
    textDiv.className = "msg-user-text";
    textDiv.textContent = message.content;
    bubble.appendChild(textDiv);
  } else {
    if (message.reasoning) {
      const details = document.createElement("details");
      details.className = "reasoning-box";
      const summary = document.createElement("summary");
      summary.textContent = "Reasoning process";
      const content = document.createElement("div");
      content.className = "reasoning-box__content";
      content.textContent = message.reasoning;
      details.append(summary, content);
      bubble.appendChild(details);
    }

    const mdContainer = document.createElement("div");
    mdContainer.className = "md-content";
    mdContainer.innerHTML = renderMarkdown(message.content);
    bubble.appendChild(mdContainer);

    const intelPanel = buildIntelligencePanel(message.intelligence, message.sources);
    if (intelPanel) {
      bubble.appendChild(intelPanel);
    } else if (Array.isArray(message.sources) && message.sources.length > 0) {
      const srcWrap = document.createElement("div");
      srcWrap.className = "source-chips";
      message.sources.slice(0, 4).forEach((s) => {
        if (!s?.url || !/^https?:\/\//i.test(s.url)) return;
        const a = document.createElement("a");
        a.className = "source-chip";
        a.href = s.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = `↗ ${s.title || s.url}`;
        srcWrap.appendChild(a);
      });
      if (srcWrap.children.length > 0) {
        bubble.appendChild(srcWrap);
      }
    }
  }

  const meta = document.createElement("div");
  meta.className = "message-meta";

  const timeEl = document.createElement("span");
  timeEl.textContent = formatTime(message.timestamp);
  meta.appendChild(timeEl);

  const actions = document.createElement("div");
  actions.className = "message-actions";

  if (message.role === "user") {
    const copyQuestionBtn = document.createElement("button");
    copyQuestionBtn.className = "msg-action-btn";
    copyQuestionBtn.type = "button";
    copyQuestionBtn.setAttribute("aria-label", "Copy question");
    copyQuestionBtn.title = "Copy question";
    copyQuestionBtn.innerHTML = `${COPY_SVG}<span>Copy</span>`;
    copyQuestionBtn.addEventListener("click", async () => {
      const ok = await copyToClipboard(message.content || "");
      if (ok) {
        copyQuestionBtn.classList.add("is-done");
        copyQuestionBtn.querySelector("span").textContent = "Copied";
        showToast("Question copied to clipboard.", "success");
        setTimeout(() => {
          copyQuestionBtn.classList.remove("is-done");
          copyQuestionBtn.querySelector("span").textContent = "Copy";
        }, 1800);
      }
    });
    actions.appendChild(copyQuestionBtn);
    meta.appendChild(actions);
  } else if (message.role === "assistant") {
    if (!message.isError) {
      const copyBtn = document.createElement("button");
      copyBtn.className = "msg-action-btn";
      copyBtn.type = "button";
      copyBtn.innerHTML = `${COPY_SVG}<span>Copy</span>`;
      copyBtn.addEventListener("click", async () => {
        const ok = await copyToClipboard(message.content);
        if (ok) {
          copyBtn.classList.add("is-done");
          copyBtn.querySelector("span").textContent = "Copied";
          showToast("Response copied to clipboard.", "success");
          setTimeout(() => {
            copyBtn.classList.remove("is-done");
            copyBtn.querySelector("span").textContent = "Copy";
          }, 1800);
        }
      });
      actions.appendChild(copyBtn);
    }

    if (options.isLastAssistant && options.onRegenerate) {
      const regenBtn = document.createElement("button");
      regenBtn.className = "msg-action-btn";
      regenBtn.type = "button";
      regenBtn.innerHTML = `${REGEN_SVG}<span>${message.isError ? "Retry" : "Regenerate"}</span>`;
      regenBtn.addEventListener("click", () => options.onRegenerate());
      actions.appendChild(regenBtn);
    }

    meta.appendChild(actions);
  }

  wrap.append(bubble, meta);
  row.append(avatar, wrap);
  return row;
}

/**
 * Custom glassmorphic confirmation dialog (replaces window.confirm).
 */
export function askConfirm(title, message, confirmLabel = "Confirm") {
  return new Promise((resolve) => {
    const modal = document.getElementById("confirm-modal");
    const titleEl = document.getElementById("confirm-title");
    const msgEl = document.getElementById("confirm-message");
    const acceptBtn = document.getElementById("confirm-accept-btn");
    const cancelBtn = document.getElementById("confirm-cancel-btn");
    const closeBtn = document.getElementById("confirm-close-btn");

    if (!modal) return resolve(false);
    titleEl.textContent = title;
    msgEl.textContent = message;
    acceptBtn.textContent = confirmLabel;
    modal.hidden = false;

    const finish = (result) => {
      modal.hidden = true;
      acceptBtn.removeEventListener("click", onAccept);
      cancelBtn.removeEventListener("click", onCancel);
      closeBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);
      resolve(result);
    };

    const onAccept = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = (e) => { if (e.target === modal) finish(false); };
    const onKey = (e) => { if (e.key === "Escape") finish(false); };

    acceptBtn.addEventListener("click", onAccept);
    cancelBtn.addEventListener("click", onCancel);
    closeBtn.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);
    acceptBtn.focus();
  });
}

export function setSidebarOpen(isOpen) {
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  const menuBtn = document.getElementById("menu-btn");
  sidebar?.classList.toggle("is-open", isOpen);
  backdrop?.classList.toggle("is-open", isOpen);
  menuBtn?.setAttribute("aria-expanded", String(isOpen));
}
