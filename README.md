# GROOT v3.1 — Personal AI Assistant

> **📖 Full step-by-step guide: [USER_MANUAL.md](USER_MANUAL.md)**

> **A zero-dependency, privacy-first, offline-capable personal AI assistant for Windows, macOS, Linux, and Mobile.**
> Reconstructed from [OpenUltron](https://github.com/codeWithNitish01/OpenUltron) (Apache-2.0) and powered by **Google Gemini** + **Local Ollama (100% Offline Fallback)**.

**Bring Your Own Key (BYOK):** Anyone can download or clone this project, run one command, and paste **their own API key** inside the built-in **Setup Wizard** (or `.env`) — no hardcoded secrets, no databases, no `npm install`, and no subscriptions required.

---

## Table of Contents
1. [Requirements](#requirements)
2. [Quick Start (PC & Phone)](#quick-start)
3. [How to Open GROOT Every Time You Start Your PC](#how-to-open-groot-every-time-you-start-your-pc)
4. [First-Run Setup Wizard (BYOK)](#first-run-setup-wizard-byok)
5. [All 30 Features](#all-30-features)
6. [Using GROOT 100% Offline (Ollama)](#using-groot-100-offline-ollama)
7. [Using GROOT on Your Phone (Installable PWA)](#using-groot-on-your-phone-installable-pwa)
8. [Voice, Wake Word & Natural TTS](#voice-wake-word--natural-tts)
9. [Environment Variables (`.env`) Reference](#environment-variables-env-reference)
10. [API Endpoints Reference](#api-endpoints-reference)
11. [Project Structure](#project-structure)
12. [Privacy & Security Model](#privacy--security-model)
13. [Publishing to GitHub Safely](#publishing-to-github-safely)
14. [Troubleshooting](#troubleshooting)
15. [License](#license)

---

## Requirements
- **[Node.js 20+](https://nodejs.org)** (zero external npm packages needed)
- **Chrome or Edge** (recommended for Voice Input / Wake Word / PWA installation)
- **Optional — Cloud AI:** Free Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)
- **Optional — Offline AI:** [Ollama](https://ollama.com/download) with a local model (e.g., `llama3.2:3b`, ~2 GB)

---

## Quick Start

### Windows (1-Click)
1. Double-click **`..\Start GROOT.cmd`** (located in the parent `GROOT/` folder).
2. A window starts the local server and automatically opens **http://127.0.0.1:8765** in your default browser.

### macOS / Linux
```bash
chmod +x ../start-groot.sh
../start-groot.sh
```
Then open **http://127.0.0.1:8765**.

### Manual Start (Any OS)
```bash
cd groot
node server.mjs
```

---

## How to Open GROOT Every Time You Start Your PC

You have **three easy options**:

1. **Double-click `Start GROOT.cmd`** (recommended for manual launch):
   - Located at `GROOT\Start GROOT.cmd`.
   - You can right-click it → **Show more options** → **Send to** → **Desktop (create shortcut)** to keep a GROOT icon on your Desktop.
2. **Auto-Start Automatically with Windows (Hands-free)**:
   - Open GROOT → click **Control Center** → **Settings** tab.
   - Check **`Auto-start GROOT with Windows`** → click **Save Settings**.
   - GROOT automatically places a lightweight `GROOT.cmd` inside:
     `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\GROOT.cmd`
   - From your next PC reboot, GROOT will start silently in the background — just open `http://127.0.0.1:8765` (bookmark it!) whenever you want to talk to it.
3. **Browser App Shortcut (Looks like a Desktop App)**:
   - Open `http://127.0.0.1:8765` in Chrome or Edge.
   - Click the **Install icon** in the address bar (or Menu → *Apps* → *Install GROOT*).
   - GROOT gets its own window, taskbar icon, and Start Menu entry!

---

## First-Run Setup Wizard (BYOK)

When a new user launches GROOT with no API key configured, the **Welcome to GROOT v1.0** Setup Wizard opens automatically. You can also reopen it anytime from **Control Center → Settings → Open API / Setup Wizard**.

In the wizard you can configure:
- **Your Name / Honorific** (how GROOT addresses you)
- **Default City** (used for Weather & Morning Brief)
- **Google Gemini API Key** (saved only to `groot/.env`, never sent back to the browser)
- **Language** (`English (IN)`, `English (US)`, `Hinglish`, `Hindi`, `Spanish`, `French`, `Portuguese (BR)`)
- **Personality** (`GROOT`, `Focus`, `Coder`, `Jarvis`)
- **Optional Telegram Bot Token & Chat ID** (text remote control from your phone)
- **Optional Gmail Address & App Password** (BYOK config stored in `.env`)
- **Or click `Use Offline Only`** to skip all API keys and run strictly on local Ollama!

---

## All 30 Features

| # | Feature | How to Use | Works Offline? |
|---|---|---|---|
| 1 | **Morning Brief** | Click **Morning Brief** or say `"Morning brief"` (date, weather, news, reminders, PC/battery) | Partial (skips live weather/news offline) |
| 2 | **Routines / Custom Macros** | Say `"good morning"`, `"study mode"`, `"movie time"`, or click **Run** in *Control Center → Routines* | Yes (local actions) |
| 3 | **Real Timers & Alarms** | Say `"timer 5 minutes"` or use *Control Center → Routines*. Triggers chime + browser notification + spoken alert | Yes |
| 4 | **Safe File & Folder Search** | Ask `"Find my resume"` (searches `Desktop`, `Documents`, `Downloads`; skips secret-looking files) | Via AI / Tool |
| 5 | **Screen & Webcam Vision** | Click **Read Screen** (Windows screenshot) or **Camera Vision** (live webcam snap) | No (Gemini Vision) |
| 6 | **Smart System Controls** | Battery %, screen brightness (`"brightness 60%"`), Wi-Fi/Bluetooth settings, temp-file cleanup (approval-gated) | Yes |
| 7 | **Streaming Responses + Markdown** | Token-by-token SSE streaming (`/api/chat/stream`) with safe Markdown, code blocks, and clickable links | Yes |
| 8 | **Floating Mini-Orb Mode** | Click **Mini** in the top bar for a compact corner-friendly layout | Yes |
| 9 | **Gmail / Calendar Config** | BYOK configuration in Setup Wizard / `.env` *(config status ready; full IMAP/SMTP client optional)* | Config only |
| 10 | **Telegram Remote Control** | Set `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` in `.env` / Wizard. Text-message polling locked strictly to your Chat ID | Needs internet |
| 11 | **Pilot Mode (Window Inspector)** | *Control Center → Tools → Pilot: Active Window* reads exposed button names of the focused Windows app via UI Automation | Yes |
| 12 | **Local Docs RAG Memory** | Drop `.txt`, `.md`, `.json`, or `.csv` files into `groot/docs/` and search them in *Tools* or ask GROOT | Yes (100% offline) |
| 13 | **Natural Voice TTS** | Choose *Browser / Offline Windows Voice* or *Gemini Natural Neural TTS (`gemini-2.5-flash-preview-tts`)* in Settings | Browser TTS: Yes |
| 14 | **Multi-Language Support** | Switch between `en-IN`, `en-US`, `hinglish`, `hi-IN`, `es-ES`, `fr-FR`, `pt-BR` in Settings | Yes |
| 15 | **Personality Presets** | `GROOT` (warm & sharp), `Focus` (ultra-brief), `Coder` (technical), `Jarvis` (dry British wit) | Yes |
| 16 | **Focus / Pomodoro Mode** | Click **Pomodoro** or say `"start a 25 minute focus session"` | Yes |
| 17 | **Habit & Daily Streak Tracker** | Add and check off habits in *Control Center → Trackers* with automatic daily streaks | Yes |
| 18 | **Quick Expense & Note Logger + CSV** | Log expenses and notes in *Trackers* / *Memory*; click **CSV** to download `groot-expenses.csv` | Yes |
| 19 | **Smart Clipboard History** | Automatically or manually capture the last 20 non-secret clipboard items (redacted) | Yes |
| 20 | **Email & Message Writer** | *Control Center → Tools → Email / Message Writer* drafts/rewrites messages by tone | Cloud Gemini |
| 21 | **Live Web Page Reader & Summarizer** | Ask `"Summarize https://..."` (blocks local/private SSRF URLs) | Needs internet |
| 22 | **App Usage & Screen-Time Insights** | Samples foreground window every 60s on Windows and shows daily minutes in *Tools* | Yes |
| 23 | **Startup Apps & Process Inspector** | Say `"top processes"` / `"startup apps"` or click **Inspect Processes** in *Tools* | Yes |
| 24 | **Safe Math & Calculation Sandbox** | Evaluates math expressions inside restricted `node:vm` (e.g. `sqrt(144) * 5 + 2`) | Yes |
| 25 | **Voice Journal / Brain Dump** | Type/dictate a messy thought in *Memory → Voice Journal*; summarizes and extracts reminders | Local save offline; AI summary online |
| 26 | **Proactive Check-ins** | Background polling every 10s for finished timers, due reminders, and low battery (≤ 20%) | Yes |
| 27 | **Windows Auto-Start + Mobile PWA** | One checkbox in Settings + `manifest.json` & `sw.js` for installable desktop/mobile app | Yes |
| 28 | **YouTube Instant Search & Play** | Ask GROOT to search YouTube for songs/tutorials and it opens results in your browser | Needs internet |
| 29 | **Memory Consolidation** | Click **Consolidate** in *Memory* to auto-categorize (`Work`, `Preferences`, `Places`, `People`, `General`) and deduplicate | Yes |
| 30 | **Offline Fallback Mode (Ollama)** | Toggle **`AUTO / OFFLINE`** in the top bar. Auto mode uses Gemini when online and silently falls back to Ollama if internet/quota fails | Yes |

### Instant Zero-Latency Offline Commands
These bypass all LLMs and execute in ~0.1s even with zero internet:
- `time` / `date` / `what time is it?`
- `status` / `system status` / `pc status`
- `battery` / `battery level`
- `morning brief`
- `top processes` / `startup apps`
- `brightness 60%`
- `volume up` / `volume down` / `mute` / `pause` / `next` / `previous`
- `timer 5 minutes` / `timer 30 seconds`
- `start a 25 minute focus session`
- `open calculator` / `open notepad` / `open chrome` / `open edge` / `open downloads` / `open wifi` / `open bluetooth` / `open vs code` / `open settings`
- `lock pc`
- Any routine trigger (`good morning`, `study mode`, `movie time`)

---

## Using GROOT 100% Offline (Ollama)
1. Install Ollama from [ollama.com/download](https://ollama.com/download).
2. Download a fast local model:
   ```bash
   ollama pull llama3.2:3b
   ```
3. In GROOT's top bar, click **`AUTO`** to switch it to **`OFFLINE`** (or leave it on **`AUTO`** so GROOT uses Gemini when online and falls back to Ollama automatically if your internet drops or hits a rate limit).
4. In *Settings → Ollama Model*, you can pick any model you have pulled locally.

> **Tip:** The very first message sent to Ollama after starting your PC loads the model into RAM/GPU (cold start). After that, `keep_alive: "10m"` keeps it warm and fast!

---

## Using GROOT on Your Phone (Installable PWA)
1. On your PC, open `groot/.env` and set:
   ```env
   GROOT_HOST=0.0.0.0
   GROOT_ACCESS_PIN=1234
   ```
   *(Only use `0.0.0.0` on a trusted home Wi-Fi or private [Tailscale](https://tailscale.com) network! Never expose port 8765 directly to the public internet.)*
2. Restart GROOT.
3. Find your PC's local IP (`ipconfig` on Windows, look for `IPv4 Address`, e.g. `192.168.1.20`).
4. On your phone's browser (connected to the same Wi-Fi or Tailscale), open:
   `http://192.168.1.20:8765`
5. Tap **Menu → Add to Home Screen** to install GROOT like a native mobile app.

---

## Voice, Wake Word & Natural TTS
- **Push-to-Talk:** Click the glowing **Neural Orb** or the **Mic button** and speak.
- **Hands-Free Wake Word:** Click **`Wake: OFF`** in the top bar to switch it to **`Wake: ON`**, then say **`"Groot, what's the weather?"`** *(works in Chrome/Edge)*.
- **Spoken Replies:** Click **`Voice: ON / OFF`** to toggle speech. In *Settings → Voice Engine*, choose between:
  - *Browser / Offline Windows Voice* (fast, works offline)
  - *Gemini Natural Neural TTS* (`gemini-2.5-flash-preview-tts`, higher quality, requires Gemini key + internet)
- **7 Color Themes:** Switch in *Settings* between *Groot Emerald*, *Arc Cyan*, *Ultron Red*, *Stark Gold*, *Nebula Violet*, *Quantum Rose*, and *Glacier Blue*.

---

## Environment Variables (`.env`) Reference
Copy `.env.example` to `.env` (or let the Setup Wizard create/update it automatically):

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | *(empty)* | Your Google Gemini API key from Google AI Studio |
| `GROOT_MODEL` | `gemini-3.5-flash-lite` | Primary Gemini model |
| `GROOT_SPARE_MODEL` | `gemini-flash-lite-latest` | Fallback Gemini model on 404/429/5xx |
| `GROOT_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Gemini natural TTS model |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Local Ollama server URL |
| `OLLAMA_MODEL` | `llama3.2:3b` | Default local offline model |
| `GROOT_HOST` | `127.0.0.1` | Server bind address (`127.0.0.1` = local-only privacy) |
| `GROOT_PORT` | `8765` | Local HTTP port |
| `GROOT_USER_NAME` | `Boss` | Name GROOT uses for you |
| `GROOT_ACCESS_PIN` | *(empty)* | Optional PIN header (`x-groot-pin`) for LAN/phone access |
| `TELEGRAM_BOT_TOKEN` | *(empty)* | Optional Telegram Bot token from `@BotFather` |
| `TELEGRAM_CHAT_ID` | *(empty)* | Your numeric Telegram Chat ID (locks bot strictly to you) |
| `GMAIL_ADDRESS` | *(empty)* | Optional Gmail address (BYOK config) |
| `GMAIL_APP_PASSWORD` | *(empty)* | Optional 16-char Google App Password |

---

## API Endpoints Reference
| Method & Path | Purpose |
|---|---|
| `GET /api/health` | Server health & version (`1.0.0`) |
| `GET /api/state` | Full UI state (memories, reminders, timers, routines, habits, expenses, docs, settings, Ollama/battery/channels status) |
| `POST /api/setup` | Save BYOK API keys, profile, language, persona, and optional channels |
| `POST /api/chat` | Standard JSON chat (confirmation gate → instant command → Gemini/Ollama) |
| `POST /api/chat/stream` | Server-Sent Events (SSE) token streaming chat |
| `POST /api/confirm` | Approve or cancel a pending risky action |
| `POST /api/vision` | Multimodal image analysis (`mode: "screen"` or webcam base64) |
| `POST /api/tts` | Gemini Neural TTS audio synthesis |
| `GET /api/brief` | Morning Brief summary |
| `POST /api/routines` | Run, add, or delete routines |
| `POST / DELETE /api/timers` | Start or cancel countdown timers |
| `POST /api/docs/search` | Search local RAG docs in `groot/docs/` |
| `POST /api/habits` | Add, toggle daily streak, or delete habits |
| `POST /api/expenses` & `GET /api/expenses/csv` | Log/delete expenses and export CSV |
| `POST /api/notes` | Add or delete quick notes |
| `POST /api/clipboard/snapshot` | Capture a redacted clipboard snapshot |
| `POST /api/writer` | Draft/rewrite emails or messages by tone |
| `POST /api/journal` | Voice journal / brain dump summary + auto-task extraction |
| `GET /api/inspector` | Top RAM/CPU processes, startup apps, and battery info |
| `GET /api/pilot` | Active window UI Automation button inspector |
| `GET /api/alerts` | Proactive alerts (finished timers, due reminders, low battery) |
| `POST /api/autostart` | Enable/disable Windows auto-start shortcut |
| `DELETE /api/memories` & `POST /api/memories/consolidate` | Delete or auto-categorize/deduplicate memories |
| `POST /api/reminders` | Toggle reminder completion |
| `POST /api/settings` & `DELETE /api/history` | Update preferences or clear chat history |

---

## Project Structure
```text
GROOT/
├── Start GROOT.cmd              # 1-click Windows launcher
├── start-groot.sh               # macOS / Linux launcher
└── groot/
    ├── .env.example             # Safe template for GitHub (copy to .env)
    ├── .env                     # Your private keys (GITIGNORED!)
    ├── .gitignore               # Excludes .env, data/, logs, PDFs
    ├── LICENSE                  # Apache-2.0
    ├── package.json             # Zero external dependencies
    ├── README.md                # This guide
    ├── server.mjs               # HTTP + SSE server, BYOK setup, LAN/PIN guard
    ├── docs/                    # Drop .txt/.md/.json/.csv files here for offline RAG
    │   └── welcome.txt
    ├── data/                    # Auto-created local JSON store (GITIGNORED!)
    │   └── groot-store.json
    ├── lib/
    │   ├── safety.mjs           # Secret redaction, Luhn card guard, yes/no confirmation
    │   ├── storage.mjs          # Persistent store & .env updater
    │   ├── gemini.mjs           # Gemini REST, tool calling, vision, TTS, drafting
    │   ├── ollama.mjs           # Local Ollama offline client & fallback
    │   ├── tools.mjs            # All AI tools & 0.1s instant commands
    │   ├── features.mjs         # Brief, routines, RAG, math VM, inspector, Pilot, auto-start
    │   └── channels.mjs         # Telegram bot polling bridge & Gmail config status
    └── public/
        ├── index.html           # Responsive PC/Mobile HUD + Setup Wizard + Control Center
        ├── styles.css           # 7 color themes, glassmorphism, Mini-Orb, responsive CSS
        ├── app.js               # Neural Orb canvas, SSE streaming, Markdown, STT/TTS, alerts
        ├── manifest.json        # Installable PWA manifest
        └── sw.js                # Offline shell service worker
```

---

## Privacy & Security Model
- **Localhost-only by default:** Binds to `127.0.0.1:8765`.
- **No hardcoded secrets:** Keys live only in `groot/.env` and are **never** sent to the browser.
- **Secret redaction (`lib/safety.mjs`):** Automatically masks API keys (`sk-`, `AIza`, `AQ.`, `nvapi-`, `ghp_`, JWTs, Telegram tokens), passwords, OTPs, and Luhn-valid card numbers before sending data to cloud models or writing the audit log.
- **Memory guard:** Refuses to store passwords, keys, OTPs, or card numbers in memory or notes.
- **Confirmation gate:** Risky actions (`close_app`, `power_action`, `clean_temp_files`, unknown `open_website`) always pause and require explicit **Yes / Cancel** approval.
- **SSRF protection:** The web page reader blocks `localhost`, `127.x`, `10.x`, `192.168.x`, and `169.254.x` URLs.
- **Local storage:** Memories, reminders, notes, habits, expenses, and chat history stay in `groot/data/groot-store.json` — no Supabase or external database required.

---

## Publishing to GitHub Safely
Before running `git push`, double-check:
1. **`groot/.env` is NOT committed** (verify with `git status`).
2. **`groot/data/` is NOT committed** (contains your personal history/memories).
3. Include **`groot/.env.example`** so anyone who clones your repository can set up their own key in seconds.
4. If you ever accidentally paste or push a real API key, rotate it immediately in Google AI Studio.

---

## Troubleshooting
- **Port 8765 already in use:** Set a different `GROOT_PORT=8770` in `groot/.env` and restart.
- **`GEMINI_API_KEY` error / 404 model error:** Check your key in the Setup Wizard and make sure `GROOT_MODEL=gemini-3.5-flash-lite` (or `gemini-flash-lite-latest`).
- **Voice Input / Wake Word not working:** Use **Chrome** or **Edge** and allow microphone permission for `http://127.0.0.1:8765`.
- **Ollama shows offline:** Launch the Ollama app (or run `ollama serve`) and verify `ollama list` shows `llama3.2:3b`.
- **Phone can't connect:** Confirm `GROOT_HOST=0.0.0.0` in `.env`, Windows Firewall allows Node.js on Private networks, and both devices are on the same Wi-Fi or Tailscale.

---

## License
Apache-2.0 — reconstructed and extended from [OpenUltron](https://github.com/codeWithNitish01/OpenUltron).
