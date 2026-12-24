/**
 * JARVIS AI — Cinema 3D Doomsday Arc Reactor Boot Engine (1% → 100%)
 * -------------------------------------------------------------------
 * Full-screen 60fps 3D perspective engine featuring:
 *  - Accelerating warp-speed starfield
 *  - 160 spiraling 3D plasma vortex particles pulled into the core
 *  - Rotating 3D geodesic icosahedron wireframe sphere
 *  - 4 tilted counter-rotating metallic/neon gimbal rings with bright sparks
 *  - 12 radial Arc Reactor coils lighting up sequentially from 1% → 100%
 *  - Crackling plasma lightning bolts at high charge (60%+)
 *  - Glowing Mark-style triangular plasma containment crystal
 *  - Interactive mouse parallax tilt + shockwave burst at 100%
 */

const BOOT_DURATION_MS = 2850;
const BOOT_PHASES = [
  { max: 18, label: "INITIALIZING DOOMSDAY ARC CORE…" },
  { max: 38, label: "ALIGNING 3D GIMBAL RINGS…" },
  { max: 60, label: "IGNITING 12 ARC TURBINE COILS…" },
  { max: 80, label: "SYNCHRONIZING NEURAL UPLINK…" },
  { max: 98, label: "PLASMA CONTAINMENT AT PEAK…" },
  { max: 100, label: "SYSTEM ONLINE // WELCOME" },
];

function easeOutQuart(t) {
  return 1 - Math.pow(1 - t, 4);
}

function getPhaseLabel(pct) {
  for (const p of BOOT_PHASES) {
    if (pct <= p.max) return p.label;
  }
  return "SYSTEM ONLINE";
}

function rotate3D(x, y, z, rx, ry, rz) {
  // Rotate around Y
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  // Rotate around X
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const y2 = y * cx - z1 * sx;
  const z2 = y * sx + z1 * cx;
  // Rotate around Z
  const cz = Math.cos(rz), sz = Math.sin(rz);
  return [x1 * cz - y2 * sz, x1 * sz + y2 * cz, z2];
}

function project(x, y, z, cx, cy, fov = 560) {
  const depth = fov + z;
  const scale = fov / Math.max(80, depth);
  return [cx + x * scale, cy + y * scale, scale];
}

function buildIcosahedronEdges() {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  });
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const seen = new Set();
  const edges = [];
  for (const f of faces) {
    for (let i = 0; i < 3; i++) {
      const a = f[i], b = f[(i + 1) % 3];
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!seen.has(k)) { seen.add(k); edges.push([a, b]); }
    }
  }
  return { verts, edges };
}

function initPreloader() {
  const preloader = document.getElementById("jarvis-preloader");
  const canvas = document.getElementById("preloader-3d-canvas");
  if (!preloader || !canvas) return;

  const ctx = canvas.getContext("2d");
  const percentEl = document.getElementById("preloader-percent");
  const statusEl = document.getElementById("preloader-status");
  const barFill = document.getElementById("preloader-bar-fill");
  const barFlare = document.getElementById("preloader-bar-flare");
  const coilsEl = document.getElementById("preloader-coils");
  const freqEl = document.getElementById("preloader-freq");
  const skipBtn = document.getElementById("preloader-skip");

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) {
    if (percentEl) percentEl.textContent = "100";
    if (barFill) barFill.style.width = "100%";
    preloader.classList.add("is-complete");
    setTimeout(() => preloader.remove(), 400);
    return;
  }

  let width = 0, height = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  window.addEventListener("resize", resize);
  resize();

  // Interactive mouse parallax
  let targetTiltX = 0, targetTiltY = 0;
  let tiltX = 0, tiltY = 0;
  const onPointerMove = (e) => {
    targetTiltY = ((e.clientX / width) - 0.5) * 0.55;
    targetTiltX = ((e.clientY / height) - 0.5) * 0.4;
  };
  window.addEventListener("pointermove", onPointerMove);

  // 3D Warp Stars
  const stars = Array.from({ length: 140 }, () => ({
    x: (Math.random() - 0.5) * 1800,
    y: (Math.random() - 0.5) * 1200,
    z: Math.random() * 1400,
    gold: Math.random() > 0.72,
  }));

  // 3D Spiraling Vortex Particles
  const vortex = Array.from({ length: 120 }, () => ({
    angle: Math.random() * Math.PI * 2,
    radius: 110 + Math.random() * 210,
    yOffset: (Math.random() - 0.5) * 200,
    speed: 0.7 + Math.random() * 1.4,
    size: 1.1 + Math.random() * 2.1,
    gold: Math.random() > 0.65,
  }));

  const ico = buildIcosahedronEdges();
  const rings = [
    { r: 148, tiltX: 1.05, tiltZ: 0.35, speed: 0.9, color: "16, 249, 178", width: 3.2 },
    { r: 126, tiltX: -0.92, tiltZ: -0.58, speed: -1.35, color: "245, 200, 76", width: 2.5 },
    { r: 106, tiltX: 0.42, tiltZ: 1.18, speed: 1.85, color: "45, 212, 191", width: 2.1 },
    { r: 84, tiltX: -0.45, tiltZ: -0.82, speed: -2.4, color: "245, 200, 76", width: 1.7 },
  ];

  let finished = false;
  let burstProgress = 0;
  let rafId = null;
  const startTime = performance.now();
  let lastTime = startTime;
  let animTime = 0;

  const updateHUD = (pct) => {
    const clamped = Math.max(1, Math.min(100, Math.round(pct)));
    if (percentEl) percentEl.textContent = String(clamped);
    if (barFill) barFill.style.width = `${clamped}%`;
    if (barFlare) barFlare.style.left = `${clamped}%`;
    if (statusEl) statusEl.textContent = getPhaseLabel(clamped);
    if (coilsEl) coilsEl.textContent = `COILS: ${String(Math.min(12, Math.floor((clamped / 100) * 12))).padStart(2, "0")}/12`;
    if (freqEl) freqEl.textContent = `OUTPUT: ${(clamped * 0.088).toFixed(2)} GJ/S`;
  };

  const dismiss = () => {
    if (finished) return;
    finished = true;
    updateHUD(100);
    setTimeout(() => {
      preloader.classList.add("is-complete");
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      setTimeout(() => {
        if (rafId) cancelAnimationFrame(rafId);
        preloader.remove();
      }, 780);
    }, 260);
  };

  skipBtn?.addEventListener("click", dismiss);

  function drawLightning(cx, cy, radius, intensity) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const bolts = intensity > 0.85 ? 5 : 3;
    for (let b = 0; b < bolts; b++) {
      const a0 = Math.random() * Math.PI * 2;
      const a1 = a0 + (Math.random() - 0.5) * 1.4;
      ctx.beginPath();
      const segs = 7;
      for (let s = 0; s <= segs; s++) {
        const f = s / segs;
        const a = a0 + (a1 - a0) * f;
        const jitter = (s === 0 || s === segs) ? 0 : (Math.random() - 0.5) * 26;
        const r = radius * (0.42 + f * 0.58) + jitter;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = b % 2 === 0
        ? `rgba(16, 249, 178, ${0.45 * intensity})`
        : `rgba(245, 200, 76, ${0.38 * intensity})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    const elapsed = now - startTime;
    const linear = Math.min(1, elapsed / BOOT_DURATION_MS);
    const eased = 0.28 * linear + 0.72 * easeOutQuart(linear);
    const pct = finished ? 100 : 1 + eased * 99;
    const charge = pct / 100;

    if (!finished) {
      updateHUD(pct);
      if (linear >= 1) dismiss();
    } else {
      burstProgress = Math.min(1, burstProgress + dt * 2.2);
    }

    const speedBoost = 1 + charge * 2.2;
    animTime += dt * speedBoost;
    tiltX += (targetTiltX - tiltX) * 0.08;
    tiltY += (targetTiltY - tiltY) * 0.08;

    ctx.clearRect(0, 0, width, height);

    const cx = width * 0.5;
    const cy = Math.min(height * 0.41, height * 0.5 - 86);
    const baseScale = Math.min(1.08, Math.max(0.68, Math.min(width, height) / 680));

    // 1. Warp-Speed 3D Starfield
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const warpSpeed = (220 + charge * 780 + burstProgress * 1600) * dt;
    for (const s of stars) {
      const prevZ = s.z;
      s.z -= warpSpeed;
      if (s.z < 20) {
        s.z = 1400;
        s.x = (Math.random() - 0.5) * 1800;
        s.y = (Math.random() - 0.5) * 1200;
        continue;
      }
      const [x1, y1] = project(s.x, s.y, prevZ, cx, cy, 380);
      const [x2, y2, sc] = project(s.x, s.y, s.z, cx, cy, 380);
      const alpha = Math.min(0.85, (1 - s.z / 1400) * 0.9);
      ctx.strokeStyle = s.gold ? `rgba(245, 200, 76, ${alpha})` : `rgba(16, 249, 178, ${alpha})`;
      ctx.lineWidth = Math.max(0.8, sc * 2.2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Volumetric Core Halo
    const auraRadius = (130 + charge * 110 + burstProgress * 260) * baseScale;
    const aura = ctx.createRadialGradient(cx, cy, 6, cx, cy, auraRadius);
    aura.addColorStop(0, `rgba(215, 255, 242, ${0.42 + charge * 0.35})`);
    aura.addColorStop(0.28, `rgba(16, 249, 178, ${0.24 + charge * 0.24})`);
    aura.addColorStop(0.62, `rgba(245, 200, 76, ${0.06 + charge * 0.08})`);
    aura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
    ctx.fill();

    // 3. Outer 12 Arc Reactor Coils (light up sequentially 1% → 100%)
    const activeCoils = Math.round(charge * 12);
    const coilR = 166 * baseScale;
    ctx.save();
    ctx.translate(cx, cy);
    // Subtle outer circular progress track
    ctx.strokeStyle = "rgba(16, 249, 178, 0.14)";
    ctx.lineWidth = 2 * baseScale;
    ctx.beginPath();
    ctx.arc(0, 0, coilR + 18 * baseScale, 0, Math.PI * 2);
    ctx.stroke();

    // Bright circular progress arc
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const arcGrad = ctx.createLinearGradient(-coilR, -coilR, coilR, coilR);
    arcGrad.addColorStop(0, "#10f9b2");
    arcGrad.addColorStop(0.55, "#2dd4bf");
    arcGrad.addColorStop(1, "#f5c84c");
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = 4 * baseScale;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, coilR + 18 * baseScale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 12; i++) {
      const a0 = -Math.PI / 2 + (i / 12) * Math.PI * 2 + 0.06;
      const a1 = a0 + (Math.PI * 2) / 12 - 0.12;
      const lit = i < activeCoils;
      ctx.beginPath();
      ctx.arc(0, 0, coilR, a0, a1);
      ctx.lineWidth = (lit ? 9 : 6) * baseScale;
      if (lit) {
        ctx.strokeStyle = i % 3 === 1 ? "rgba(245, 200, 76, 0.92)" : "rgba(16, 249, 178, 0.95)";
        ctx.shadowColor = i % 3 === 1 ? "#f5c84c" : "#10f9b2";
        ctx.shadowBlur = 18;
      } else {
        ctx.strokeStyle = "rgba(20, 62, 52, 0.55)";
        ctx.shadowBlur = 0;
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.restore();

    // 4. Spiraling 3D Energy Vortex Particles
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of vortex) {
      p.angle += dt * p.speed * (0.7 + charge * 2.1);
      const pull = 1 - charge * 0.48 + burstProgress * 0.85;
      const r = p.radius * pull * baseScale;
      const px = Math.cos(p.angle) * r;
      const py = p.yOffset * pull * baseScale;
      const pz = Math.sin(p.angle) * r;
      const [rx, ry, rz] = rotate3D(px, py, pz, tiltX + 0.35, tiltY, animTime * 0.15);
      const [sx, sy, sc] = project(rx, ry, rz, cx, cy, 520);
      const alpha = Math.max(0.15, Math.min(0.9, sc * 0.75 * (0.4 + charge * 0.7)));
      ctx.fillStyle = p.gold ? `rgba(245, 200, 76, ${alpha})` : `rgba(16, 249, 178, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, p.size * sc * baseScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 5. 4 Counter-Rotating 3D Gimbal Rings with Glowing Sparks
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const ring of rings) {
      const segs = 64;
      const rScaled = ring.r * baseScale * (1 + burstProgress * 0.45);
      ctx.beginPath();
      let sparkPt = null;
      const sparkIdx = Math.floor(((animTime * 0.8 * Math.abs(ring.speed)) % 1) * segs);

      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        const x0 = Math.cos(theta) * rScaled;
        const y0 = 0;
        const z0 = Math.sin(theta) * rScaled;
        const [rx, ry, rz] = rotate3D(
          x0, y0, z0,
          ring.tiltX + tiltX + Math.sin(animTime * 0.35) * 0.18,
          animTime * ring.speed * 0.55 + tiltY,
          ring.tiltZ
        );
        const [sx, sy] = project(rx, ry, rz, cx, cy, 560);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
        if (i === sparkIdx) sparkPt = [sx, sy];
      }
      ctx.strokeStyle = `rgba(${ring.color}, ${0.52 + charge * 0.38})`;
      ctx.lineWidth = ring.width * baseScale;
      ctx.stroke();

      if (sparkPt) {
        const sg = ctx.createRadialGradient(sparkPt[0], sparkPt[1], 0, sparkPt[0], sparkPt[1], 14 * baseScale);
        sg.addColorStop(0, "#ffffff");
        sg.addColorStop(0.35, `rgba(${ring.color}, 0.95)`);
        sg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sparkPt[0], sparkPt[1], 14 * baseScale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 6. Rotating 3D Geodesic Icosahedron Wireframe Sphere
    const icoR = 64 * baseScale * (0.94 + charge * 0.12 + Math.sin(animTime * 3) * 0.03);
    const projectedVerts = ico.verts.map(([vx, vy, vz]) => {
      const [rx, ry, rz] = rotate3D(vx * icoR, vy * icoR, vz * icoR, animTime * 0.45 + tiltX, -animTime * 0.68 + tiltY, animTime * 0.2);
      return project(rx, ry, rz, cx, cy, 520);
    });
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = `rgba(110, 231, 183, ${0.42 + charge * 0.4})`;
    ctx.lineWidth = 1.25 * baseScale;
    ctx.beginPath();
    for (const [a, b] of ico.edges) {
      ctx.moveTo(projectedVerts[a][0], projectedVerts[a][1]);
      ctx.lineTo(projectedVerts[b][0], projectedVerts[b][1]);
    }
    ctx.stroke();
    ctx.restore();

    // 7. Central Mark-Style Triangular Containment Crystal + Hot Plasma Nucleus
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(animTime * 0.22);
    const triR = 38 * baseScale * (0.96 + Math.sin(animTime * 4) * 0.04);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      const tx = Math.cos(a) * triR;
      const ty = Math.sin(a) * triR;
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(16, 249, 178, ${0.18 + charge * 0.22})`;
    ctx.strokeStyle = "#10f9b2";
    ctx.lineWidth = 3 * baseScale;
    ctx.shadowColor = "#10f9b2";
    ctx.shadowBlur = 22;
    ctx.fill();
    ctx.stroke();

    // Inner gold triangle
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const tx = Math.cos(a) * triR * 0.56;
      const ty = Math.sin(a) * triR * 0.56;
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.closePath();
    ctx.strokeStyle = "#f5c84c";
    ctx.lineWidth = 1.8 * baseScale;
    ctx.shadowColor = "#f5c84c";
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.restore();

    // White-hot plasma nucleus
    const coreR = (16 + charge * 11 + Math.sin(animTime * 6) * 2.5) * baseScale;
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 1.9);
    coreGrad.addColorStop(0, "#ffffff");
    coreGrad.addColorStop(0.32, "rgba(175, 255, 232, 0.98)");
    coreGrad.addColorStop(0.68, "rgba(16, 249, 178, 0.65)");
    coreGrad.addColorStop(1, "rgba(16, 249, 178, 0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // 8. Crackling Plasma Lightning (kicks in past 55% charge)
    if (charge > 0.55) {
      drawLightning(cx, cy, 118 * baseScale, (charge - 0.55) / 0.45);
    }

    // 9. Shockwave Blast Ring at 100%
    if (burstProgress > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.beginPath();
      ctx.arc(cx, cy, (60 + burstProgress * Math.max(width, height) * 0.65), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(16, 249, 178, ${(1 - burstProgress) * 0.9})`;
      ctx.lineWidth = 8 * (1 - burstProgress) + 1;
      ctx.stroke();
      ctx.restore();
    }

    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPreloader);
} else {
  initPreloader();
}
