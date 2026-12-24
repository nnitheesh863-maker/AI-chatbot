/**
 * JARVIS AI — Zero-Dependency WebGL glTF 2.0 (.glb) 3D Core Engine
 * ----------------------------------------------------------------
 * Loads and renders `assets/jarvis_core.glb` directly in hardware-accelerated
 * WebGL with custom GLSL holographic shaders (Fresnel rim glow, PBR specular,
 * pulsing plasma energy, and state-reactive color morphing).
 *
 * Includes a graceful Canvas 2D 3D-projection fallback if WebGL is unavailable.
 */

const STATE_PALETTES = {
  idle: { primary: [0.14, 0.85, 0.98], secondary: [0.50, 0.55, 0.98], speed: 1.0, pulse: 1.0 },
  thinking: { primary: [0.65, 0.45, 1.0], secondary: [0.14, 0.85, 0.98], speed: 3.1, pulse: 2.8 },
  responding: { primary: [0.20, 0.92, 0.78], secondary: [0.22, 0.74, 0.98], speed: 1.9, pulse: 2.2 },
  error: { primary: [0.98, 0.42, 0.42], secondary: [0.98, 0.68, 0.25], speed: 1.4, pulse: 2.0 },
};

// Per-node spin profiles (radians/sec around X, Y, Z)
const NODE_SPIN = {
  inner_plasma_core: [0.25, 0.55, 0.12],
  energy_lattice: [-0.35, 0.42, 0.28],
  gyro_ring_primary: [0.52, 0.34, 0.18],
  gyro_ring_secondary: [-0.46, 0.60, -0.32],
  gyro_ring_outer: [0.18, -0.38, 0.22],
  capacitor_blades: [0.18, -0.38, 0.22],
  satellite_nodes: [-0.22, 0.70, 0.30],
};

// Minimal 4x4 matrix math (column-major for WebGL)
function mat4Identity() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4Translate(x, y, z) {
  const m = mat4Identity();
  m[12] = x; m[13] = y; m[14] = z;
  return m;
}

function mat4RotateEuler(rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  const mx = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const my = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  const mz = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return mat4Multiply(mat4Multiply(my, mx), mz);
}

function mat4Scale(s) {
  return new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
}

// Parse binary glTF 2.0 (.glb) into drawable mesh descriptors
function parseGlb(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    throw new Error("Invalid GLB magic header");
  }

  let offset = 12;
  let gltf = null;
  let binSlice = null;

  while (offset < arrayBuffer.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;

    if (chunkType === 0x4e4f534a) {
      const jsonText = new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer, start, chunkLen));
      gltf = JSON.parse(jsonText);
    } else if (chunkType === 0x004e4942) {
      binSlice = arrayBuffer.slice(start, start + chunkLen);
    }
    offset = start + chunkLen;
  }

  if (!gltf || !binSlice) {
    throw new Error("Incomplete GLB chunks");
  }

  const readAccessor = (accIndex) => {
    const acc = gltf.accessors[accIndex];
    const bv = gltf.bufferViews[acc.bufferView];
    const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const comps = acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : 1;
    const count = acc.count * comps;

    if (acc.componentType === 5126) return new Float32Array(binSlice, byteOffset, count);
    if (acc.componentType === 5123) return new Uint16Array(binSlice, byteOffset, count);
    if (acc.componentType === 5125) return new Uint32Array(binSlice, byteOffset, count);
    throw new Error(`Unsupported accessor componentType: ${acc.componentType}`);
  };

  const parts = [];
  for (const node of gltf.nodes || []) {
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives || []) {
      const mat = gltf.materials?.[prim.material] || {};
      const pbr = mat.pbrMetallicRoughness || {};
      const positions = readAccessor(prim.attributes.POSITION);
      const normals = prim.attributes.NORMAL !== undefined ? readAccessor(prim.attributes.NORMAL) : null;
      const indices = prim.indices !== undefined ? readAccessor(prim.indices) : null;
      parts.push({
        name: node.name || mesh.name || "mesh_part",
        positions,
        normals,
        indices,
        baseColor: (pbr.baseColorFactor || [0.2, 0.8, 1.0, 1.0]).slice(0, 3),
        metallic: pbr.metallicFactor ?? 0.7,
        roughness: pbr.roughnessFactor ?? 0.25,
        emissive: mat.emissiveFactor || [0.05, 0.3, 0.5],
      });
    }
  }
  return parts;
}

const VERT_SRC = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;

  uniform mat4 uProjection;
  uniform mat4 uView;
  uniform mat4 uModel;

  varying vec3 vNormal;
  varying vec3 vWorldPos;

  void main() {
    vec4 world = uModel * vec4(aPosition, 1.0);
    vWorldPos = world.xyz;
    vNormal = normalize(mat3(uModel) * aNormal);
    gl_Position = uProjection * uView * world;
  }
`;

const FRAG_SRC = `
  precision mediump float;

  varying vec3 vNormal;
  varying vec3 vWorldPos;

  uniform vec3 uBaseColor;
  uniform vec3 uEmissive;
  uniform vec3 uStateColor;
  uniform vec3 uSecondaryColor;
  uniform float uMetallic;
  uniform float uRoughness;
  uniform float uTime;
  uniform float uPulse;
  uniform float uIsCore;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vec3(0.0, 0.0, 5.2) - vWorldPos);
    vec3 L1 = normalize(vec3(3.6, 4.0, 3.8));
    vec3 L2 = normalize(vec3(-3.8, -2.2, 2.5));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);

    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float shininess = mix(96.0, 18.0, clamp(uRoughness, 0.0, 1.0));
    float spec1 = pow(max(dot(N, H1), 0.0), shininess);
    float spec2 = pow(max(dot(N, H2), 0.0), shininess * 0.7);

    // Holographic Fresnel rim
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
    float breathe = 0.78 + 0.22 * sin(uTime * uPulse * 2.2);

    vec3 baseTint = mix(uBaseColor, uStateColor, 0.32);
    vec3 lighting =
      baseTint * (0.18 + diff1 * 0.65 + diff2 * 0.30) +
      uStateColor * spec1 * (0.55 + uMetallic * 0.65) +
      uSecondaryColor * spec2 * 0.45;

    vec3 glow = uEmissive * breathe * 0.85 + mix(uStateColor, uSecondaryColor, fresnel) * fresnel * 1.15;

    if (uIsCore > 0.5) {
      float scan = 0.88 + 0.12 * sin(vWorldPos.y * 28.0 - uTime * 6.0);
      glow = uStateColor * (1.25 * breathe * scan) + vec3(0.75, 0.96, 1.0) * pow(max(dot(N, V), 0.0), 1.8) * 0.75;
    }

    vec3 finalColor = lighting + glow;
    // Soft filmic clamp
    finalColor = finalColor / (finalColor + vec3(0.72));
    gl_FragColor = vec4(finalColor * 1.32, 1.0);
  }
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "Shader compile error");
  }
  return shader;
}

class JarvisCoreRenderer {
  constructor(canvas, modelParts) {
    this.canvas = canvas;
    this.modelParts = modelParts;
    this.state = "idle";
    this.orbitX = 0.32;
    this.orbitY = 0.45;
    this.velX = 0;
    this.velY = 0;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.pulseBoost = 0;
    this.time = 0;
    this.lastFrame = performance.now();
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.destroyed = false;

    this.colorCurrent = [...STATE_PALETTES.idle.primary];
    this.secCurrent = [...STATE_PALETTES.idle.secondary];
    this.speedCurrent = STATE_PALETTES.idle.speed;

    this.gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
    this.useWebGL = Boolean(this.gl && this.modelParts?.length);

    if (this.useWebGL) {
      this._initWebGL();
    } else {
      this.ctx2d = canvas.getContext("2d");
    }

    this._bindInteractions();
    this.resize();
    this._loop(performance.now());
  }

  _initWebGL() {
    const gl = this.gl;
    // Enable 32-bit element indices in case a user exports a high-poly mesh from Blender
    gl.getExtension("OES_element_index_uint");
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Program link error");
    }

    this.program = program;
    this.attribs = {
      position: gl.getAttribLocation(program, "aPosition"),
      normal: gl.getAttribLocation(program, "aNormal"),
    };
    this.uniforms = {
      projection: gl.getUniformLocation(program, "uProjection"),
      view: gl.getUniformLocation(program, "uView"),
      model: gl.getUniformLocation(program, "uModel"),
      baseColor: gl.getUniformLocation(program, "uBaseColor"),
      emissive: gl.getUniformLocation(program, "uEmissive"),
      stateColor: gl.getUniformLocation(program, "uStateColor"),
      secondaryColor: gl.getUniformLocation(program, "uSecondaryColor"),
      metallic: gl.getUniformLocation(program, "uMetallic"),
      roughness: gl.getUniformLocation(program, "uRoughness"),
      time: gl.getUniformLocation(program, "uTime"),
      pulse: gl.getUniformLocation(program, "uPulse"),
      isCore: gl.getUniformLocation(program, "uIsCore"),
    };

    this.gpuParts = this.modelParts.map((part) => {
      const posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, part.positions, gl.STATIC_DRAW);

      const normBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.bufferData(gl.ARRAY_BUFFER, part.normals || part.positions, gl.STATIC_DRAW);

      const idxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW);

      const indexType = part.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      return {
        ...part,
        posBuf,
        normBuf,
        idxBuf,
        indexCount: part.indices.length,
        indexType,
      };
    });

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
  }

  _bindInteractions() {
    const el = this.canvas;
    const onDown = (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.triggerPulse();
      el.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.velY = dx * 0.008;
      this.velX = dy * 0.008;
      this.orbitY += this.velY;
      this.orbitX = Math.max(-1.2, Math.min(1.2, this.orbitX + this.velX));
    };
    const onUp = () => {
      this.dragging = false;
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    this._cleanup = () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
    };
  }

  setState(nextState) {
    this.state = STATE_PALETTES[nextState] ? nextState : "idle";
  }

  triggerPulse() {
    this.pulseBoost = 1.0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    if (this.useWebGL) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  _loop(now) {
    if (this.destroyed) return;
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;

    const target = STATE_PALETTES[this.state];
    const lerp = Math.min(dt * 4.5, 1);
    for (let i = 0; i < 3; i++) {
      this.colorCurrent[i] += (target.primary[i] - this.colorCurrent[i]) * lerp;
      this.secCurrent[i] += (target.secondary[i] - this.secCurrent[i]) * lerp;
    }
    this.speedCurrent += (target.speed - this.speedCurrent) * lerp;
    this.pulseBoost = Math.max(0, this.pulseBoost - dt * 1.9);

    if (!this.reducedMotion) {
      this.time += dt * this.speedCurrent;
      if (!this.dragging) {
        this.orbitY += this.velY + dt * 0.14 * this.speedCurrent;
        this.orbitX = Math.max(-1.2, Math.min(1.2, this.orbitX + this.velX));
        this.velX *= 0.92;
        this.velY *= 0.92;
      }
    }

    if (this.canvas.width > 0 && this.canvas.height > 0) {
      if (this.useWebGL) {
        this._renderWebGL(target.pulse);
      } else {
        this._renderFallback2D();
      }
    }

    requestAnimationFrame((t) => this._loop(t));
  }

  _renderWebGL(pulseRate) {
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    const aspect = this.canvas.width / this.canvas.height;
    const projection = mat4Perspective(0.68, aspect, 0.1, 30);
    const view = mat4Translate(0, 0, -5.2);
    const userRot = mat4RotateEuler(this.orbitX, this.orbitY, 0);
    const scalePulse = 1.0 + this.pulseBoost * 0.08 + Math.sin(this.time * 1.6) * 0.015;

    gl.uniformMatrix4fv(this.uniforms.projection, false, projection);
    gl.uniformMatrix4fv(this.uniforms.view, false, view);
    gl.uniform3fv(this.uniforms.stateColor, this.colorCurrent);
    gl.uniform3fv(this.uniforms.secondaryColor, this.secCurrent);
    gl.uniform1f(this.uniforms.time, this.time);
    gl.uniform1f(this.uniforms.pulse, pulseRate + this.pulseBoost * 2.5);

    for (const part of this.gpuParts) {
      const spin = NODE_SPIN[part.name] || [0.2, 0.3, 0.1];
      const localRot = mat4RotateEuler(
        this.time * spin[0],
        this.time * spin[1],
        this.time * spin[2]
      );

      let partScale = scalePulse;
      if (part.name === "inner_plasma_core") {
        partScale *= 0.96 + Math.sin(this.time * 2.8) * 0.045 + this.pulseBoost * 0.12;
      }

      const model = mat4Multiply(mat4Multiply(userRot, localRot), mat4Scale(partScale));
      gl.uniformMatrix4fv(this.uniforms.model, false, model);
      gl.uniform3fv(this.uniforms.baseColor, part.baseColor);
      gl.uniform3fv(this.uniforms.emissive, part.emissive);
      gl.uniform1f(this.uniforms.metallic, part.metallic);
      gl.uniform1f(this.uniforms.roughness, part.roughness);
      gl.uniform1f(this.uniforms.isCore, part.name === "inner_plasma_core" ? 1.0 : 0.0);

      gl.bindBuffer(gl.ARRAY_BUFFER, part.posBuf);
      gl.enableVertexAttribArray(this.attribs.position);
      gl.vertexAttribPointer(this.attribs.position, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, part.normBuf);
      gl.enableVertexAttribArray(this.attribs.normal);
      gl.vertexAttribPointer(this.attribs.normal, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.idxBuf);
      gl.drawElements(gl.TRIANGLES, part.indexCount, part.indexType, 0);
    }
  }

  _renderFallback2D() {
    const ctx = this.ctx2d;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.34;

    ctx.clearRect(0, 0, w, h);

    const rgb = (arr, a) =>
      `rgba(${Math.round(arr[0] * 255)}, ${Math.round(arr[1] * 255)}, ${Math.round(arr[2] * 255)}, ${a})`;

    // Core glow
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r * 0.9);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.28, rgb(this.colorCurrent, 0.8));
    grad.addColorStop(0.65, rgb(this.secCurrent, 0.25));
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    ctx.fill();

    // Gyro rings
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.time * (0.4 + i * 0.22) * (i % 2 ? -1 : 1) + this.orbitY);
      ctx.strokeStyle = i === 1 ? rgb(this.secCurrent, 0.85) : rgb(this.colorCurrent, 0.72);
      ctx.lineWidth = Math.max(1.5, w * 0.008);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (0.68 + i * 0.16), r * (0.28 + i * 0.12), i * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  destroy() {
    this.destroyed = true;
    this._cleanup?.();
  }
}

let cachedPartsPromise = null;

function loadModelParts() {
  if (!cachedPartsPromise) {
    cachedPartsPromise = fetch("assets/jarvis_core.glb")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => parseGlb(buf))
      .catch((err) => {
        console.warn("Could not load jarvis_core.glb, using procedural fallback:", err?.message);
        return null;
      });
  }
  return cachedPartsPromise;
}

/**
 * Mount the interactive 3D JARVIS Core on a canvas element.
 */
export async function mountJarvisCore(canvas) {
  if (!canvas) return null;
  const parts = await loadModelParts();
  return new JarvisCoreRenderer(canvas, parts);
}

/**
 * Ambient neural particle field on the background canvas.
 */
export function initAmbientParticles(canvas) {
  if (!canvas) return { setEnabled() {} };
  const ctx = canvas.getContext("2d");
  if (!ctx) return { setEnabled() {} };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let enabled = !reducedMotion;
  let width = 0;
  let height = 0;
  let particles = [];

  const resize = () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
    const count = Math.min(64, Math.max(24, Math.round((width * height) / 28000)));
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.24,
      vy: (Math.random() - 0.5) * 0.24,
      r: Math.random() * 1.6 + 0.5,
      hue: Math.random() > 0.35 ? "56, 189, 248" : "167, 139, 250",
    }));
  };

  window.addEventListener("resize", resize);
  resize();

  const draw = () => {
    ctx.clearRect(0, 0, width, height);
    if (enabled) {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;

        ctx.fillStyle = `rgba(${p.hue}, 0.52)`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();

        // Subtle neural link lines between nearby particles
        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = dx * dx + dy * dy;
          if (dist < 14000) {
            const alpha = (1 - dist / 14000) * 0.14;
            ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.stroke();
          }
        }
      }
    }
    requestAnimationFrame(draw);
  };

  draw();

  return {
    setEnabled(next) {
      enabled = Boolean(next) && !reducedMotion;
    },
  };
}
