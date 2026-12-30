# GROOT v3.1 — Complete User Manual

Welcome to **GROOT** — your personal, privacy-first, offline-capable AI Command Center for **Windows, macOS, Linux, and Mobile**.

---

## 1. Quick Start (5 Minutes)

### Option A — Windows (1-Click)
1. Install **[Node.js 20+](https://nodejs.org)** (no `npm install` needed!).
2. Download or clone the repo:
   ```bash
   git clone https://github.com/Alok1300/GROOT.git
   ```
3. Double-click **`Start GROOT.cmd`**.
4. Your browser opens **http://127.0.0.1:8765**.

### Option B — macOS / Linux
```bash
git clone https://github.com/Alok1300/GROOT.git
cd GROOT
chmod +x start-groot.sh
./start-groot.sh
```

### Option C — True Frameless Desktop App (Optional Electron Wrapper)
```bash
cd GROOT/electron
npm install
npm start
```
- Removes the OS titlebar completely (`frame: false`).
- Adds a **System Tray icon** and global hotkey **`Alt + G`** to show/hide GROOT from any app.

---

## 2. First-Time Setup (Bring Your Own Key)

When you first open GROOT with no API key set, the **Setup Wizard** appears automatically (or reopen it anytime from **`⚙` Settings → `🔑 Open API / Setup Wizard`**):

1. **Your Name** — how GROOT greets you.
2. **Default City** — used for live Weather & Morning Brief.
3. **AI API Key** — add **your own** key from any provider:
   - **Google Gemini** (free tier at https://aistudio.google.com/apikey)
   - **Groq** (ultra-fast Llama models)
   - **OpenRouter** (`:free` models available)
   - **OpenAI** (`gpt-4o-mini` / `gpt-4o`)
   - **OR click `Use Offline Only`** to skip all cloud keys and use local **Ollama**!
4. Your keys are saved strictly inside your local **`.env`** file (never committed to GitHub, never sent to the browser).

---

## 3. Daily Controls & Interface Guide

### Top Bar
- **`GROOT.`** — Brand + live mini-waveform when listening/speaking.
- **`● HOST ONLINE` / `● HOST OFFLINE`** — Live server connection status.
- **`▣`** — Toggle compact **Mini-HUD** corner mode.
- **`🔔`** — **Notification Center** (timers, due reminders, battery alerts).
- **`👁`** — **Privacy Panic Button** (`Ctrl + Shift + H`): instantly blurs chat, terminal, logs, and code + stops speech.
- **`⚙`** — Opens the **Settings & All Features Drawer** (Tabs: `Settings`, `Routines`, `Memory`, `Trackers`, `Tools`, `Logs`, `v3.0`).
- **`⏻`** — **1-Click Power Off**: stops mic, speech, Telegram polling, and cleanly shuts down the background server.

### Workspaces (Top-Left Sub-Bar)
- **`01 / DESKTOP`** — Balanced 3-column Command Center.
- **`02 / CODING`** — Wider AI Chat + larger `Code Snippet` scratchpad.
- **`03 / FOCUS`** — Hides side panels for pure hologram + Pomodoro focus.
- **`↺ Reset layout`** — Restores all 7 panels if you collapsed or hid any.

### Bottom Floating Dock
Toggle any of the 7 panels on/off: `System Overview`, `Terminal`, `AI Chat`, `System Monitor`, `Real-time Logs`, `Code Snippet`, `Shortcuts`.

---

## 4. Voice, Accent & Talking Hologram

- **Push-to-Talk:** Click the **glowing hologram**, click the **Mic button**, or press **`Alt + M`**.
- **Hands-Free Wake Word:** Open **`⚙` Settings** → click **`Wake: OFF`** to switch it ON, then say **`"Groot, what's the weather?"`**.
- **Change Voices Anytime:**
  1. Open **`⚙` Settings → Voice Assistant Settings**.
  2. Choose **Voice Engine**:
     - **Neural Browser Voice:** Lists every voice on your PC/browser (in Microsoft Edge, pick natural voices like **`Microsoft Prabhat Online (Natural) - English (India)`** or **`Microsoft Neerja Online (Natural) - English (India)`** for smooth Indian English!).
     - **Gemini Natural TTS:** 8 studio voices (`Kore`, `Aoede`, `Charon`, `Fenrir`, `Puck`, `Leda`, `Orus`, `Zephyr`).
  3. Pick a **Voice Profile** (`Calm`, `Warm`, `Deep`, `Cyber`) and click **`▶ Test`** to preview immediately!

---

## 5. Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| **`Ctrl + K`** | Open **Command Palette** (fuzzy search everything) |
| **`Alt + M`** | Push-to-Talk Microphone |
| **`Alt + B`** | Run **Morning Brief** |
| **`Alt + S`** | **Read Screen** (Gemini Vision) |
| **`Ctrl + Shift + H`** | **Privacy Panic Blur** (toggle) |
| **`Alt + G`** | Show / Hide GROOT *(Electron Desktop App mode)* |
| **`Esc`** | Close Command Palette / Settings Drawer |
| **`↑ / ↓` & `Tab`** | Command history & autocomplete in **Terminal** |

---

## 6. Instant Offline Commands (0.1s — Zero Internet!)

Type or say any of these even with no internet or API key:
- `time` / `date`
- `status` / `system status` / `battery`
- `morning brief` / `top processes` / `startup apps`
- `brightness 60%`
- `volume up` / `volume down` / `mute` / `pause` / `next` / `previous`
- `timer 5 minutes` / `timer 30 seconds`
- `start a 25 minute focus session`
- `open calculator` / `open notepad` / `open chrome` / `open downloads` / `open wifi` / `open bluetooth` / `open vs code`
- `lock pc`
- Routines: `good morning`, `study mode`, `movie time`
- Plugins: `flip a coin`, `roll a die`

---

## 7. Using GROOT 100% Offline (Ollama)

1. Install **[Ollama](https://ollama.com/download)**.
2. Pull a local model:
   ```bash
   ollama pull llama3.2:3b
   ```
3. In **`⚙` Settings**, toggle **`AUTO`** → **`OFFLINE`** (or leave it on **`AUTO`** so GROOT uses fast Gemini online and silently falls back to Ollama if your internet drops!).

---

## 8. Phone Access (Installable PWA)

1. In `groot/.env`, set:
   ```env
   GROOT_HOST=0.0.0.0
   GROOT_ACCESS_PIN=1234
   ```
   *(Only on a trusted home Wi-Fi or private [Tailscale](https://tailscale.com) network!)*
2. Restart GROOT.
3. Open `http://<YOUR_PC_IP>:8765` on your phone (find IP with `ipconfig` on Windows).
4. Tap **Menu → Add to Home Screen** to install GROOT like an app.

---

## 9. Using the `v3.0` Studio Tab (`⚙` → `v3.0`)

- **Usage & Tokens:** Track daily requests & estimated tokens.
- **Twin AI Debate:** Pit *Architect* vs. *Critic* on any question and get a Judge Verdict.
- **Self-Improving Skill Generator:** Describe a tool → Gemini generates a safe `.mjs` plugin, checks it with `node --check`, and loads it into `skills/`.
- **Study Flashcards:** Click-to-flip Q&A cards on any topic.
- **SVG Flowchart / Diagram:** Generates clean dark-mode SVG diagrams.
- **Trip Planner:** Budget itinerary + packing checklist saved straight to Notes.
- **Tech / AI Feed & GitHub Status:** Live news headlines, repo stars/PRs, and latest commit update check.
- **AES-256 Encrypted Backup:** Download a password-protected backup of your entire GROOT brain.

---

## 10. Optional Advanced Integrations (`.env`)

| Feature | `.env` Variables |
|---|---|
| **Home Assistant Smart Home** | `HOME_ASSISTANT_URL`, `HOME_ASSISTANT_TOKEN` |
| **Telegram Remote Bot** | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| **Gmail / Google OAuth2** | `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD` (or `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) |
| **Supabase Cloud Sync** | `SUPABASE_URL`, `SUPABASE_ANON_KEY` |
| **Real-Time WebSocket** | Built-in at `ws://127.0.0.1:8765/ws` (zero config!) |
| **Windows Desktop Pilot** | Built-in UI Automation (`/api/pilot/click`, `/type`, `/scroll`) |

---

## 11. Local Docs RAG (Offline Search)

Drop any `.txt`, `.md`, `.json`, or `.csv` files into the **`docs/`** folder.
Ask GROOT about them or search directly in **`⚙` → `Tools` → `Local Docs RAG`** — works **100% offline**!

---

## 12. Creating Custom Plugins (`skills/`)

Drop a `.mjs` file into **`skills/`** (see `skills/coin-dice.mjs`):
```js
export const name = "My Skill";
export const description = "What it does";
export const trigger = /^(my command)$/i;

export async function run(input) {
  return "Hello from my custom skill!";
}
```

---

## 13. Safety & Privacy

- Binds to **`127.0.0.1`** only by default.
- Automatic secret redaction hides API keys, passwords, OTPs, and card numbers before anything reaches a cloud model or audit log.
- Risky actions (`close_app`, `power_action`, `clean_temp_files`, unknown URLs) always require explicit **Yes / No** confirmation.
- **Never commit `.env` or `data/` to GitHub** (both are already ignored in `.gitignore`).

---

## 14. Troubleshooting

- **`Error: Failed to fetch`:** The local server isn't running. Run **`Start GROOT.cmd`** (or double-click **`GROOT App`** on Desktop).
- **UI looks old after an update:** Press **`Ctrl + Shift + R`** to hard-refresh the cache.
- **Dropdown text looks invisible:** Fixed in `styles.css` (`color-scheme: dark`); refresh the window.
- **Voice doesn't work:** Use Chrome or Edge and allow microphone access for `http://127.0.0.1:8765`.
- **Port 8765 already in use:** Set `GROOT_PORT=8770` in `.env`.
