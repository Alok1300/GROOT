// GROOT v4.0 AI & Life Features — zero-dependency ES module
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { saveStore, uid, todayKey } from "./storage.mjs";
import { redact } from "./safety.mjs";
import { quickGenerate } from "./gemini.mjs";

const OLLAMA_BASE = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");

function ensureArray(store, key) {
  if (!Array.isArray(store[key])) store[key] = [];
  return store[key];
}

function normalizeList(input) {
  if (Array.isArray(input)) {
    return input.map((x) => String(x || "").trim()).filter(Boolean);
  }
  return String(input || "")
    .split(/[\r\n,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function computeGoalProgress(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return 0;
  const doneCount = tasks.filter((t) => Boolean(t.done)).length;
  return Math.round((doneCount / tasks.length) * 100);
}

// ---------------------------------------------------------------------------
// 1. Goals & Projects
// ---------------------------------------------------------------------------
export function addGoal(store, title, deadline = "") {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("Goal title is required.");
  const goals = ensureArray(store, "goals");
  const goal = {
    id: uid(),
    title: cleanTitle,
    deadline: String(deadline || "").trim(),
    tasks: [],
    progress: 0,
    createdAt: new Date().toISOString(),
  };
  goals.unshift(goal);
  saveStore(store);
  return goal;
}

export function toggleGoalTask(store, goalId, taskId) {
  const goals = ensureArray(store, "goals");
  const goal = goals.find((g) => g.id === goalId);
  if (!goal) return null;
  if (!Array.isArray(goal.tasks)) goal.tasks = [];
  const task = goal.tasks.find((t) => t.id === taskId);
  if (!task) return null;
  task.done = !task.done;
  goal.progress = computeGoalProgress(goal.tasks);
  saveStore(store);
  return goal;
}

function parseTaskLines(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return [];
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (typeof item === "string" ? item : item?.title || item?.task || ""))
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 8);
      }
    } catch {}
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length >= 3 && line.length <= 160)
    .slice(0, 8);
}

export async function breakdownGoalWithAI(store, goalId) {
  const goals = ensureArray(store, "goals");
  const goal = goals.find((g) => g.id === goalId);
  if (!goal) throw new Error(`Goal not found: ${goalId}`);

  const prompt = [
    `Break down this goal into 5 to 7 concrete, actionable, bite-sized subtasks.`,
    `Goal: ${goal.title}`,
    goal.deadline ? `Deadline: ${goal.deadline}` : "",
    `Return ONLY a JSON array of short task strings (no markdown, no explanation).`,
  ]
    .filter(Boolean)
    .join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  const items = parseTaskLines(text);
  if (!Array.isArray(goal.tasks)) goal.tasks = [];

  const added = items.map((taskText) => ({
    id: uid(),
    text: taskText,
    done: false,
  }));
  goal.tasks.push(...added);
  goal.progress = computeGoalProgress(goal.tasks);
  saveStore(store);

  return { goal, model, addedCount: added.length };
}

// ---------------------------------------------------------------------------
// 2. Decision Journal
// ---------------------------------------------------------------------------
export function addDecision(store, title, pros = [], cons = [], reviewDate = "") {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("Decision title is required.");
  const decisions = ensureArray(store, "decisions");
  const entry = {
    id: uid(),
    title: cleanTitle,
    pros: normalizeList(pros),
    cons: normalizeList(cons),
    reviewDate: String(reviewDate || "").trim(),
    status: "open",
    outcome: "",
    createdAt: new Date().toISOString(),
  };
  decisions.unshift(entry);
  saveStore(store);
  return entry;
}

// ---------------------------------------------------------------------------
// 3. Subscriptions Tracker
// ---------------------------------------------------------------------------
const CYCLE_TO_MONTHLY = {
  weekly: 52 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
  annual: 1 / 12,
};

export function addSubscription(store, name, amount, billingCycle = "monthly", nextDate = "") {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("Subscription name is required.");
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < 0) {
    throw new Error("Subscription amount must be a non-negative number.");
  }
  const cycle = String(billingCycle || "monthly").trim().toLowerCase();
  const normalizedCycle = CYCLE_TO_MONTHLY[cycle] ? cycle : "monthly";
  const subscriptions = ensureArray(store, "subscriptions");
  const sub = {
    id: uid(),
    name: cleanName,
    amount: Math.round(numAmount * 100) / 100,
    billingCycle: normalizedCycle,
    nextDate: String(nextDate || "").trim(),
    active: true,
    createdAt: new Date().toISOString(),
  };
  subscriptions.unshift(sub);
  saveStore(store);
  return sub;
}

export function getUpcomingSubscriptions(store, withinDays = 30) {
  const subscriptions = ensureArray(store, "subscriptions");
  const active = subscriptions.filter((s) => s.active !== false);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  let monthlyTotal = 0;
  const upcoming = [];

  for (const sub of active) {
    const factor = CYCLE_TO_MONTHLY[String(sub.billingCycle || "monthly").toLowerCase()] ?? 1;
    monthlyTotal += (Number(sub.amount) || 0) * factor;

    if (!sub.nextDate) continue;
    const parsed = new Date(sub.nextDate);
    if (Number.isNaN(parsed.getTime())) continue;
    const dueUtc = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
    const daysUntil = Math.round((dueUtc - todayUtc) / 86400000);
    if (daysUntil >= -3 && daysUntil <= withinDays) {
      upcoming.push({ ...sub, daysUntil });
    }
  }

  upcoming.sort((a, b) => a.daysUntil - b.daysUntil);
  monthlyTotal = Math.round(monthlyTotal * 100) / 100;

  return {
    count: active.length,
    upcoming,
    monthlyTotal,
    yearlyTotal: Math.round(monthlyTotal * 12 * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// 4. Budget & Savings Coach
// ---------------------------------------------------------------------------
export function getBudgetSummary(store, monthlyLimit) {
  const expenses = ensureArray(store, "expenses");
  const now = new Date();
  const month = todayKey().slice(0, 7);
  const dayOfMonth = Math.max(1, now.getDate());
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

  const monthExpenses = expenses.filter((e) => String(e.date || "").startsWith(month));
  const categoryTotals = new Map();
  let spent = 0;

  for (const e of monthExpenses) {
    const amt = Number(e.amount) || 0;
    if (amt <= 0) continue;
    spent += amt;
    const cat = String(e.category || "General").trim() || "General";
    categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + amt);
  }

  spent = Math.round(spent * 100) / 100;
  const dailyAverage = Math.round((spent / dayOfMonth) * 100) / 100;
  const projectedMonthEnd = Math.round((spent / dayOfMonth) * daysInMonth * 100) / 100;
  const limitNum = Number(monthlyLimit ?? store.settings?.monthlyBudget ?? 0);
  const hasLimit = Number.isFinite(limitNum) && limitNum > 0;
  const remaining = hasLimit ? Math.round((limitNum - spent) * 100) / 100 : null;
  const percentUsed = hasLimit ? Math.round((spent / limitNum) * 1000) / 10 : null;
  const onTrack = hasLimit ? projectedMonthEnd <= limitNum : null;

  const topCategories = [...categoryTotals.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount * 100) / 100,
      share: spent > 0 ? Math.round((amount / spent) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  return {
    month,
    monthlyLimit: hasLimit ? limitNum : null,
    spent,
    dayOfMonth,
    daysInMonth,
    dailyAverage,
    projectedMonthEnd,
    remaining,
    percentUsed,
    onTrack,
    topCategories,
    expenseCount: monthExpenses.length,
  };
}

// ---------------------------------------------------------------------------
// 5. Freelance CRM
// ---------------------------------------------------------------------------
export function addClientProject(store, client, project, amount = 0, deadline = "") {
  const cleanClient = String(client || "").trim();
  const cleanProject = String(project || "").trim();
  if (!cleanClient || !cleanProject) {
    throw new Error("Client and project names are required.");
  }
  const numAmount = Number(amount);
  const clientProjects = ensureArray(store, "clientProjects");
  const entry = {
    id: uid(),
    client: cleanClient,
    project: cleanProject,
    amount: Number.isFinite(numAmount) && numAmount >= 0 ? Math.round(numAmount * 100) / 100 : 0,
    deadline: String(deadline || "").trim(),
    status: "active",
    createdAt: new Date().toISOString(),
  };
  clientProjects.unshift(entry);
  saveStore(store);
  return entry;
}

// ---------------------------------------------------------------------------
// 6. Workout Logger
// ---------------------------------------------------------------------------
export function logWorkout(store, exercise, sets, reps, weightKg = 0) {
  const cleanExercise = String(exercise || "").trim();
  if (!cleanExercise) throw new Error("Exercise name is required.");
  const numSets = Math.max(1, Math.round(Number(sets) || 1));
  const numReps = Math.max(1, Math.round(Number(reps) || 1));
  const numWeight = Math.max(0, Number(weightKg) || 0);
  const volumeKg = Math.round(numSets * numReps * numWeight * 100) / 100;

  const workouts = ensureArray(store, "workouts");
  const entry = {
    id: uid(),
    date: todayKey(),
    exercise: cleanExercise,
    sets: numSets,
    reps: numReps,
    weightKg: numWeight,
    volumeKg,
    createdAt: new Date().toISOString(),
  };
  workouts.unshift(entry);
  saveStore(store);
  return entry;
}

export function getWorkoutSummary(store) {
  const workouts = ensureArray(store, "workouts");
  const dates = new Set();
  const byExercise = new Map();
  let totalVolumeKg = 0;

  for (const w of workouts) {
    if (w.date) dates.add(w.date);
    const vol = Number(w.volumeKg) || 0;
    const wt = Number(w.weightKg) || 0;
    const sets = Number(w.sets) || 0;
    totalVolumeKg += vol;

    const key = String(w.exercise || "Unknown").trim().toLowerCase();
    const existing = byExercise.get(key) || {
      exercise: w.exercise || "Unknown",
      entries: 0,
      totalSets: 0,
      bestWeightKg: 0,
      totalVolumeKg: 0,
    };
    existing.entries += 1;
    existing.totalSets += sets;
    existing.bestWeightKg = Math.max(existing.bestWeightKg, wt);
    existing.totalVolumeKg = Math.round((existing.totalVolumeKg + vol) * 100) / 100;
    byExercise.set(key, existing);
  }

  const topExercises = [...byExercise.values()]
    .sort((a, b) => b.totalVolumeKg - a.totalVolumeKg || b.entries - a.entries)
    .slice(0, 8);

  const sortedDates = [...dates].sort().reverse();
  return {
    totalSessions: dates.size,
    totalEntries: workouts.length,
    totalVolumeKg: Math.round(totalVolumeKg * 100) / 100,
    lastWorkoutDate: sortedDates[0] || null,
    topExercises,
    recent: workouts.slice(0, 10),
  };
}

// ---------------------------------------------------------------------------
// 7. Gratitude & Mood Journal
// ---------------------------------------------------------------------------
export function logMood(store, mood, note = "") {
  const cleanMood = String(mood || "").trim();
  if (!cleanMood) throw new Error("Mood is required.");
  const moodJournal = ensureArray(store, "moodJournal");
  const entry = {
    id: uid(),
    date: todayKey(),
    mood: cleanMood,
    note: String(note || "").trim(),
    createdAt: new Date().toISOString(),
  };
  moodJournal.unshift(entry);
  saveStore(store);
  return entry;
}

// ---------------------------------------------------------------------------
// 8. Prompt Library & A/B Comparison
// ---------------------------------------------------------------------------
export function savePromptTemplate(store, title, template) {
  const cleanTitle = String(title || "").trim();
  const cleanTemplate = String(template || "").trim();
  if (!cleanTitle || !cleanTemplate) {
    throw new Error("Prompt title and template are required.");
  }
  const promptTemplates = ensureArray(store, "promptTemplates");
  const entry = {
    id: uid(),
    title: cleanTitle,
    template: cleanTemplate,
    createdAt: new Date().toISOString(),
  };
  promptTemplates.unshift(entry);
  saveStore(store);
  return entry;
}

async function getOllamaModels(timeoutMs = 2500) {
  const res = await fetch(`${OLLAMA_BASE}/api/tags`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
}

async function runOllamaGenerate(model, prompt, timeoutMs = 25000) {
  const started = Date.now();
  const res = await fetch(`${OLLAMA_BASE}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: redact(prompt), stream: false }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }
  const data = await res.json();
  const ms = Date.now() - started;
  const text = String(data?.response || "").trim();
  const tokens = Number(data?.eval_count) || 0;
  const evalDurationSec = (Number(data?.eval_duration) || 0) / 1e9;
  const tokensPerSec =
    evalDurationSec > 0 && tokens > 0 ? Math.round((tokens / evalDurationSec) * 10) / 10 : null;
  return { text, ms, tokens, tokensPerSec };
}

export async function comparePromptAB(prompt, store) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) throw new Error("Prompt is required.");

  const geminiTask = (async () => {
    const started = Date.now();
    const res = await quickGenerate(cleanPrompt, store);
    return { text: res.text, model: res.model, ms: Date.now() - started };
  })();

  const ollamaTask = (async () => {
    const models = await getOllamaModels(2500);
    if (!models.length) throw new Error("No Ollama models installed.");
    const preferred = store?.settings?.ollamaModel || process.env.OLLAMA_MODEL;
    const model = preferred && models.includes(preferred) ? preferred : models[0];
    const res = await runOllamaGenerate(model, cleanPrompt, 25000);
    return { model, text: res.text, ms: res.ms, tokensPerSec: res.tokensPerSec };
  })();

  const [geminiRes, ollamaRes] = await Promise.allSettled([geminiTask, ollamaTask]);

  return {
    prompt: redact(cleanPrompt),
    gemini:
      geminiRes.status === "fulfilled"
        ? { ok: true, ...geminiRes.value }
        : { ok: false, error: geminiRes.reason?.message || "Gemini failed." },
    ollama:
      ollamaRes.status === "fulfilled"
        ? { ok: true, ...ollamaRes.value }
        : { ok: false, error: ollamaRes.reason?.message || "Ollama not available." },
  };
}

// ---------------------------------------------------------------------------
// 9. Local Sensitive-Data Vault Scanner
// ---------------------------------------------------------------------------
const SCAN_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".cache",
]);

const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp",
  ".pdf", ".zip", ".rar", ".7z", ".tar", ".gz",
  ".mp4", ".mov", ".avi", ".mkv", ".webm",
  ".mp3", ".wav", ".ogg", ".flac", ".m4a",
  ".exe", ".dll", ".msi", ".dmg", ".bin", ".so", ".dylib",
  ".woff", ".woff2", ".ttf", ".eot",
]);

const SCAN_SECRET_REGEXES = [
  { type: "private_key", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { type: "api_key_prefix", regex: /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}/ },
  { type: "github_token", regex: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}/ },
  { type: "aws_access_key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { type: "google_api_key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { type: "slack_token", regex: /\bxox[abpr]-[A-Za-z0-9-]{10,}/ },
  { type: "jwt_token", regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  {
    type: "labelled_secret",
    regex: /\b(?:password|passwd|pwd|secret|api[ _-]?key|access[ _-]?token|auth[ _-]?token)\s*[:=]\s*["']?[^\s"'&]{6,}/i,
  },
];

export function scanFolderForSecrets(folderPath) {
  const root = path.resolve(String(folderPath || "").trim());
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`Folder does not exist: ${root}`);
  }

  const MAX_FILES = 200;
  const MAX_FILE_BYTES = 512 * 1024;
  let scannedFiles = 0;
  let skippedDirs = 0;
  let truncated = false;
  const findings = [];

  function walk(dir) {
    if (scannedFiles >= MAX_FILES) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scannedFiles >= MAX_FILES) {
        truncated = true;
        return;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;

      if (entry.isDirectory()) {
        if (SCAN_SKIP_DIRS.has(entry.name)) {
          skippedDirs += 1;
          continue;
        }
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;

      const lowerName = entry.name.toLowerCase();
      const relPath = path.relative(root, fullPath);

      if (
        (lowerName === ".env" || lowerName.startsWith(".env.")) &&
        !lowerName.endsWith(".example") &&
        !lowerName.endsWith(".sample") &&
        !lowerName.endsWith(".template")
      ) {
        findings.push({
          file: relPath,
          line: 0,
          type: "env_file",
          preview: "Environment file detected (may contain secrets).",
        });
      }

      const ext = path.extname(lowerName);
      if (BINARY_EXTS.has(ext)) continue;

      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.size > MAX_FILE_BYTES) continue;

      let buf;
      try {
        buf = fs.readFileSync(fullPath);
      } catch {
        continue;
      }
      // Skip binary files containing NUL bytes
      if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) continue;

      scannedFiles += 1;
      const lines = buf.toString("utf8").split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line || line.length > 4000) continue;

        let matchedType = null;
        for (const rule of SCAN_SECRET_REGEXES) {
          if (rule.regex.test(line)) {
            matchedType = rule.type;
            break;
          }
        }
        if (!matchedType && redact(line) !== line) {
          matchedType = "redacted_pattern";
        }
        if (matchedType) {
          findings.push({
            file: relPath,
            line: i + 1,
            type: matchedType,
            preview: redact(line).trim().slice(0, 140),
          });
          if (findings.length >= 200) {
            truncated = true;
            return;
          }
        }
      }
    }
  }

  walk(root);

  return {
    folderPath: root,
    scannedFiles,
    skippedDirs,
    truncated,
    findingCount: findings.length,
    findings,
  };
}

// ---------------------------------------------------------------------------
// 10. Phishing / Suspicious URL Checker
// ---------------------------------------------------------------------------
const SUSPICIOUS_TLDS = new Set([
  "zip", "mov", "tk", "ml", "ga", "cf", "gq", "xyz", "top", "click",
  "work", "support", "rest", "loan", "country", "kim", "gq", "fit",
]);

const BRAND_KEYWORDS = [
  "paypal", "google", "apple", "microsoft", "amazon", "netflix",
  "metamask", "coinbase", "binance", "github", "discord", "whatsapp",
  "sbi", "hdfc", "icici", "bank",
];

function isIpHost(hostname) {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.startsWith("[") && hostname.endsWith("]")) return true;
  return false;
}

export function checkUrlSafety(rawUrl) {
  const input = String(rawUrl || "").trim();
  if (!input) throw new Error("URL is required.");
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) ? input : `https://${input}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }

  const host = parsed.hostname.toLowerCase();
  const labels = host.split(".").filter(Boolean);
  const tld = labels.length > 1 ? labels[labels.length - 1] : "";
  const registrable = labels.length >= 2 ? labels[labels.length - 2] : host;
  const flags = [];
  let score = 0;

  const addFlag = (id, weight, severity, detail) => {
    flags.push({ id, severity, detail });
    score += weight;
  };

  if (isIpHost(host)) {
    addFlag("ip_host", 35, "high", "Uses a raw IP address instead of a domain name.");
  }
  if (tld && SUSPICIOUS_TLDS.has(tld)) {
    addFlag("suspicious_tld", 20, "medium", `Uses a frequently abused top-level domain (.${tld}).`);
  }
  if (input.includes("@") && input.indexOf("@") < (input.indexOf("/", 8) === -1 ? input.length : input.indexOf("/", 8))) {
    addFlag("at_trick", 35, "high", "Contains '@' before the path, which can disguise the real host.");
  }
  const nonWwwLabels = labels[0] === "www" ? labels.slice(1) : labels;
  if (!isIpHost(host) && nonWwwLabels.length >= 4) {
    addFlag("excessive_subdomains", 20, "medium", `Excessive subdomains (${nonWwwLabels.length} labels).`);
  }
  if (parsed.protocol === "http:") {
    addFlag("insecure_http", 15, "low", "Uses unencrypted HTTP instead of HTTPS.");
  }
  if (host.includes("xn--")) {
    addFlag("punycode", 30, "high", "Uses punycode (xn--), often used for lookalike domains.");
  }
  if (parsed.search.length > 120) {
    addFlag("long_query", 10, "low", `Unusually long query string (${parsed.search.length} chars).`);
  }

  const lowerFull = (host + parsed.pathname).toLowerCase();
  const matchedBrand = BRAND_KEYWORDS.find((kw) => lowerFull.includes(kw));
  if (matchedBrand && registrable !== matchedBrand) {
    addFlag(
      "keyword_impersonation",
      25,
      "high",
      `Mentions brand keyword "${matchedBrand}" on an unrelated domain (${host}).`
    );
  }

  score = Math.min(100, score);
  const verdict = score >= 50 ? "suspicious" : score >= 20 ? "caution" : "safe";

  return {
    normalizedUrl: parsed.toString(),
    hostname: host,
    score,
    verdict,
    flags,
  };
}

// ---------------------------------------------------------------------------
// 11. Smart File Organizer (Downloads)
// ---------------------------------------------------------------------------
const DOWNLOAD_CATEGORY_EXTS = {
  PDFs: new Set([".pdf"]),
  Images: new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".heic", ".ico"]),
  Archives: new Set([".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"]),
  Videos: new Set([".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".m4v"]),
  Audio: new Set([".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a", ".wma"]),
  Documents: new Set([".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".md", ".csv", ".rtf", ".odt"]),
  Installers: new Set([".exe", ".msi", ".dmg", ".pkg", ".deb", ".rpm", ".appimage", ".apk"]),
};

const SECRET_FILENAME_RE = /^(?:\.env(?:\..*)?|id_rsa.*|.*\.pem|.*\.pfx|.*\.p12|.*\.kdbx|.*secret.*|.*password.*)$/i;

function getDownloadCategory(ext) {
  const lower = ext.toLowerCase();
  for (const [category, exts] of Object.entries(DOWNLOAD_CATEGORY_EXTS)) {
    if (exts.has(lower)) return category;
  }
  return null;
}

function uniqueTargetPath(dir, filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  let candidate = path.join(dir, filename);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

function buildDownloadsPlan(downloadsDir = path.join(os.homedir(), "Downloads")) {
  if (!fs.existsSync(downloadsDir)) {
    return { downloadsDir, moves: [], skipped: [], byCategory: {} };
  }
  const entries = fs.readdirSync(downloadsDir, { withFileTypes: true });
  const moves = [];
  const skipped = [];
  const byCategory = {};

  for (const entry of entries) {
    if (entry.isDirectory() || entry.isSymbolicLink() || !entry.isFile()) continue;
    if (entry.name.startsWith(".") || SECRET_FILENAME_RE.test(entry.name)) {
      skipped.push({ file: entry.name, reason: "hidden_or_sensitive" });
      continue;
    }
    const category = getDownloadCategory(path.extname(entry.name));
    if (!category) continue;

    const from = path.join(downloadsDir, entry.name);
    const targetDir = path.join(downloadsDir, category);
    const to = uniqueTargetPath(targetDir, entry.name);
    moves.push({ file: entry.name, category, from, to });
    byCategory[category] = (byCategory[category] || 0) + 1;
  }

  return { downloadsDir, moves, skipped, byCategory };
}

export function previewOrganizeDownloads() {
  const plan = buildDownloadsPlan();
  return {
    downloadsDir: plan.downloadsDir,
    totalMoves: plan.moves.length,
    byCategory: plan.byCategory,
    moves: plan.moves,
    skipped: plan.skipped,
  };
}

export function executeOrganizeDownloads() {
  const plan = buildDownloadsPlan();
  const moved = [];
  const errors = [];

  for (const move of plan.moves) {
    try {
      const targetDir = path.dirname(move.to);
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      const finalTarget = uniqueTargetPath(targetDir, path.basename(move.to));
      try {
        fs.renameSync(move.from, finalTarget);
      } catch (err) {
        if (err && err.code === "EXDEV") {
          fs.copyFileSync(move.from, finalTarget);
          fs.unlinkSync(move.from);
        } else {
          throw err;
        }
      }
      moved.push({ file: move.file, category: move.category, to: finalTarget });
    } catch (err) {
      errors.push({ file: move.file, error: err?.message || String(err) });
    }
  }

  return {
    downloadsDir: plan.downloadsDir,
    movedCount: moved.length,
    byCategory: plan.byCategory,
    moved,
    skipped: plan.skipped,
    errors,
  };
}

// ---------------------------------------------------------------------------
// 12. Local Ollama Benchmark
// ---------------------------------------------------------------------------
export async function benchmarkOllama() {
  const prompt = "Reply in one short sentence: what is 2 + 2?";
  let models;
  try {
    models = await getOllamaModels(3000);
  } catch (err) {
    return {
      ok: false,
      running: false,
      model: null,
      error: err?.message || "Ollama is not running.",
    };
  }

  if (!models.length) {
    return {
      ok: false,
      running: true,
      model: null,
      error: "Ollama is running but no models are installed.",
    };
  }

  const preferred = process.env.OLLAMA_MODEL;
  const model = preferred && models.includes(preferred) ? preferred : models[0];

  try {
    const res = await runOllamaGenerate(model, prompt, 30000);
    return {
      ok: true,
      running: true,
      model,
      ms: res.ms,
      tokens: res.tokens,
      tokensPerSec: res.tokensPerSec,
      sample: res.text.slice(0, 160),
    };
  } catch (err) {
    return {
      ok: false,
      running: true,
      model,
      error: err?.message || "Ollama benchmark failed.",
    };
  }
}
