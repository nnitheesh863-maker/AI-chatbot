<div align="center">

<!-- Animated 3D Holographic Hero Banner -->
<img src="assets/readme/jarvis-hero-banner.svg" alt="JARVIS AI — Interactive 3D Neural Arc Core Hero Banner" width="100%" />

<br />
<br />

<!-- Vibrant Tech Badges -->
<p>
  <img src="https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white" alt="HTML5" />
  <img src="https://img.shields.io/badge/CSS3-00B4D8?style=for-the-badge&logo=css3&logoColor=white" alt="CSS3" />
  <img src="https://img.shields.io/badge/Vanilla_ES6+-F7DF1E?style=for-the-badge&logo=javascript&logoColor=000000" alt="Vanilla ES6+" />
  <img src="https://img.shields.io/badge/WebGL_GLB_2.0-00F5FF?style=for-the-badge&logo=webgl&logoColor=040714" alt="WebGL GLB 2.0" />
  <img src="https://img.shields.io/badge/Blender_bpy-F5792A?style=for-the-badge&logo=blender&logoColor=white" alt="Blender" />
  <br />
  <img src="https://img.shields.io/badge/Node.js_22+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express.js-A855F7?style=for-the-badge&logo=express&logoColor=white" alt="Express.js" />
  <img src="https://img.shields.io/badge/OpenRouter_Free-10F9B2?style=for-the-badge&logo=openai&logoColor=040714" alt="OpenRouter Free" />
  <a href="https://ai-chatbot-backend-theta.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-EC4899?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo on Vercel" /></a>
</p>

<!-- Live Demo Callout -->
<p>
  <a href="https://ai-chatbot-backend-theta.vercel.app/"><strong>🌐 Launch Live App → https://ai-chatbot-backend-theta.vercel.app/</strong></a>
</p>

<!-- Quick Navigation -->
<p>
  <a href="https://ai-chatbot-backend-theta.vercel.app/"><strong>🌐 Live Demo</strong></a> ·
  <a href="#-features"><strong>✨ Features</strong></a> ·
  <a href="#-interactive-3d-neural-arc-core"><strong>🌀 3D Model</strong></a> ·
  <a href="#-architecture"><strong>🏗 Architecture</strong></a> ·
  <a href="#-quick-start"><strong>🚀 Quick Start</strong></a> ·
  <a href="#-deploy-on-vercel"><strong>▲ Deploy</strong></a> ·
  <a href="#-api-reference"><strong>📡 API</strong></a> ·
  <a href="#-security"><strong>🛡 Security</strong></a>
</p>

</div>

---

## ✨ Overview

**JARVIS AI** is a futuristic, production-ready full-stack AI chatbot combining a **real binary glTF 2.0 (`.glb`) 3D Neural Arc Core**, **custom GLSL holographic shaders**, a **zero-framework Vanilla ES6+ UI**, and a **hardened Express + Vercel Serverless backend** powered by **OpenRouter Free (`openrouter/free`)**.

No React. No mock responses. No exposed API keys.

---

## 🌀 Interactive 3D Neural Arc Core

<div align="center">
  <img src="assets/readme/jarvis-3d-states.svg" alt="JARVIS AI 3D Neural Core Live States: Idle, Thinking, Responding, Alert" width="100%" />
</div>

The centerpiece of JARVIS AI is [`frontend/assets/jarvis_core.glb`](frontend/assets/jarvis_core.glb) — rendered at 60 FPS by our **zero-dependency WebGL engine** ([`frontend/js/core3d.js`](frontend/js/core3d.js)) with custom GLSL Fresnel rim lighting, PBR specular shading, drag-to-orbit inertia, click sonar waves, and a floating HUD monitor inside active chats.

### 3D Model Specifications

| Metric | Value |
|---|---|
| Format | **glTF 2.0 Binary (`.glb`)** · `175.4 KB` |
| Geometry | **7 independently animated parts** · **5,309 vertices** · **7,760 triangles** |
| Materials | **5 PBR metallic-roughness + emissive materials** |
| Core Components | `inner_plasma_core`, `energy_lattice`, `gyro_ring_primary`, `gyro_ring_secondary`, `gyro_ring_outer`, `capacitor_blades`, `satellite_nodes` |
| Fallback Renderer | Automatic **HTML5 Canvas 2D** 3D-projection fallback if WebGL is unavailable |
| Accessibility | Full `prefers-reduced-motion` support |

### Regenerate or Customize the 3D Model

<table>
<tr>
<td width="50%" valign="top">

**Option A — Procedural Node.js Builder** *(No Blender needed)*
```bash
node blender/build_jarvis_glb.mjs
```
Rebuilds `frontend/assets/jarvis_core.glb` instantly with exact PBR materials and node names.

</td>
<td width="50%" valign="top">

**Option B — Full Blender 3.6+/4.x Pipeline**
```bash
blender --background --python blender/generate_jarvis_core.py
```
Generates `blender/jarvis_core.blend` (lighting, camera, 240-frame spin keyframes) and exports `frontend/assets/jarvis_core.glb`.

</td>
</tr>
</table>

---

## 🎯 Features

| Category | Highlights |
|---|---|
| **🧠 Live AI Engine** | Real contextual responses via **OpenRouter Free (`openrouter/free`)** — configurable with any OpenRouter model via `AI_MODEL` |
| **🎨 Futuristic UI** | Deep obsidian-navy glassmorphism, vibrant cyan/violet/magenta accents, ambient neural starfield, smooth typewriter reveal, micro-interactions |
| **🌀 3D Graphics** | Interactive WebGL `.glb` arc core, drag-to-orbit inertia, click sonar ripples, live state color morphing, toggleable floating 3D HUD |
| **💬 Smart Chat** | Multi-turn context awareness, search & date-grouped history (`Today` / `Yesterday` / `Earlier`), regenerate/retry, copy response, JSON export |
| **📝 Rich Markdown** | **100% XSS-safe** parser (escapes raw HTML first) with headings, tables, blockquotes, collapsible `<think>` reasoning, syntax-highlighted code blocks + Copy Code button |
| **📱 Responsive** | Fluid desktop, tablet, and mobile drawer layout with keyboard shortcuts (`Ctrl+K` new chat · `Enter` send · `Shift+Enter` newline) |
| **💾 Local Storage** | Conversations and settings persist in browser `localStorage` *(local browser persistence, not permanent server-side memory)* |

---

## 🏗 Architecture

<div align="center">
  <img src="assets/readme/jarvis-architecture.svg" alt="JARVIS AI End-to-End Secure Request Pipeline" width="100%" />
</div>

### Project Structure (Cleanly Aligned `frontend/` & `backend/`)

```text
Ai-jarviss/
├── frontend/                     # Complete UI & browser client (zero secrets)
│   ├── index.html                # Main chat shell, welcome stage, profile & DM modals
│   ├── admin.html                # Admin Console & full user dossier dashboard
│   ├── assets/
│   │   ├── arc-reactor.svg       # Chrome tab favicon & brand emblem
│   │   └── jarvis_core.glb       # 3D Neural Arc Core (glTF 2.0 binary)
│   ├── css/
│   │   ├── style.css             # Doomsday theme, glassmorphism & intel verification UI
│   │   ├── preloader.css         # 3D boot loader (1% -> 100%)
│   │   ├── admin.css             # Admin Console styles
│   │   ├── animations.css        # Keyframes, sonar waves & reduced-motion rules
│   │   └── responsive.css        # Mobile drawer & tablet breakpoints
│   └── js/
│       ├── app.js                # Bootstrap, events, HUD toggle & shortcuts
│       ├── chat.js               # Conversation state, context window & server sync
│       ├── api.js                # Express REST client
│       ├── ui.js                 # DOM rendering, intel/source panels & toasts
│       ├── markdown.js           # XSS-safe markdown renderer & code highlighter
│       ├── core3d.js             # WebGL GLB renderer & ambient particles
│       ├── preloader.js          # 60fps 3D vortex boot animation
│       ├── messages.js           # Instagram-style friend DMs & notifications
│       ├── profile.js            # Instagram-style profile & avatar compressor
│       ├── admin.js              # Admin Console & user dossier controller
│       └── storage.js            # Safe per-user localStorage helpers
│
├── backend/                      # Secure Express REST API, scrapers & AI orchestration
│   ├── server.js                 # Express entrypoint, CORS, Helmet & rate limiting
│   ├── .env                      # Local secrets (git-ignored — never committed)
│   ├── .env.example              # Safe environment variable template
│   ├── package.json              # Backend dependencies
│   ├── config/
│   │   ├── huggingface.js        # AI model & key configuration helpers
│   │   ├── mongodb.js            # MongoDB Atlas connection singleton & indexes
│   │   └── adminAuth.js          # Admin authentication & signed session tokens
│   ├── controllers/
│   │   └── chatController.js     # /api/chat, /api/health, /api/live/* handlers
│   ├── routes/
│   │   ├── chatRoutes.js         # AI chat & real-time intelligence routes
│   │   ├── messageRoutes.js      # Users, profiles, history & direct message routes
│   │   └── adminRoutes.js        # Protected Admin Console routes
│   ├── services/
│   │   ├── aiService.js          # OpenRouter inference, vision routing & grounding
│   │   ├── queryClassifier.js    # 9-category intelligent query router
│   │   ├── twelveDataService.js  # Real-time Twelve Data stocks/crypto/FX/commodities
│   │   ├── webScraperService.js  # Cheerio HTML scraper, RSS, Wikipedia & official docs
│   │   ├── sourceValidator.js    # Source normalization, authority ranking & dedup
│   │   ├── comparisonService.js  # Historical (<= 2021) vs Current comparison engine
│   │   ├── webService.js         # Backwards-compatible shim
│   │   └── storeService.js       # MongoDB Atlas persistence (+ local fallback)
│   ├── middleware/
│   │   ├── rateLimiter.js        # Chat & scraping rate limiters
│   │   └── errorHandler.js       # Safe JSON 404 & global error handler
│   └── utils/
│       ├── dateUtils.js          # Authoritative live clock & timezone utilities
│       ├── textExtractor.js      # Cheerio extraction, SSRF & prompt-injection guards
│       └── validators.js         # Request, role, length & base64 image validation
│
├── api/index.js                  # Vercel serverless bridge exporting backend/server.js
├── blender/                      # 3D .glb generation scripts
├── assets/readme/                # Animated SVG banners for this README
├── package.json                  # Root build & start scripts
├── vercel.json                   # Vercel routing, build & .glb headers
└── README.md
│   ├── server.js                # Express app (local server + Vercel export)
│   ├── package.json
│   └── .env.example
├── package.json                 # Root Vercel/Node config (ESM, Node >= 22)
├── vercel.json                  # Vercel CDN outputDirectory, /api rewrite & GLB headers
├── .gitignore                   # Protects .env, node_modules, .vercel & Blender backups
└── README.md
```

---

## 🚀 Quick Start

### Prerequisites
- **Node.js 22+** (18+ works locally) — verify with `node -v && npm -v`
- A free **OpenRouter API key** from https://openrouter.ai/keys

### 1. Configure Environment Variables

**Windows (PowerShell):**
```powershell
Copy-Item backend\.env.example backend\.env
```

**macOS / Linux:**
```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env` and add your OpenRouter key:
```env
OPENROUTER_API_KEY=sk-or-v1-your_real_key_here
AI_MODEL=openrouter/free
APP_URL=http://localhost:5000
APP_NAME=JARVIS AI
PORT=5000
ALLOWED_ORIGINS=http://localhost:5000,http://127.0.0.1:5000,http://localhost:5500,http://127.0.0.1:5500
AI_TIMEOUT_MS=45000
```

> Switch models anytime by changing `AI_MODEL` (e.g., `openrouter/free`, `qwen/qwen3-coder:free`, `meta-llama/llama-3.3-70b-instruct:free`) and restarting.

### 2. Install & Run

```bash
cd backend
npm install
npm start
```

Or run with auto-reload from the project root:
```bash
npm run dev
```

Open **http://localhost:5000** in your browser.

---

## ▲ Deploy on Vercel

> **🌐 Live Production Deployment:** [https://ai-chatbot-backend-theta.vercel.app/](https://ai-chatbot-backend-theta.vercel.app/)  
> **🩺 Live Health Endpoint:** [https://ai-chatbot-backend-theta.vercel.app/api/health](https://ai-chatbot-backend-theta.vercel.app/api/health)

This repository is pre-configured for Vercel deployment using [`vercel.json`](vercel.json), [`api/index.js`](api/index.js), and root [`package.json`](package.json).

1. Push this project to GitHub (make sure `backend/.env` is **not** committed — it's ignored by `.gitignore`).
2. Import the repository in **Vercel Dashboard**.
3. Keep the defaults:
   - **Framework Preset:** `Other`
   - **Root Directory:** *(leave empty / `./`, NOT `backend`)*
   - **Build Command:** *(leave override OFF — `vercel.json` copies `frontend/` into `public/`)*
   - **Output Directory:** *(leave override OFF — `vercel.json` uses `public`)*
4. Add **Environment Variables** in **Project Settings → Environment Variables**:

   | Name | Value | Required |
   |---|---|---|
   | `OPENROUTER_API_KEY` | Your `sk-or-v1-...` key | **Yes** |
   | `AI_MODEL` | `openrouter/free` | **Yes** |
   | `APP_NAME` | `JARVIS AI` | Optional |
   | `APP_URL` | `https://ai-chatbot-backend-theta.vercel.app` | Optional *(recommended)* |

5. Click **Deploy** — Vercel runs `rm -rf public && cp -r frontend public`, serves `public/` (including `jarvis_core.glb` with `model/gltf-binary` MIME header) globally from the CDN, and routes `/api/*` to the Express Serverless Function (`maxDuration: 60s`).

---

## 📡 API Reference

### `GET /api/health`
Safe health check revealing server status and model configuration (never leaks secrets).

```json
{
  "success": true,
  "data": {
    "status": "online",
    "model": "openrouter/free",
    "provider": "openrouter",
    "configured": true,
    "timestamp": "2026-12-25T00:00:00.000Z"
  }
}
```

### `POST /api/chat`

**Request Body:**
```json
{
  "messages": [
    { "role": "user", "content": "Explain HTML in one crisp sentence." }
  ],
  "temperature": 0.7
}
```

**Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "role": "assistant",
    "content": "HTML is the foundational markup language used to structure content on the web.",
    "model": "nvidia/nemotron-3.5-lightning:free"
  }
}
```

**Error Response (`4xx` / `5xx`):**
```json
{
  "success": false,
  "error": {
    "message": "Human-readable error description."
  }
}
```

### Quick Test Commands

```powershell
# Health check (production)
Invoke-RestMethod https://ai-chatbot-backend-theta.vercel.app/api/health

# Health check (local)
Invoke-RestMethod http://localhost:5000/api/health

# Validation check (expects HTTP 400)
curl.exe -i -X POST http://localhost:5000/api/chat -H "Content-Type: application/json" -d "{\"messages\":[]}"

# Live AI test
curl.exe -i -X POST http://localhost:5000/api/chat -H "Content-Type: application/json" -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Hello JARVIS, what is CSS?\"}]}"
```

---

## 🛡 Security

- **Zero Exposed Secrets** — `OPENROUTER_API_KEY` stays strictly on the server and is redacted from error logs.
- **Helmet CSP & Security Headers** — `script-src 'self'`, strict `connect-src`, `frame-ancestors 'none'`.
- **Controlled CORS** — allows local dev origins, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `*.vercel.app`; rejects untrusted origins with `403`.
- **Rate Limiting & Payload Caps** — `30 req/min` on `/api/chat`, `256kb` JSON body limit, message count/length validation.
- **Prompt Injection Defense** — client-supplied `system` roles are rejected; the server owns the system prompt.
- **XSS-Safe Rendering** — all AI-generated markdown is HTML-escaped prior to formatting; raw HTML is never trusted.

---

## 🛠 Troubleshooting

| Error | Fix |
|---|---|
| `OPENROUTER_API_KEY is missing` | Add your real key to `backend/.env` locally or Vercel Environment Variables in production. |
| `401 Unauthorized` | Invalid or revoked OpenRouter key — generate a fresh one at https://openrouter.ai/keys. |
| `402 Credits required` | Check OpenRouter balance or set `AI_MODEL=openrouter/free`. |
| `403 CORS rejected` | Add your custom domain to `APP_URL` or `ALLOWED_ORIGINS` and redeploy. |
| `404 Model unavailable` | Confirm `AI_MODEL` exists on OpenRouter (default: `openrouter/free`). |
| `429 Rate limit reached` | Wait briefly before retrying — free models share rate limits. |
| `3D Core appears flat` | Enable hardware acceleration in your browser; JARVIS falls back cleanly to Canvas 2D. |

---

<div align="center">

Built with precision, clean code, and glowing shaders.

**⚡ JARVIS AI — Ready for Local Dev & Vercel Production ⚡**

</div>
