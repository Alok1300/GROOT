// v32-core.mjs — Zero-dependency ES module for GROOT v3.2 workflows & utilities
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { saveStore, uid, todayKey } from "./storage.mjs";
import { redact } from "./safety.mjs";
import { quickGenerate } from "./gemini.mjs";

const OLLAMA_URL = "http://127.0.0.1:11434/api/generate";
const OLLAMA_TIMEOUT_MS = 12000;
const MAX_SNAPSHOTS = 10;

const IGNORED_DIRS = new Set(["node_modules", ".git", ".hg", ".svn", "dist", "build", ".next", "coverage"]);
const SOURCE_EXTS = new Set([
  ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx",
  ".py", ".go", ".rs", ".java", ".cs", ".cpp", ".c", ".h",
  ".json", ".md", ".yaml", ".yml", ".toml", ".css", ".html", ".sql",
]);
const SECRET_FILENAME_RE = /(?:^|[\\/])(?:\.env(?:\..+)?|.*\.pem|.*\.key|.*\.pfx|.*id_rsa.*|.*credentials.*|.*secret.*|.*token.*|.*\.sqlite.*)$/i;

const POWER_PROFILES = {
  saver: { label: "Power Saver", guid: "a1841308-3541-4fab-bc81-f71556f20b4a" },
  balanced: { label: "Balanced", guid: "381b4222-f694-41f0-9685-ff5bb260df2e" },
  performance: { label: "High Performance", guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" },
};

function ensureArray(store, key) {
  if (!Array.isArray(store[key])) store[key] = [];
  return store[key];
}

// 1. Add a queued task to store.taskQueue
export function addTaskToQueue(store, title, prompt) {
  const queue = ensureArray(store, "taskQueue");
  const cleanTitle = String(title || "").trim() || "Untitled Task";
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) throw new Error("Task prompt is required.");

  const task = {
    id: uid(),
    title: cleanTitle.slice(0, 120),
    prompt: redact(cleanPrompt),
    status: "pending",
    output: "",
    error: "",
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  queue.push(task);
  saveStore(store);
  return task;
}

// 2. Process pending tasks in store.taskQueue sequentially via quickGenerate
export async function processTaskQueue(store) {
  const queue = ensureArray(store, "taskQueue");
  const processed = [];

  for (const task of queue) {
    if (task.status !== "pending") continue;
    task.status = "running";
    try {
      const res = await quickGenerate(task.prompt, store);
      task.output = redact(res.text || "");
      task.model = res.model || "";
      task.status = "done";
      task.error = "";
    } catch (err) {
      task.status = "error";
      task.error = redact(String(err?.message || err));
    }
    task.completedAt = new Date().toISOString();
    processed.push({ id: task.id, title: task.title, status: task.status, error: task.error });
    saveStore(store);
  }

  return { processedCount: processed.length, processed };
}

// 3. Save a workflow schedule in store.schedules
export function addScheduledJob(store, name, cadence, prompt) {
  const schedules = ensureArray(store, "schedules");
  const cleanName = String(name || "").trim() || "Scheduled Job";
  const cleanCadence = String(cadence || "daily").trim();
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) throw new Error("Schedule prompt is required.");

  const job = {
    id: uid(),
    name: cleanName.slice(0, 120),
    cadence: cleanCadence.slice(0, 60),
    prompt: redact(cleanPrompt),
    enabled: true,
    createdAt: new Date().toISOString(),
    lastRun: null,
    lastOutput: "",
  };
  schedules.push(job);
  saveStore(store);
  return job;
}

// 4. Execute a saved scheduled job immediately and record lastRun + lastOutput
export async function runScheduledJob(store, jobId) {
  const schedules = ensureArray(store, "schedules");
  const job = schedules.find((j) => j.id === jobId);
  if (!job) throw new Error(`Scheduled job not found: ${jobId}`);

  const res = await quickGenerate(job.prompt, store);
  job.lastRun = new Date().toISOString();
  job.lastOutput = redact(res.text || "");
  job.lastModel = res.model || "";
  saveStore(store);
  return { id: job.id, name: job.name, lastRun: job.lastRun, lastOutput: job.lastOutput, model: job.lastModel };
}

// 5. Consensus vote between Gemini and local Ollama
export async function consensusVote(question, store) {
  const cleanQuestion = redact(String(question || "").trim());
  if (!cleanQuestion) throw new Error("Question is required.");

  const ollamaModel = store?.settings?.ollamaModel || process.env.OLLAMA_MODEL || "llama3.2:3b";

  const geminiTask = quickGenerate(cleanQuestion, store)
    .then((r) => ({ ok: true, model: r.model, answer: redact(r.text || "") }))
    .catch((err) => ({ ok: false, model: "gemini", answer: "", error: redact(String(err?.message || err)) }));

  const ollamaTask = fetch(OLLAMA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: ollamaModel, prompt: cleanQuestion, stream: false }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const data = await res.json();
      return { ok: true, model: ollamaModel, answer: redact(String(data?.response || "").trim()) };
    })
    .catch((err) => ({
      ok: false,
      model: ollamaModel,
      answer: "",
      error: redact(String(err?.message || err)),
    }));

  const [gemini, ollama] = await Promise.all([geminiTask, ollamaTask]);

  let verdict = "";
  if (gemini.ok && ollama.ok) {
    try {
      const synthPrompt = [
        "Compare the two AI answers below and write a concise consensus verdict (agreements, differences, and best conclusion).",
        `Question: ${cleanQuestion}`,
        `Gemini answer:\n${gemini.answer}`,
        `Ollama answer:\n${ollama.answer}`,
      ].join("\n\n");
      const synth = await quickGenerate(synthPrompt, store);
      verdict = redact(synth.text || "");
    } catch {
      verdict = "Both models responded, but verdict synthesis failed.";
    }
  } else if (gemini.ok) {
    verdict = "Ollama unreachable; returning Gemini response only.";
  } else if (ollama.ok) {
    verdict = "Gemini unavailable; returning Ollama response only.";
  } else {
    verdict = "Neither Gemini nor Ollama could answer right now.";
  }

  return { question: cleanQuestion, gemini, ollama, verdict };
}

// 6. Save a compact JSON snapshot (max 10) inside store.snapshots
export function createTimeMachineSnapshot(store, label) {
  const snapshots = ensureArray(store, "snapshots");
  const payload = {
    memories: structuredClone(Array.isArray(store.memories) ? store.memories : []),
    notes: structuredClone(Array.isArray(store.notes) ? store.notes : []),
    reminders: structuredClone(Array.isArray(store.reminders) ? store.reminders : []),
    habits: structuredClone(Array.isArray(store.habits) ? store.habits : []),
    goals: structuredClone(Array.isArray(store.goals) ? store.goals : []),
  };

  const snap = {
    id: uid(),
    label: String(label || `Snapshot ${todayKey()}`).trim().slice(0, 80),
    createdAt: new Date().toISOString(),
    counts: {
      memories: payload.memories.length,
      notes: payload.notes.length,
      reminders: payload.reminders.length,
      habits: payload.habits.length,
      goals: payload.goals.length,
    },
    data: JSON.stringify(payload),
  };

  snapshots.unshift(snap);
  if (snapshots.length > MAX_SNAPSHOTS) snapshots.length = MAX_SNAPSHOTS;
  saveStore(store);

  return { id: snap.id, label: snap.label, createdAt: snap.createdAt, counts: snap.counts };
}

// 7. Restore memories/notes/reminders/habits/goals from a saved snapshot safely
export function restoreSnapshot(store, snapshotId) {
  const snapshots = ensureArray(store, "snapshots");
  const snap = snapshots.find((s) => s.id === snapshotId);
  if (!snap) throw new Error(`Snapshot not found: ${snapshotId}`);

  let parsed;
  try {
    parsed = typeof snap.data === "string" ? JSON.parse(snap.data) : snap.data;
  } catch {
    throw new Error("Snapshot data is corrupted and cannot be restored.");
  }

  const keys = ["memories", "notes", "reminders", "habits", "goals"];
  const restored = {};
  for (const key of keys) {
    if (Array.isArray(parsed?.[key])) {
      store[key] = structuredClone(parsed[key]);
      restored[key] = store[key].length;
    }
  }
  saveStore(store);
  return { id: snap.id, label: snap.label, restored };
}

// 8. Check which PID/process is listening on a Windows port via netstat -ano + tasklist
export function findPortProcess(port) {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error("Invalid port number (expected 1-65535).");
  }

  let netstatOut = "";
  try {
    netstatOut = execFileSync("netstat", ["-ano", "-p", "TCP"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
    });
  } catch (err) {
    return { port: num, found: false, matches: [], error: String(err?.message || err) };
  }

  const pids = new Set();
  const portSuffix = `:${num}`;
  for (const line of netstatOut.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("TCP")) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 5) continue;
    const localAddr = cols[1];
    const state = cols[3];
    const pid = cols[4];
    if (localAddr.endsWith(portSuffix) && state.toUpperCase() === "LISTENING" && /^\d+$/.test(pid)) {
      pids.add(pid);
    }
  }

  const matches = [];
  for (const pid of pids) {
    let processName = "unknown";
    try {
      const taskOut = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 8000,
      }).trim();
      if (taskOut && !taskOut.toUpperCase().startsWith("INFO:")) {
        const firstCol = taskOut.split(",")[0] || "";
        processName = firstCol.replace(/^"|"$/g, "").trim() || "unknown";
      }
    } catch {
      processName = "unknown";
    }
    matches.push({ pid: Number(pid), processName });
  }

  return { port: num, found: matches.length > 0, matches };
}

// 9. Clean line-by-line added/removed/unchanged diff (redacted)
export function diffConfigs(textA, textB) {
  const safeA = redact(String(textA ?? ""));
  const safeB = redact(String(textB ?? ""));
  const linesA = safeA.split(/\r?\n/);
  const linesB = safeB.split(/\r?\n/);

  const diff = [];
  const stats = { added: 0, removed: 0, unchanged: 0 };

  // Use LCS for reasonably sized configs, fall back to direct index diff for very large inputs
  if (linesA.length * linesB.length <= 400000) {
    const n = linesA.length;
    const m = linesB.length;
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));

    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (linesA[i] === linesB[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (linesA[i] === linesB[j]) {
        diff.push({ type: "unchanged", line: linesA[i] });
        stats.unchanged++;
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        diff.push({ type: "removed", line: linesA[i] });
        stats.removed++;
        i++;
      } else {
        diff.push({ type: "added", line: linesB[j] });
        stats.added++;
        j++;
      }
    }
    while (i < n) {
      diff.push({ type: "removed", line: linesA[i++] });
      stats.removed++;
    }
    while (j < m) {
      diff.push({ type: "added", line: linesB[j++] });
      stats.added++;
    }
  } else {
    const maxLen = Math.max(linesA.length, linesB.length);
    for (let i = 0; i < maxLen; i++) {
      const a = linesA[i];
      const b = linesB[i];
      if (a === b) {
        diff.push({ type: "unchanged", line: a ?? "" });
        stats.unchanged++;
      } else {
        if (a !== undefined) {
          diff.push({ type: "removed", line: a });
          stats.removed++;
        }
        if (b !== undefined) {
          diff.push({ type: "added", line: b });
          stats.added++;
        }
      }
    }
  }

  return { stats, diff };
}

function listTopSourceFiles(rootDir, maxFiles = 40) {
  const results = [];
  const queue = [{ dir: rootDir, depth: 0 }];

  while (queue.length > 0 && results.length < maxFiles) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      const name = entry.name;
      if (name === ".env" || name.startsWith(".env.") || SECRET_FILENAME_RE.test(name)) continue;

      const full = path.join(dir, name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(name) && depth < 3) {
          queue.push({ dir: full, depth: depth + 1 });
        }
      } else if (entry.isFile()) {
        const ext = path.extname(name).toLowerCase();
        if (SOURCE_EXTS.has(ext)) {
          results.push({ full, rel: path.relative(rootDir, full) });
        }
      }
    }
  }

  return results;
}

// 10. List top source files safely, read a few matching redacted snippets, and answer with Gemini
export async function chatWithLocalRepo(folderPath, question, store) {
  const root = path.resolve(String(folderPath || "").trim());
  const cleanQuestion = redact(String(question || "").trim());
  if (!cleanQuestion) throw new Error("Question is required.");
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`Folder not found: ${root}`);
  }

  const files = listTopSourceFiles(root, 40);
  const terms = cleanQuestion
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((w) => w.length >= 3);

  const scored = [];
  for (const file of files) {
    let stat;
    try {
      stat = fs.statSync(file.full);
    } catch {
      continue;
    }
    if (stat.size > 64 * 1024) continue;

    let content = "";
    try {
      content = fs.readFileSync(file.full, "utf8");
    } catch {
      continue;
    }
    const lowerRel = file.rel.toLowerCase();
    const lowerContent = content.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (lowerRel.includes(t)) score += 3;
      if (lowerContent.includes(t)) score += 1;
    }
    scored.push({ rel: file.rel, score, content });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 4).map((item) => ({
    file: item.rel,
    snippet: redact(item.content.slice(0, 1200)),
  }));

  const prompt = [
    `Answer the user's question about the local repository at "${path.basename(root)}".`,
    `Top source files:\n${files.map((f) => `- ${f.rel}`).join("\n") || "(none)"}`,
    picked.length
      ? `Relevant file snippets (redacted):\n${picked.map((p) => `--- ${p.file} ---\n${p.snippet}`).join("\n\n")}`
      : "No matching snippets found.",
    `Question: ${cleanQuestion}`,
  ].join("\n\n");

  const res = await quickGenerate(prompt, store);
  return {
    folder: root,
    filesChecked: files.length,
    snippetsUsed: picked.map((p) => p.file),
    answer: redact(res.text || ""),
    model: res.model,
  };
}

// 11. Generate clean unit test code via Gemini
export async function generateUnitTests(code, language, store) {
  const safeCode = redact(String(code || "").trim());
  if (!safeCode) throw new Error("Code is required to generate unit tests.");
  const lang = String(language || "javascript").trim();

  const prompt = [
    `Write clean, concise, runnable unit tests in ${lang} for the code below.`,
    "Cover normal cases, edge cases, and invalid input/error handling.",
    "Return only the test code with brief comments if helpful.",
    `Code:\n\`\`\`${lang}\n${safeCode.slice(0, 6000)}\n\`\`\``,
  ].join("\n\n");

  const res = await quickGenerate(prompt, store);
  return { language: lang, tests: redact(res.text || ""), model: res.model };
}

// 12. Safely read the last N lines of a .log/.txt file (redacted, blocks secret filenames)
export function tailLogFile(filePath, lines = 40) {
  const resolved = path.resolve(String(filePath || "").trim());
  const base = path.basename(resolved);
  const ext = path.extname(resolved).toLowerCase();

  if (base === ".env" || base.startsWith(".env.") || SECRET_FILENAME_RE.test(resolved)) {
    throw new Error("Blocked: reading secret or credential files is not allowed.");
  }
  if (ext !== ".log" && ext !== ".txt") {
    throw new Error("Only .log and .txt files are allowed.");
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`File not found: ${resolved}`);
  }

  const maxLines = Math.max(1, Math.min(500, Number(lines) || 40));
  const stat = fs.statSync(resolved);
  const readSize = Math.min(stat.size, 128 * 1024);
  const buf = Buffer.alloc(readSize);
  const fd = fs.openSync(resolved, "r");
  try {
    fs.readSync(fd, buf, 0, readSize, Math.max(0, stat.size - readSize));
  } finally {
    fs.closeSync(fd);
  }

  const tail = buf.toString("utf8").split(/\r?\n/).slice(-maxLines).join("\n");
  return { file: resolved, linesRequested: maxLines, content: redact(tail) };
}

// 13. Read package.json dependencies/devDependencies count & flag unpinned */latest entries
export function checkPackageJson(folderPath) {
  const root = path.resolve(String(folderPath || "").trim());
  const pkgPath = path.join(root, "package.json");
  if (!fs.existsSync(pkgPath) || !fs.statSync(pkgPath).isFile()) {
    throw new Error(`package.json not found in ${root}`);
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const deps = pkg.dependencies && typeof pkg.dependencies === "object" ? pkg.dependencies : {};
  const devDeps = pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {};

  const flagged = [];
  for (const [section, obj] of [["dependencies", deps], ["devDependencies", devDeps]]) {
    for (const [name, version] of Object.entries(obj)) {
      const v = String(version || "").trim().toLowerCase();
      if (v === "*" || v === "latest" || v === "") {
        flagged.push({ section, name, version: String(version || "") });
      }
    }
  }

  return {
    name: pkg.name || "",
    version: pkg.version || "",
    dependenciesCount: Object.keys(deps).length,
    devDependenciesCount: Object.keys(devDeps).length,
    flagged,
  };
}

// 14. Generate a structured multi-section research report
export async function generateDeepResearchReport(topic, store) {
  const cleanTopic = redact(String(topic || "").trim());
  if (!cleanTopic) throw new Error("Research topic is required.");

  const prompt = [
    `Write a structured, concise research report on: "${cleanTopic}".`,
    "Use these exact Markdown sections:",
    "## Executive Summary",
    "## Key Findings",
    "## Pros and Cons",
    "## Action Steps",
  ].join("\n\n");

  const res = await quickGenerate(prompt, store);
  return { topic: cleanTopic, report: redact(res.text || ""), model: res.model };
}

// 15. Map saver/balanced/performance to Windows powercfg GUIDs safely
export function switchPowerProfile(profile) {
  const key = String(profile || "").trim().toLowerCase();
  const target = POWER_PROFILES[key];
  if (!target) {
    return {
      ok: false,
      profile: key,
      message: "Unknown power profile. Use one of: saver, balanced, performance.",
    };
  }

  try {
    execFileSync("powercfg", ["/setactive", target.guid], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
    });
    return {
      ok: true,
      profile: key,
      guid: target.guid,
      message: `Switched Windows power profile to ${target.label} (${target.guid}).`,
    };
  } catch (err) {
    return {
      ok: false,
      profile: key,
      guid: target.guid,
      message: `Failed to switch power profile to ${target.label}: ${String(err?.message || err)}`,
    };
  }
}
