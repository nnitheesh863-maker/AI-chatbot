# JARVIS AI — Full Stack Neural Assistant

A production-quality, full-stack AI chatbot built with **Vanilla HTML5, CSS3, ES6+ JavaScript**, a **custom zero-dependency WebGL 3D `.glb` Neural Arc Core** (with a Blender Python generator script), and a secure **Node.js + Express** backend powered by **OpenRouter (`openrouter/free`)**.

No frontend frameworks. No fake responses. No exposed API tokens.

---

## Features

- **Real AI Responses** via OpenRouter's OpenAI-compatible Chat Completions API (`POST https://openrouter.ai/api/v1/chat/completions`) using the configurable `AI_MODEL` (`openrouter/free`).
- **Interactive 3D Neural Arc Core** rendered in hardware-accelerated WebGL with custom GLSL holographic Fresnel shaders, loading the real multi-material binary glTF 2.0 model (`frontend/assets/jarvis_core.glb` — 7 parts, 5,309 vertices, 7,760 triangles).
  - Drag to orbit with smooth inertia damping.
  - Click to trigger a sonar energy pulse.
  - Reacts live to AI states: `idle` (electric cyan), `thinking` (rapid violet vortex), `responding` (emerald wave), and `error` (amber/crimson alert).
  - Expandable floating **3D Core HUD** toggle inside active chats.
  - Graceful Canvas 2D fallback if WebGL is unavailable.
- **Blender Source Script** (`blender/generate_jarvis_core.py`) to open, customize, animate, and re-export `jarvis_core.blend` and `jarvis_core.glb` directly in Blender 3.6+/4.x.
- **Contextual Conversations** — preserves `user` and `assistant` turns so follow-up questions understand prior context.
- **Local Chat History Persistence** — saves conversations and settings in browser `localStorage` across refreshes (grouped by Today / Yesterday / Earlier, searchable, deletable, and JSON exportable).
  > *Note:* This is local browser persistence, not permanent server-side AI memory.
- **XSS-Safe Markdown & Code Blocks** — escapes all raw HTML before parsing headings, lists, tables, blockquotes, links, inline code, and fenced code blocks with syntax highlighting + Copy Code buttons.
- **Security Hardened** — server-side `OPENROUTER_API_KEY`, Helmet CSP headers, restricted CORS, rate limiting, strict request validation, message size limits, safe error mapping (401/402/403/404/429/500/502/503/504), and AbortController timeouts.
- **Responsive Dark-Mode UI** — obsidian-navy glassmorphism, electric cyan & neural violet accents, smooth sidebar drawer for mobile/tablet, keyboard shortcuts (`Ctrl+K` for new chat, `Enter` to send, `Shift+Enter` for newline), and `prefers-reduced-motion` support.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript (ES6+ Modules) |
| 3D Graphics | WebGL + Custom GLSL Shaders + Binary glTF 2.0 (`.glb`) |
| 3D Authoring | Blender Python (`bpy`) script + Node.js procedural `.glb` builder |
| Backend | Node.js, Express.js, dotenv, cors, helmet, express-rate-limit |
| AI Provider | OpenRouter (`https://openrouter.ai/api/v1/chat/completions`) |
| AI Model | `openrouter/free` (configurable via `AI_MODEL` in `backend/.env`) |
| Storage | Browser `localStorage` |

---

## Folder Structure

```text
Ai-jarviss/
├── frontend/
│   ├── index.html               # App shell, welcome screen, chat viewport, modals
│   ├── css/
│   │   ├── style.css            # Design system tokens, glassmorphism, layout, markdown
│   │   ├── animations.css       # Keyframes, sonar waves, micro-interactions, reduced motion
│   │   └── responsive.css       # Tablet & mobile breakpoints and drawer styles
│   ├── js/
│   │   ├── app.js               # Bootstrap, events, keyboard shortcuts, HUD toggle
│   │   ├── chat.js              # Conversation lifecycle, context window, typewriter reveal
│   │   ├── api.js               # Express REST API client (never calls Hugging Face directly)
│   │   ├── storage.js           # Safe localStorage persistence layer
│   │   ├── ui.js                # DOM builders, history grouping, modals, toasts
│   │   ├── markdown.js          # XSS-safe markdown renderer & syntax highlighter
│   │   └── core3d.js            # Zero-dependency WebGL .glb renderer & ambient particles
│   └── assets/
│       └── jarvis_core.glb      # 3D JARVIS Neural Arc Core (glTF 2.0 binary)
│
├── blender/
│   ├── generate_jarvis_core.py  # Blender 3.6+/4.x script to build & export .blend + .glb
│   └── build_jarvis_glb.mjs     # Procedural Node.js glTF 2.0 generator (no Blender required)
│
├── backend/
│   ├── config/
│   │   └── huggingface.js       # Secure InferenceClient initialization & env loading
│   ├── controllers/
│   │   └── chatController.js    # POST /api/chat & GET /api/health handlers
│   ├── routes/
│   │   └── chatRoutes.js        # Express router definitions
│   ├── services/
│   │   └── aiService.js         # Hosted DeepSeek inference call & error mapping
│   ├── middleware/
│   │   └── errorHandler.js      # Safe JSON 404 / global error handler
│   ├── utils/
│   │   └── validators.js        # Request body, role, length & temperature validation
│   ├── server.js                # Express app, Helmet CSP, CORS, rate limiter, static hosting
│   ├── package.json
│   └── .env.example
│
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Node.js 18+** (includes `npm`) — check with:
  ```bash
  node -v
  npm -v
  ```
- A free or paid **Hugging Face account** with a Fine-grained Access Token.
- *(Optional)* **Blender 3.6+** if you want to edit the 3D core model visually in Blender.

---

## Quick Start (Beginner-Friendly)

### 1. Create Your OpenRouter API Key

1. Sign in at https://openrouter.ai/keys
2. Click **Create Key**.
3. Copy the generated key (starts with `sk-or-v1-...`). Keep it secret — never put it in frontend code or commit it to Git!

### 2. Configure Environment Variables

Copy `backend/.env.example` to `backend/.env`:

**Windows (PowerShell):**
```powershell
Copy-Item backend\.env.example backend\.env
```

**macOS / Linux:**
```bash
cp backend/.env.example backend/.env
```

Open `backend/.env` and paste your key:
```env
OPENROUTER_API_KEY=sk-or-v1-your_real_key_here
AI_MODEL=openrouter/free
APP_URL=http://localhost:5000
APP_NAME=JARVIS AI
PORT=5000
ALLOWED_ORIGINS=http://localhost:5000,http://127.0.0.1:5000,http://localhost:5500,http://127.0.0.1:5500
AI_TIMEOUT_MS=45000
```

> You can switch models anytime by changing `AI_MODEL` in `backend/.env` and restarting the server. Your laptop does **not** download any AI model locally.

### 3. Install Backend Dependencies

```bash
cd backend
npm install
```

### 4. Start JARVIS AI

```bash
npm start
```

Or auto-restart while editing:
```bash
npm run dev
```

Open your browser at:
```text
http://localhost:5000
```

The Express server automatically serves both the REST API (`/api/*`) and the frontend UI from `frontend/`.

*(Optional)* If you prefer serving `frontend/index.html` separately using VS Code Live Server on port `5500`, `api.js` automatically detects that and sends requests to `http://localhost:5000/api`.

---

## Regenerating the 3D Model

### Option A — Procedural Node.js Builder (Already Generated)
```bash
node blender/build_jarvis_glb.mjs
```
Outputs `frontend/assets/jarvis_core.glb` matching the exact node names and PBR materials expected by `frontend/js/core3d.js`.

### Option B — Full Blender Pipeline (When Blender Is Installed)
```bash
blender --background --python blender/generate_jarvis_core.py
```
Creates `blender/jarvis_core.blend` (with lighting, camera, materials, and seamless 240-frame spin keyframes) and overwrites `frontend/assets/jarvis_core.glb`. Refresh the browser to view your custom Blender model!

---

## API Documentation

### `GET /api/health`
Returns server status and whether `OPENROUTER_API_KEY` is configured (never exposes the key).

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
    { "role": "user", "content": "What is JavaScript?" }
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
    "content": "JavaScript is a programming language...",
    "model": "deepseek-ai/DeepSeek-V4.1-Flash"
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

---

## Testing Checklist

Check server health (PowerShell):
```powershell
Invoke-RestMethod http://localhost:5000/api/health
```

Check validation (empty messages should return `400`):
```powershell
curl.exe -i -X POST http://localhost:5000/api/chat -H "Content-Type: application/json" -d "{\"messages\":[]}"
```

Send a real AI question (requires valid `HF_TOKEN` in `backend/.env`):
```powershell
curl.exe -i -X POST http://localhost:5000/api/chat -H "Content-Type: application/json" -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Explain HTML in two sentences.\"}]}"
```

---

## Common Errors & Solutions

| Issue | Solution |
|---|---|
| `OPENROUTER_API_KEY is missing` | Copy `backend/.env.example` to `backend/.env`, add your real `sk-or-v1-...` key, and restart `npm start`. |
| `401 Unauthorized` | Your OpenRouter API key is invalid or revoked. Generate a fresh key at https://openrouter.ai/keys. |
| `402 Credits required` | Check your OpenRouter balance or ensure `AI_MODEL=openrouter/free`. |
| `404 Model unavailable` | Verify `AI_MODEL` exists on OpenRouter (e.g., `openrouter/free`). |
| `429 Rate limit reached` | Wait a minute before sending more prompts, as free models share rate limits. |
| `500 / 502 / 503 Unavailable` | OpenRouter upstream provider is temporarily busy; retry your message. |
| `Cannot reach backend server` | Confirm `node server.js` is running on port `5000` and no firewall blocks localhost. |
| `3D Core looks flat` | WebGL may be disabled in your browser hardware acceleration settings; JARVIS automatically falls back to Canvas 2D mode. |

---

## Security Notes

- Never commit `backend/.env` (already excluded in `.gitignore`).
- `OPENROUTER_API_KEY` is read exclusively inside the Node.js backend (`backend/services/aiService.js` and `backend/config/huggingface.js`).
- All AI-generated markdown is HTML-escaped prior to rendering to prevent XSS/script injection.
- Client-supplied `system` roles are rejected; only the server controls the system prompt.
#   A I - c h a t b o t  
 