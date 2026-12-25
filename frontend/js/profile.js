/**
 * User Profile Editor & Avatar Compressor
 * ---------------------------------------
 * Allows normal users to upload/remove a profile picture (auto-resized to
 * a crisp 160x160 image data URL) and edit their phone, email, location,
 * interests, and bio — synced to both localStorage and Express backend.
 */

import { API_BASE } from "./api.js";
import { saveCurrentUser, registerLocalUser } from "./storage.js";
import { showToast } from "./ui.js";

/**
 * Resize and crop any uploaded image into a clean square JPEG data URL (~20-45 KB).
 */
function compressAvatarFile(file, size = 160) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      return reject(new Error("Please choose a valid image file (PNG, JPG, WebP, or GIF)."));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        // Center-crop square
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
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
    this.fileInput = document.getElementById("profile-avatar-input");
    this.removePhotoBtn = document.getElementById("profile-remove-avatar-btn");
    this.nameInput = document.getElementById("profile-edit-name");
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

    this.fileInput?.addEventListener("change", async () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      try {
        this.pendingAvatar = await compressAvatarFile(file, 160);
        this._renderPreview(this.pendingAvatar, this.nameInput?.value || "U");
        showToast("Photo ready — click Save Profile.", "success");
      } catch (err) {
        showToast(err?.message || "Failed to process image.", "error");
      }
      this.fileInput.value = "";
    });

    this.removePhotoBtn?.addEventListener("click", () => {
      this.pendingAvatar = "";
      this._renderPreview("", this.nameInput?.value || "U");
    });

    this.form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this.save();
    });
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

  open() {
    const user = this.getCurrentUser();
    if (!user || !this.modal) return;
    this.pendingAvatar = undefined;

    if (this.nameInput) this.nameInput.value = user.name || "";
    if (this.phoneInput) this.phoneInput.value = user.phone || "";
    if (this.emailInput) this.emailInput.value = user.email || "";
    if (this.locationInput) this.locationInput.value = user.location || "";
    if (this.interestsInput) {
      this.interestsInput.value = Array.isArray(user.interests) ? user.interests.join(", ") : "";
    }
    if (this.bioInput) this.bioInput.value = user.bio || "";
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

    const interests = (this.interestsInput?.value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);

    const updated = {
      ...current,
      name,
      phone: this.phoneInput?.value.trim() || "",
      email: this.emailInput?.value.trim() || "",
      location: this.locationInput?.value.trim() || "",
      interests,
      bio: this.bioInput?.value.trim() || "",
      avatar: this.pendingAvatar !== undefined ? this.pendingAvatar : current.avatar || "",
      lastSeen: new Date().toISOString(),
    };

    // Save locally immediately
    saveCurrentUser(updated);
    registerLocalUser(updated);

    // Sync profile to backend (visible in Admin Console & friend Messages)
    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalName: current.name,
          name: updated.name,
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
        showToast("Profile updated!", "success");
      }
    } catch {
      showToast("Profile saved locally (offline).", "success");
    }

    this.onUpdated?.(updated);
    this.close();
  }
}
