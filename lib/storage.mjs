// Persistent local JSON storage for GROOT (all 30 features)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { redact } from "./safety.mjs";

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_FILE = path.join(DATA_DIR, "groot-store.json");

export const DEFAULT_ROUTINES = [
  {
    id: "morning",
    name: "Good Morning",
    trigger: "good morning",
    actions: ["morning_brief", "get_news"],
    description: "Date, weather, top news, reminders, habits, and PC status.",
  },
  {
    id: "focus",
    name: "Study / Focus Mode",
    trigger: "study mode",
    actions: ["start_pomodoro:25", "mute_volume", "open_app:notepad"],
    description: "Starts a 25-min Pomodoro, mutes volume, and opens Notepad.",
  },
  {
    id: "movie",
    name: "Movie Time",
    trigger: "movie time",
    actions: ["open_website:https://www.youtube.com"],
    description: "Opens YouTube for relaxing.",
  },
];

const DEFAULT_STORE = {
  memories: [],      // { id, text, category, createdAt }
  reminders: [],     // { id, text, when, dueAt, done, fired, createdAt }
  timers: [],        // { id, label, durationSec, endAt, done, createdAt }
  routines: DEFAULT_ROUTINES,
  habits: [],        // { id, name, streak, lastDoneDate, history: [] }
  expenses: [],      // { id, amount, currency, category, note, date }
  notes: [],         // { id, title, text, tags: [], createdAt }
  clipboard: [],     // { id, text, time }
  pomodoroSessions: [], // { id, minutes, task, completedAt }
  appUsage: {},      // { "YYYY-MM-DD": { "AppName": seconds } }
  journal: [],       // { id, raw, summary, tasks: [], createdAt }
  history: [],       // { id, role, text, time, meta, tools }
  threads: [{ id: "main", title: "General", history: [], createdAt: new Date().toISOString() }],
  activeThreadId: "main",
  customPersonas: [], // #6 Custom System Personas
  usage: {},          // #7 Daily Token / Usage Tracker
  goals: [],          // v4 Goals & Projects
  decisions: [],      // v4 Decision Journal
  subscriptions: [],  // v4 Subscription Tracker
  clients: [],        // v4 Freelance CRM
  workouts: [],       // v4 Workout Logger
  moods: [],          // v4 Mood & Gratitude Journal
  prompts: [],        // v4 Prompt Library
  srsCards: [],       // v4 Spaced-Repetition Flashcards
  readingQueue: [],   // v4 Reading Queue
  taskQueue: [],      // v3.2 Background Task Queue
  schedules: [],      // v3.2 Scheduled Cron Workflows
  snapshots: [],      // v3.2 Time-Machine Snapshots
  archivedReminders: [], // v3.2 Dynamic Memory Decay Archive
  actions: [],       // { id, time, tool, args, result, status }
  pendingAction: null,
  settings: {
    userName: process.env.GROOT_USER_NAME || "Boss",
    city: "Delhi",
    provider: "gemini", // "gemini" | "groq" | "openrouter" | "openai"
    model: "auto",      // "auto" smart-routes fast vs pro!
    ollamaModel: process.env.OLLAMA_MODEL || "llama3.2:3b",
    offlineMode: false,
    theme: "cyan",
    language: "en-IN",
    persona: "groot",
    wakePhrase: "groot", // #20 Custom wake phrase!
    voiceEnabled: true,
    voiceName: "",        // specific browser or Gemini voice name
    voiceProfile: "calm", // "warm" | "calm" | "deep" | "cyber"
    chimePack: "cyber",   // "cyber" | "soft" | "minimal" | "jarvis"
    ttsProvider: "browser", // "browser" | "gemini"
    wakeWordEnabled: false,
    proactiveAlerts: true,
    healthReminders: false, // #34 Hourly water/stretch reminders
    clipboardWatch: false,
    setupCompleted: false,
  },
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadStore() {
  ensureDir();
  if (!fs.existsSync(STORE_FILE)) {
    const initial = structuredClone(DEFAULT_STORE);
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    return {
      ...structuredClone(DEFAULT_STORE),
      ...raw,
      routines: Array.isArray(raw.routines) && raw.routines.length ? raw.routines : structuredClone(DEFAULT_ROUTINES),
      settings: {
        ...DEFAULT_STORE.settings,
        ...(raw.settings || {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

export function saveStore(store) {
  ensureDir();
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
}

export function uid() {
  return crypto.randomBytes(6).toString("hex");
}

export function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function logAction(store, tool, args, result, status = "ok") {
  const entry = {
    id: uid(),
    time: new Date().toISOString(),
    tool,
    args: redact(args || {}),
    result: redact(String(result || "")).slice(0, 400),
    status,
  };
  store.actions.unshift(entry);
  if (store.actions.length > 150) store.actions.length = 150;
  saveStore(store);
  return entry;
}

export function updateEnvFile(updates = {}) {
  const envPath = path.resolve(process.cwd(), ".env");
  const lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8").split(/\r?\n/) : [];
  const map = new Map();
  const order = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      order.push({ type: "raw", text: raw });
      continue;
    }
    const idx = raw.indexOf("=");
    const k = raw.slice(0, idx).trim();
    const v = raw.slice(idx + 1).trim();
    if (!map.has(k)) order.push({ type: "kv", key: k });
    map.set(k, v);
  }
  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined || v === null) continue;
    const clean = String(v).replace(/[\r\n]/g, "").trim();
    if (!map.has(k)) order.push({ type: "kv", key: k });
    map.set(k, clean);
    if (clean) process.env[k] = clean;
    else delete process.env[k];
  }
  const out = order
    .map((item) => (item.type === "raw" ? item.text : `${item.key}=${map.get(item.key) ?? ""}`))
    .join("\n");
  fs.writeFileSync(envPath, out.trimEnd() + "\n", "utf8");
}
