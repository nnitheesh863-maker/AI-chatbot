/**
 * Instagram-Style User Profile Editor & Ultra-Light Avatar Compressor
 * -------------------------------------------------------------------
 * - Click circular story-ring avatar to upload any image (even 10 MB photos)
 * - Adaptively compresses to a crisp <= 35 KB WebP/JPEG data URL
 * - Shows exact final compressed size & live Bio character counter (0 / 160)
 * - Live preview of @username, name, and stats (AI Chats · Friends · Messages)
 * - Persists permanently to MongoDB Atlas + localStorage
 */

import { API_BASE } from "./api.js";
import {
  saveCurrentUser,
  registerLocalUser,
  loadConversations,
  loadUsers,
  loadAllDirectThreads,
} from "./storage.js";
import { showToast } from "./ui.js";

const TARGET_MAX_BYTES = 35 * 1024; // Crisp ultra-light <= 35 KB avatar

function dataUrlByteSize(dataUrl) {
  const base64 = dataUrl.split(",")[1] || "";
  return Math.round((base64.length * 3) / 4);
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Center-crop to square and adaptively compress so the output stays under 35 KB.
 */
function compressAvatarUltraLight(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      return reject(new Error("Please select a PNG, JPG, WebP, or GIF image."));
    }
    const originalBytes = file.size || 0;
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid or corrupted image file."));
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        // Try WebP first (smallest crisp output), fall back to JPEG
        const sizes = [160, 128, 96];
        const qualities = [0.78, 0.62, 0.48, 0.36];
        let best = null;

        for (const dim of sizes) {
          const canvas = document.createElement("canvas");
          canvas.width = dim;
          canvas.height = dim;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, dim, dim);

          for (const q of qualities) {
            const webp = canvas.toDataURL("image/webp", q);
            const candidate = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
            const bytes = dataUrlByteSize(candidate);
            best = { dataUrl: candidate, bytes, originalBytes, dim };
            if (bytes <= TARGET_MAX_BYTES) {
              return resolve(best);
            }
          }
        }
        resolve(best);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function cleanHandle(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 24);
}

export class ProfileEditor {
  constructor({ getCurrentUser, onUpdated, onSwitchUser }) {
    this.getCurrentUser = getCurrentUser;
    this.onUpdated = onUpdated;
    this.onSwitchUser = onSwitchUser;
    this.pendingAvatar = undefined;

    this.modal = document.getElementById("profile-modal");
    this.form = document.getElementById("profile-form");
    this.previewEl = document.getElementById("profile-preview");
    this.previewNameEl = document.getElementById("ig-preview-name");
    this.previewHandleEl = document.getElementById("ig-preview-handle");
    this.statChatsEl = document.getElementById("ig-stat-chats");
    this.statFriendsEl = document.getElementById("ig-stat-friends");
    this.statDmsEl = document.getElementById("ig-stat-dms");
    this.sizeBadgeEl = document.getElementById("profile-size-badge");
    this.bioCounterEl = document.getElementById("profile-bio-counter");

    this.fileInput = document.getElementById("profile-avatar-input");
    this.removePhotoBtn = document.getElementById("profile-remove-avatar-btn");
    this.nameInput = document.getElementById("profile-edit-name");
    this.handleInput = document.getElementById("profile-edit-handle");
    this.phoneInput = document.getElementById("profile-edit-phone");
    this.emailInput = document.getElementById("profile-edit-email");
    this.locationInput = document.getElementById("profile-edit-location");
    this.interestsInput = document.getElementById("profile-edit-interests");
    this.bioInput = document.getElementById("profile-edit-bio");

    this._bindEvents();
  }

  _bindEvents() {
    document.getElementById("profile-close-btn")?.addEventListener("click", () => this.close());
    this.modal?.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    document.getElementById("profile-switch-account-btn")?.addEventListener("click", () => {
      this.close();
      this.onSwitchUser?.();
    });

    this.nameInput?.addEventListener("input", () => {
      if (this.previewNameEl) this.previewNameEl.textContent = this.nameInput.value.trim() || "Operator";
    });

    this.handleInput?.addEventListener("input", () => {
      const h = cleanHandle(this.handleInput.value);
      if (this.previewHandleEl) this.previewHandleEl.textContent = h ? `@${h}` : "@operator";
    });

    this.bioInput?.addEventListener("input", () => this._updateBioCounter());

    this.fileInput?.addEventListener("change", async () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      try {
        const result = await compressAvatarUltraLight(file);
        this.pendingAvatar = result.dataUrl;
        this._renderPreview(result.dataUrl, this.nameInput?.value || "U");
        if (this.sizeBadgeEl) {
          this.sizeBadgeEl.textContent =
            result.originalBytes > result.bytes
              ? `Optimized: ${formatBytes(result.bytes)} (from ${formatBytes(result.originalBytes)})`
              : `Photo size: ${formatBytes(result.bytes)}`;
        }
        showToast(`Photo compressed to ${formatBytes(result.bytes)} — click Save Profile.`, "success");
      } catch (err) {
        showToast(err?.message || "Failed to process image.", "error");
      }
      this.fileInput.value = "";
    });

    this.removePhotoBtn?.addEventListener("click", () => {
      this.pendingAvatar = "";
      this._renderPreview("", this.nameInput?.value || "U");
      if (this.sizeBadgeEl) this.sizeBadgeEl.textContent = "Photo removed — click Save Profile";
    });

    this.form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this.save();
    });
  }

  _updateBioCounter() {
    if (!this.bioCounterEl || !this.bioInput) return;
    this.bioCounterEl.textContent = `${this.bioInput.value.length} / 160`;
  }

  _renderPreview(avatarUrl, name) {
    if (!this.previewEl) return;
    this.previewEl.innerHTML = "";
    if (avatarUrl && avatarUrl.startsWith("data:image/")) {
      const img = document.createElement("img");
      img.src = avatarUrl;
      img.alt = name || "Profile picture";
      this.previewEl.appendChild(img);
    } else {
      this.previewEl.textContent = (name || "U").charAt(0).toUpperCase();
    }
  }

  _renderStats(user) {
    const chats = loadConversations(user.key).length;
    const friends = loadUsers().filter((u) => u.key !== user.key).length;
    const threads = loadAllDirectThreads();
    let dmCount = 0;
    for (const [k, list] of Object.entries(threads)) {
      if (k.split("__").includes(user.key) && Array.isArray(list)) {
        dmCount += list.length;
      }
    }
    if (this.statChatsEl) this.statChatsEl.textContent = String(chats);
    if (this.statFriendsEl) this.statFriendsEl.textContent = String(friends);
    if (this.statDmsEl) this.statDmsEl.textContent = String(dmCount);
  }

  open() {
    const user = this.getCurrentUser();
    if (!user || !this.modal) return;
    this.pendingAvatar = undefined;

    const handle = user.handle || user.key || "operator";
    if (this.nameInput) this.nameInput.value = user.name || "";
    if (this.handleInput) this.handleInput.value = handle;
    if (this.phoneInput) this.phoneInput.value = user.phone || "";
    if (this.emailInput) this.emailInput.value = user.email || "";
    if (this.locationInput) this.locationInput.value = user.location || "";
    if (this.interestsInput) {
      this.interestsInput.value = Array.isArray(user.interests) ? user.interests.join(", ") : "";
    }
    if (this.bioInput) this.bioInput.value = user.bio || "";
    if (this.previewNameEl) this.previewNameEl.textContent = user.name || "Operator";
    if (this.previewHandleEl) this.previewHandleEl.textContent = `@${handle}`;
    if (this.sizeBadgeEl) {
      this.sizeBadgeEl.textContent = user.avatar
        ? `Current photo: ${formatBytes(dataUrlByteSize(user.avatar))}`
        : "Auto-compressed under 35 KB";
    }

    this._updateBioCounter();
    this._renderStats(user);
    this._renderPreview(user.avatar || "", user.name || "U");
    this.modal.hidden = false;
  }

  close() {
    if (this.modal) this.modal.hidden = true;
  }

  async save() {
    const current = this.getCurrentUser();
    if (!current) return;

    const name = this.nameInput?.value.trim() || current.name;
    if (name.length < 2) {
      showToast("Name must be at least 2 characters.", "error");
      return;
    }

    const handle = cleanHandle(this.handleInput?.value) || current.key;
    const interests = (this.interestsInput?.value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);

    const updated = {
      ...current,
      name,
      handle,
      phone: this.phoneInput?.value.trim() || "",
      email: this.emailInput?.value.trim() || "",
      location: this.locationInput?.value.trim() || "",
      interests,
      bio: (this.bioInput?.value || "").trim().slice(0, 160),
      avatar: this.pendingAvatar !== undefined ? this.pendingAvatar : current.avatar || "",
      lastSeen: new Date().toISOString(),
    };

    saveCurrentUser(updated);
    registerLocalUser(updated);

    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalName: current.name,
          name: updated.name,
          handle: updated.handle,
          phone: updated.phone,
          email: updated.email,
          location: updated.location,
          interests: updated.interests,
          bio: updated.bio,
          ...(this.pendingAvatar !== undefined ? { avatar: updated.avatar } : {}),
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        showToast(json?.error?.message || "Saved locally (server sync failed).", "error");
      } else {
        showToast("Profile updated & saved to MongoDB!", "success");
      }
    } catch {
      showToast("Profile saved locally (offline).", "success");
    }

    this.onUpdated?.(updated);
    this.close();
  }
}
