/**
 * JARVIS AI — Application Bootstrap
 * ---------------------------------
 * Wires together operator identity, per-user isolated chat history,
 * friend direct messaging, the 3D WebGL core, ambient particles,
 * backend health checks, keyboard shortcuts, and interactive UI controls.
 */

import { checkServerHealth, API_BASE } from "./api.js";
import { mountJarvisCore, initAmbientParticles } from "./core3d.js";
import {
  loadSettings,
  saveSettings,
  loadCurrentUser,
  saveCurrentUser,
  loadUsers,
  mergeUsers,
  registerLocalUser,
  normalizeUserKey,
} from "./storage.js";
import { ChatManager } from "./chat.js";
import { MessagesManager } from "./messages.js";
import { ProfileEditor } from "./profile.js";
import {
  updateServerStatusUI,
  setSidebarOpen,
  askConfirm,
  copyToClipboard,
  showToast,
  triggerSonarRipple,
} from "./ui.js";

const MAX_INPUT_LEN = 4000;

document.addEventListener("DOMContentLoaded", async () => {
  let settings = loadSettings();
  let currentUser = loadCurrentUser();
  const cores = [];

  // Initialize ambient background particle field
  const particles = initAmbientParticles(document.getElementById("bg-particles"));
  particles.setEnabled(settings.particles);

  // Initialize hero 3D WebGL JARVIS Core (loads assets/jarvis_core.glb)
  const heroCanvas = document.getElementById("hero-core-canvas");
  const hudCanvas = document.getElementById("hud-core-canvas");
  const heroCore = await mountJarvisCore(heroCanvas);
  if (heroCore) cores.push(heroCore);

  let hudCore = null;

  // Profile UI helpers
  const profileNameEl = document.getElementById("profile-name");
  const profileAvatarEl = document.getElementById("profile-avatar");
  const welcomeTitleEl = document.querySelector(".welcome-title");

  function syncUserUI() {
    const name = currentUser?.name || "Operator";
    if (profileNameEl) profileNameEl.textContent = name;
    if (profileAvatarEl) {
      profileAvatarEl.innerHTML = "";
      if (currentUser?.avatar && currentUser.avatar.startsWith("data:image/")) {
        const img = document.createElement("img");
        img.src = currentUser.avatar;
        img.alt = name;
        img.className = "avatar-img";
        profileAvatarEl.appendChild(img);
      } else {
        profileAvatarEl.textContent = name.charAt(0).toUpperCase();
      }
    }
    if (welcomeTitleEl && currentUser) {
      welcomeTitleEl.innerHTML = "";
      welcomeTitleEl.append(`Welcome, ${name}. I'm `);
      const span = document.createElement("span");
      span.className = "gradient-text";
      span.textContent = "JARVIS AI";
      welcomeTitleEl.appendChild(span);
    }
  }

  // Initialize Chat Manager scoped to active user
  const chat = new ChatManager({
    getSettings: () => settings,
    getCores: () => cores,
    getUserKey: () => currentUser?.key || "guest",
    getCurrentUser: () => currentUser,
  });

  // Initialize Friend Direct Messages Manager
  const messages = new MessagesManager({
    getCurrentUser: () => currentUser,
  });

  function applyActiveUser(user) {
    currentUser = user;
    saveCurrentUser(user);
    syncUserUI();
    chat.switchUser(user.key);
    messages.resetForUserSwitch();
    messages.syncFromServer();
  }

  syncUserUI();
  chat.renderSidebar();
  chat.renderChatView();
  if (currentUser) {
    chat.syncFromServer();
    messages.syncFromServer();
  }

  // Operator Identity Modal
  const authModal = document.getElementById("auth-modal");
  const authForm = document.getElementById("auth-form");
  const authInput = document.getElementById("auth-name-input");
  const authError = document.getElementById("auth-error");
  const authRecent = document.getElementById("auth-recent");
  const authChips = document.getElementById("auth-chips");

  function renderAuthChips(users) {
    if (!authRecent || !authChips) return;
    authChips.innerHTML = "";
    authRecent.hidden = users.length === 0;
    users.forEach((u) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "auth-chip";
      chip.textContent = u.name;
      chip.addEventListener("click", () => {
        applyActiveUser(u);
        authModal.hidden = true;
        showToast(`Signed in as ${u.name}.`, "success");
        messageInput?.focus();
      });
      authChips.appendChild(chip);
    });
  }

  async function openAuthModal() {
    if (!authModal) return;
    if (authError) authError.hidden = true;
    if (authInput) authInput.value = "";

    renderAuthChips(loadUsers());
    authModal.hidden = false;
    setTimeout(() => authInput?.focus(), 60);

    // Pull latest users from MongoDB so existing accounts appear across all devices
    try {
      const res = await fetch(`${API_BASE}/users`);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.data?.users)) {
          renderAuthChips(mergeUsers(json.data.users));
        }
      }
    } catch {}
  }

  authForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = authInput?.value.trim() || "";
    const key = normalizeUserKey(raw);
    if (!key || raw.length < 2) {
      if (authError) {
        authError.textContent = "Please enter your name (at least 2 letters or numbers).";
        authError.hidden = false;
      }
      return;
    }
    const record = registerLocalUser(raw);
    if (!record) return;
    applyActiveUser(record);
    authModal.hidden = true;
    showToast(`Welcome, ${record.name}!`, "success");
    messageInput?.focus();
  });

  // If no user signed in yet, prompt right after the 3D preloader completes
  if (!currentUser) {
    const waitPreloader = setInterval(() => {
      if (!document.getElementById("jarvis-preloader")) {
        clearInterval(waitPreloader);
        if (!currentUser) openAuthModal();
      }
    }, 180);
  }

  // Click profile card to edit profile (photo, phone, email, interests) or switch user
  const profileEditor = new ProfileEditor({
    getCurrentUser: () => currentUser,
    onUpdated: (updated) => {
      currentUser = updated;
      syncUserUI();
      chat.renderChatView();
      messages.syncFromServer();
    },
    onSwitchUser: () => openAuthModal(),
  });

  document.getElementById("profile-switch-btn")?.addEventListener("click", () => {
    setSidebarOpen(false);
    if (!currentUser) {
      openAuthModal();
      return;
    }
    profileEditor.open();
  });

  // Messages buttons (sidebar + topbar)
  const openMessages = () => {
    setSidebarOpen(false);
    if (!currentUser) {
      openAuthModal();
      return;
    }
    messages.open();
  };
  document.getElementById("messages-btn")?.addEventListener("click", openMessages);
  document.getElementById("topbar-messages-btn")?.addEventListener("click", openMessages);

  // Check backend health & AI configuration
  async function refreshHealth() {
    const health = await checkServerHealth();
    updateServerStatusUI(health);
  }
  refreshHealth();

  // Composer elements
  const chatForm = document.getElementById("chat-form");
  const messageInput = document.getElementById("message-input");
  const sendBtn = document.getElementById("send-btn");
  const charCounter = document.getElementById("char-counter");
  const chatViewport = document.getElementById("chat-viewport");
  const scrollBottomBtn = document.getElementById("scroll-bottom-btn");

  // Image attachment elements (ChatGPT-style Vision Upload)
  const uploadImageBtn = document.getElementById("upload-image-btn");
  const imageInput = document.getElementById("image-upload-input");
  const attachmentBar = document.getElementById("composer-attachment");
  const attachmentThumb = document.getElementById("attachment-thumb");
  const attachmentName = document.getElementById("attachment-name");
  const attachmentSize = document.getElementById("attachment-size");
  const attachmentRemoveBtn = document.getElementById("attachment-remove-btn");
  const dropOverlay = document.getElementById("drop-overlay");
  const lightbox = document.getElementById("image-lightbox");

  let pendingImage = null; // { dataUrl, name, sizeKB }

  function compressChatImage(file, maxSide = 1024, quality = 0.8) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
        return reject(new Error("Please choose a PNG, JPG, WebP, or GIF image."));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid or corrupted image file."));
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          const sizeKB = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));
          resolve({ dataUrl, name: file.name || "image.jpg", sizeKB });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function clearPendingImage() {
    pendingImage = null;
    if (attachmentBar) attachmentBar.hidden = true;
    if (attachmentThumb) attachmentThumb.removeAttribute("src");
    if (imageInput) imageInput.value = "";
    syncInputUI();
  }

  async function attachImageFile(file) {
    try {
      const processed = await compressChatImage(file);
      pendingImage = processed;
      if (attachmentThumb) attachmentThumb.src = processed.dataUrl;
      if (attachmentName) attachmentName.textContent = processed.name;
      if (attachmentSize) attachmentSize.textContent = `${processed.sizeKB} KB`;
      if (attachmentBar) attachmentBar.hidden = false;
      syncInputUI();
      messageInput?.focus();
    } catch (err) {
      showToast(err?.message || "Could not attach image.", "error");
    }
  }

  uploadImageBtn?.addEventListener("click", () => imageInput?.click());
  imageInput?.addEventListener("change", () => {
    const file = imageInput.files?.[0];
    if (file) attachImageFile(file);
  });
  attachmentRemoveBtn?.addEventListener("click", clearPendingImage);

  // Paste screenshot from clipboard (Ctrl+V)
  messageInput?.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type?.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          attachImageFile(file);
          return;
        }
      }
    }
  });

  // Drag-and-drop image anywhere onto the app
  let dragCounter = 0;
  window.addEventListener("dragenter", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      dragCounter++;
      if (dropOverlay) dropOverlay.hidden = false;
    }
  });
  window.addEventListener("dragleave", () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0 && dropOverlay) dropOverlay.hidden = true;
  });
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragCounter = 0;
    if (dropOverlay) dropOverlay.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith("image/")) attachImageFile(file);
  });

  // Lightbox download & close handlers
  document.getElementById("lightbox-download-btn")?.addEventListener("click", () => {
    const imgEl = document.getElementById("lightbox-img");
    const src = imgEl?.src || "";
    if (!src) return;
    const mimeMatch = src.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i);
    const ext = mimeMatch ? mimeMatch[1].toLowerCase().replace("jpeg", "jpg") : "png";
    try {
      const a = document.createElement("a");
      a.download = `jarvis-photo-${Date.now()}.${ext}`;
      if (src.startsWith("data:")) {
        const [meta, b64] = src.split(",");
        const mime = (meta.match(/data:([^;]+);/) || [])[1] || "image/png";
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        a.href = blobUrl;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      } else {
        a.href = src;
        a.click();
      }
      showToast("Image downloaded.", "success");
    } catch {
      showToast("Could not download image.", "error");
    }
  });
  document.getElementById("lightbox-close-btn")?.addEventListener("click", () => {
    if (lightbox) lightbox.hidden = true;
  });
  lightbox?.addEventListener("click", (e) => {
    if (e.target === lightbox) lightbox.hidden = true;
  });

  function syncInputUI() {
    if (!messageInput || !sendBtn) return;
    messageInput.style.height = "auto";
    messageInput.style.height = `${Math.min(messageInput.scrollHeight, 180)}px`;

    const len = messageInput.value.length;
    const hasText = messageInput.value.trim().length > 0;
    sendBtn.disabled = (!hasText && !pendingImage) || chat.isGenerating;

    if (charCounter) {
      if (len >= MAX_INPUT_LEN - 400) {
        charCounter.textContent = `${len}/${MAX_INPUT_LEN}`;
        charCounter.classList.toggle("is-warn", len >= MAX_INPUT_LEN - 100);
      } else {
        charCounter.textContent = "";
      }
    }
  }

  messageInput?.addEventListener("input", syncInputUI);
  messageInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm?.requestSubmit();
    }
  });

  chatForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser) {
      openAuthModal();
      return;
    }
    const text = messageInput?.value || "";
    const imageToSend = pendingImage?.dataUrl || null;
    if ((!text.trim() && !imageToSend) || chat.isGenerating) return;
    messageInput.value = "";
    clearPendingImage();
    syncInputUI();
    await chat.sendMessage(text, imageToSend);
    syncInputUI();
  });

  // Suggested prompt cards
  document.getElementById("prompt-grid")?.addEventListener("click", (e) => {
    const card = e.target.closest(".prompt-card");
    if (!card) return;
    if (!currentUser) {
      openAuthModal();
      return;
    }
    const prompt = card.dataset.prompt;
    if (prompt) chat.sendMessage(prompt);
  });

  // Copy code button delegation inside markdown blocks
  document.getElementById("messages-list")?.addEventListener("click", async (e) => {
    const copyBtn = e.target.closest("[data-copy-code]");
    if (!copyBtn) return;
    const codeEl = copyBtn.closest(".code-block")?.querySelector("pre code");
    if (!codeEl) return;
    const ok = await copyToClipboard(codeEl.textContent || "");
    if (ok) {
      copyBtn.textContent = "Copied!";
      showToast("Code copied to clipboard.", "success");
      setTimeout(() => { copyBtn.textContent = "Copy"; }, 1600);
    }
  });

  // Click sonar ripple on hero core stage
  document.getElementById("core-stage")?.addEventListener("click", () => {
    triggerSonarRipple();
    heroCore?.triggerPulse();
  });

  // Sidebar & navigation controls
  document.getElementById("new-chat-btn")?.addEventListener("click", () => chat.startNewChat());
  document.getElementById("brand-home")?.addEventListener("click", (e) => {
    e.preventDefault();
    chat.startNewChat();
  });
  document.getElementById("search-input")?.addEventListener("input", (e) => {
    chat.setSearchQuery(e.target.value);
  });

  document.getElementById("menu-btn")?.addEventListener("click", () => setSidebarOpen(true));
  document.getElementById("sidebar-close-btn")?.addEventListener("click", () => setSidebarOpen(false));
  document.getElementById("sidebar-backdrop")?.addEventListener("click", () => setSidebarOpen(false));

  document.getElementById("clear-chat-btn")?.addEventListener("click", async () => {
    const conv = chat.getActiveConversation();
    if (!conv) return;
    const ok = await askConfirm("Delete Conversation", `Remove "${conv.title}" from your chat history?`, "Delete");
    if (ok) chat.clearCurrentConversation();
  });

  document.getElementById("clear-all-btn")?.addEventListener("click", async () => {
    if (chat.conversations.length === 0) {
      showToast("There are no saved conversations to clear.");
      return;
    }
    const ok = await askConfirm(
      "Clear All Conversations",
      `This permanently removes all saved conversations for ${currentUser?.name || "this user"}.`,
      "Clear All"
    );
    if (ok) chat.clearAllConversations();
  });

  document.getElementById("banner-recheck-btn")?.addEventListener("click", async () => {
    await refreshHealth();
    showToast("Checked backend connection.");
  });

  // Floating 3D Core HUD toggle
  const hudFloat = document.getElementById("hud-float");
  const toggleHudBtn = document.getElementById("toggle-hud-btn");
  const closeHudBtn = document.getElementById("hud-close-btn");

  async function setHudVisible(visible) {
    if (!hudFloat || !toggleHudBtn) return;
    hudFloat.hidden = !visible;
    toggleHudBtn.setAttribute("aria-pressed", String(visible));
    if (visible) {
      if (!hudCore) {
        hudCore = await mountJarvisCore(hudCanvas);
        if (hudCore) cores.push(hudCore);
      }
      requestAnimationFrame(() => hudCore?.resize());
    }
  }

  toggleHudBtn?.addEventListener("click", () => setHudVisible(Boolean(hudFloat?.hidden)));
  closeHudBtn?.addEventListener("click", () => setHudVisible(false));

  // Scroll-to-bottom button visibility
  chatViewport?.addEventListener("scroll", () => {
    if (!scrollBottomBtn) return;
    const distFromBottom = chatViewport.scrollHeight - chatViewport.scrollTop - chatViewport.clientHeight;
    scrollBottomBtn.hidden = distFromBottom < 200;
  });
  scrollBottomBtn?.addEventListener("click", () => chat.scrollToBottom(true));

  // Settings Modal
  const settingsModal = document.getElementById("settings-modal");
  const tempSlider = document.getElementById("setting-temp");
  const tempValue = document.getElementById("setting-temp-value");
  const typewriterToggle = document.getElementById("setting-typewriter");
  const particlesToggle = document.getElementById("setting-particles");

  function syncSettingsUI() {
    if (tempSlider) tempSlider.value = String(settings.temperature);
    if (tempValue) tempValue.textContent = settings.temperature.toFixed(1);
    if (typewriterToggle) typewriterToggle.checked = settings.typewriter;
    if (particlesToggle) particlesToggle.checked = settings.particles;
  }
  syncSettingsUI();

  document.getElementById("settings-btn")?.addEventListener("click", () => {
    if (settingsModal) settingsModal.hidden = false;
    setSidebarOpen(false);
    refreshHealth();
  });

  const closeSettings = () => { if (settingsModal) settingsModal.hidden = true; };
  document.getElementById("settings-close-btn")?.addEventListener("click", closeSettings);
  settingsModal?.addEventListener("click", (e) => {
    if (e.target === settingsModal) closeSettings();
  });

  tempSlider?.addEventListener("input", () => {
    settings.temperature = Number(tempSlider.value);
    if (tempValue) tempValue.textContent = settings.temperature.toFixed(1);
    saveSettings(settings);
  });

  typewriterToggle?.addEventListener("change", () => {
    settings.typewriter = typewriterToggle.checked;
    saveSettings(settings);
  });

  particlesToggle?.addEventListener("change", () => {
    settings.particles = particlesToggle.checked;
    particles.setEnabled(settings.particles);
    saveSettings(settings);
  });

  document.getElementById("settings-export-btn")?.addEventListener("click", () => {
    chat.exportConversationsJson();
  });

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      chat.startNewChat();
    } else if (e.key === "Escape") {
      closeSettings();
      profileEditor.close();
      messages.close();
      if (lightbox) lightbox.hidden = true;
      setSidebarOpen(false);
    }
  });

  // Resize WebGL canvases on viewport change
  window.addEventListener("resize", () => {
    cores.forEach((core) => core?.resize());
  });

  syncInputUI();
});
