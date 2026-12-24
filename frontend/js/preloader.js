/**
 * JARVIS AI — Doomsday 3D Boot Preloader Controller (1% → 100%)
 * --------------------------------------------------------------
 * Animates a smooth eased progress counter from 1 to 100 synced with the
 * circular SVG Arc Reactor ring, linear energy bar, and tactical boot log.
 */

const RING_CIRCUMFERENCE = 2 * Math.PI * 120; // r=120 -> 753.98
const BOOT_DURATION_MS = 2350;

const BOOT_PHASES = [
  { max: 22, label: "INITIALIZING DOOMSDAY ARC CORE…" },
  { max: 44, label: "CALIBRATING 3D GLB SHADERS…" },
  { max: 66, label: "ESTABLISHING NEURAL UPLINK…" },
  { max: 84, label: "SYNCING SECURE PROTOCOLS…" },
  { max: 99, label: "ENGAGING PLASMA CONTAINMENT…" },
  { max: 100, label: "SYSTEM ONLINE // WELCOME" },
];

function easeOutExpo(t) {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function getPhaseLabel(percent) {
  for (const phase of BOOT_PHASES) {
    if (percent <= phase.max) return phase.label;
  }
  return "SYSTEM ONLINE";
}

function runPreloader() {
  const preloader = document.getElementById("jarvis-preloader");
  if (!preloader) return;

  const percentEl = document.getElementById("preloader-percent");
  const statusEl = document.getElementById("preloader-status");
  const barFill = document.getElementById("preloader-bar-fill");
  const arcBar = document.getElementById("preloader-arc-bar");
  const skipBtn = document.getElementById("preloader-skip");

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let finished = false;
  let rafId = null;

  const applyProgress = (pct) => {
    const clamped = Math.max(1, Math.min(100, Math.round(pct)));
    if (percentEl) percentEl.textContent = String(clamped);
    if (barFill) barFill.style.width = `${clamped}%`;
    if (arcBar) {
      const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
      arcBar.style.strokeDashoffset = offset.toFixed(2);
    }
    if (statusEl) statusEl.textContent = getPhaseLabel(clamped);
  };

  const dismiss = () => {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    applyProgress(100);
    setTimeout(() => {
      preloader.classList.add("is-complete");
      setTimeout(() => preloader.remove(), 750);
    }, 240);
  };

  skipBtn?.addEventListener("click", dismiss);

  if (reducedMotion) {
    applyProgress(100);
    dismiss();
    return;
  }

  const startTime = performance.now();
  applyProgress(1);

  const tick = (now) => {
    if (finished) return;
    const elapsed = now - startTime;
    const linear = Math.min(1, elapsed / BOOT_DURATION_MS);
    // Smooth dramatic ramp: quick launch, precision deceleration into 100%
    const eased = 0.35 * linear + 0.65 * easeOutExpo(linear);
    const pct = 1 + eased * 99;
    applyProgress(pct);

    if (linear < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      dismiss();
    }
  };

  rafId = requestAnimationFrame(tick);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", runPreloader);
} else {
  runPreloader();
}
