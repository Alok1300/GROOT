// GROOT v1.0 Personal AI Assistant Server — Zero-dependency, Local-First, Publishable BYOK (Bring Your Own Key)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
import { loadStore, saveStore, todayKey, uid, updateEnvFile } from "./lib/storage.mjs";
import { isClearNo, isClearYes, redact } from "./lib/safety.mjs";
import { analyzeImageWithGemini, chatWithGroot, getApiKey, quickGenerate, synthesizeSpeechWithGemini } from "./lib/gemini.mjs";
import { chatWithOllama, getOllamaStatus } from "./lib/ollama.mjs";
import { executePendingAction, runRoutineByName, runTool, tryInstantCommand } from "./lib/tools.mjs";
import {
  captureClipboardSnapshot,
  captureScreenshotBase64,
  consolidateMemoriesSimple,
  expensesToCsv,
  getAutoStartStatus,
  getBatteryInfo,
  getProactiveAlerts,
  getStartupApps,
  getTopProcesses,
  inspectActiveWindowButtons,
  listLocalDocs,
  sampleActiveApp,
  searchLocalDocs,
  setAutoStart,
  toggleHabitToday,
} from "./lib/features.mjs";
import { getChannelsStatus, startTelegramBridge, stopTelegramBridge } from "./lib/channels.mjs";
import { chatWithOpenAICompat, getConfiguredProviders } from "./lib/providers.mjs";
import { loadSkills } from "./lib/skills.mjs";
import {
  attachWebSocketServer,
  broadcastWs,
  callHomeAssistant,
  getGoogleOAuthStatus,
  getSmartHomeStatus,
  getSupabaseStatus,
  getWsClientCount,
} from "./lib/integrations.mjs";
import { getPlaywrightStatus, pilotClickButton, pilotScroll, pilotTypeText } from "./lib/pilot.mjs";
import { getAdvancedVoiceStatus } from "./lib/voice-advanced.mjs";
import {
  addClientProject,
  addDecision,
  addGoal,
  addSubscription,
  benchmarkOllama,
  breakdownGoalWithAI,
  checkUrlSafety,
  comparePromptAB,
  executeOrganizeDownloads,
  getBudgetSummary,
  getUpcomingSubscriptions,
  getWorkoutSummary,
  logMood,
  logWorkout,
  previewOrganizeDownloads,
  savePromptTemplate,
  scanFolderForSecrets,
  toggleGoalTask,
} from "./lib/v4-ai.mjs";
import {
  addSrsCard,
  addToReadingQueue,
  buildDevPattern,
  buildMorningRadioScript,
  evaluateInterviewAnswer,
  generateInterviewQuestion,
  generateMiniAppHtml,
  generateRepoReadme,
  getDueSrsCards,
  listLanDevices,
  reviewLocalGitDiff,
  reviewSrsCard,
  runApiPlaygroundRequest,
  scanRecentDownloads,
  scoreResumeATS,
  summarizeReadingQueue,
} from "./lib/v4-tools.mjs";
import {
  addScheduledJob,
  addTaskToQueue,
  chatWithLocalRepo,
  checkPackageJson,
  consensusVote,
  createTimeMachineSnapshot,
  diffConfigs,
  findPortProcess,
  generateDeepResearchReport,
  generateUnitTests,
  processTaskQueue,
  restoreSnapshot,
  runScheduledJob,
  switchPowerProfile,
  tailLogFile,
} from "./lib/v32-core.mjs";
import {
  analyzeSpeakingClarity,
  archiveStaleItems,
  autoLinkWiki,
  buildExamTimetable,
  buildGroceryList,
  compareNewsFactCheck,
  generatePodcastScript,
  getFinanceDashboard,
  getP2PLanInfo,
  getTravelPhrases,
  getWellbeingReport,
  parseCsvChartData,
} from "./lib/v32-life.mjs";
import { buildDailyWrapUp, getMarketTicker, getNetStatus, runSafeJs } from "./lib/v2.mjs";
import {
  checkForUpdates,
  decryptBackup,
  encryptBackup,
  fetchTechFeeds,
  generateFlashcards,
  generateSkillFile,
  generateSvgDiagram,
  generateTripPlan,
  getGithubRepoInfo,
  getUsageSummary,
  runDualDebate,
  runSafeShellPreview,
  simulateActionPreview,
  trackUsage,
} from "./lib/v3.mjs";

let SKILLS = [];
loadSkills().then((s) => { SKILLS = s; }).catch(() => {});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.chdir(__dirname);

function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvFile();

const HOST = process.env.GROOT_HOST || "127.0.0.1";
const PORT = Number(process.env.GROOT_PORT || 8765);
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 15_000_000) throw new Error("Payload too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function isAuthorized(req) {
  const pin = (process.env.GROOT_ACCESS_PIN || "").trim();
  if (!pin) return true;
  const headerPin = req.headers["x-groot-pin"];
  return headerPin === pin;
}

async function publicState(store) {
  const ollama = await getOllamaStatus();
  const battery = await getBatteryInfo();
  const autoStart = getAutoStartStatus();
  const channels = getChannelsStatus();
  return {
    memories: store.memories,
    reminders: store.reminders,
    timers: store.timers,
    routines: store.routines,
    habits: store.habits,
    expenses: store.expenses,
    notes: store.notes,
    clipboard: store.clipboard,
    pomodoroSessions: store.pomodoroSessions.slice(0, 20),
    appUsage: store.appUsage[todayKey()] || {},
    journal: store.journal.slice(0, 20),
    docs: listLocalDocs(),
    skills: SKILLS.map((s) => ({ name: s.name, description: s.description, file: s.file })),
    customPersonas: store.customPersonas || [],
    goals: store.goals || [],
    decisions: store.decisions || [],
    subscriptions: store.subscriptions || [],
    upcomingSubs: getUpcomingSubscriptions(store, 30),
    clients: store.clients || [],
    workouts: store.workouts || [],
    workoutSummary: getWorkoutSummary(store),
    moods: store.moods || [],
    prompts: store.prompts || [],
    srsCards: store.srsCards || [],
    dueSrsCards: getDueSrsCards(store),
    readingQueue: store.readingQueue || [],
    budget: getBudgetSummary(store, store.settings?.monthlyBudget || 20000),
    usage: getUsageSummary(store),
    pendingPreview: simulateActionPreview(store.pendingAction),
    providers: getConfiguredProviders(),
    threads: (store.threads || [{ id: "main", title: "General", history: store.history }]).map((t) => ({ id: t.id, title: t.title, count: (t.history || []).length })),
    activeThreadId: store.activeThreadId || "main",
    history: store.history.slice(-80),
    actions: store.actions.slice(0, 50),
    pendingAction: store.pendingAction,
    settings: store.settings,
    keyConfigured: Boolean(getApiKey()),
    pinRequired: Boolean((process.env.GROOT_ACCESS_PIN || "").trim()),
    ollama,
    battery,
    autoStart,
    channels,
    availableModels: [
      "auto",
      "gemini-flash-latest",
      "gemini-pro-latest",
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
    ],
  };
}

async function handleChatCore(message, store, onChunk = null) {
  // 1. Confirmation Gate
  if (store.pendingAction) {
    const pending = store.pendingAction;
    if (isClearYes(message)) {
      store.pendingAction = null;
      saveStore(store);
      const reply = await executePendingAction(pending, store);
      return { reply, model: "confirmed", toolsUsed: [{ name: pending.action, ok: true }] };
    }
    if (isClearNo(message)) {
      store.pendingAction = null;
      saveStore(store);
      return { reply: `Cancelled: ${pending.summary}.`, model: "cancelled", toolsUsed: [] };
    }
    store.pendingAction = null;
    saveStore(store);
  }

  // 2. Custom Plugin / Skills fast check (#34)
  for (const sk of SKILLS) {
    if (sk.trigger && sk.trigger.test(message.trim())) {
      const out = await sk.run(message.trim(), store);
      if (onChunk) onChunk(out);
      return { reply: out, model: `skill/${sk.name}`, toolsUsed: [{ name: sk.name, ok: true }] };
    }
  }

  // 3. Instant Local Command (0.1s, zero internet)
  const instant = await tryInstantCommand(message, store);
  if (instant) {
    if (onChunk) onChunk(instant.text);
    return { reply: instant.text, model: "local-instant", toolsUsed: [{ name: instant.tool, ok: true }] };
  }

  // 4. Offline Mode OR Selected Provider (Gemini / Groq / OpenRouter / OpenAI) with Ollama fallback
  let result;
  if (store.settings?.offlineMode) {
    result = await chatWithOllama(message, store);
    if (onChunk) onChunk(result.text);
  } else {
    const prov = store.settings?.provider || "gemini";
    try {
      if (prov !== "gemini") {
        const sys = `You are GROOT — ${store.settings?.userName || "Boss"}'s fast, intelligent personal AI assistant. Be crisp and helpful.`;
        result = await chatWithOpenAICompat(prov, message, store, sys, onChunk);
      } else {
        result = await chatWithGroot(message, store, { onChunk });
      }
    } catch (cloudErr) {
      console.warn("[GROOT] Cloud unavailable, trying Ollama fallback:", cloudErr.message);
      try {
        result = await chatWithOllama(message, store);
        result.model = `${result.model} (offline fallback)`;
        if (onChunk) onChunk(result.text);
      } catch {
        throw cloudErr;
      }
    }
  }
  return { reply: result.text, model: result.model, toolsUsed: result.toolsUsed || [] };
}

function syncActiveThread(store) {
  if (!Array.isArray(store.threads) || !store.threads.length) {
    store.threads = [{ id: "main", title: "General", history: store.history || [], createdAt: new Date().toISOString() }];
    store.activeThreadId = "main";
  }
  const active = store.threads.find((t) => t.id === store.activeThreadId) || store.threads[0];
  active.history = store.history;
}

function recordTurn(store, userText, replyText, meta, toolsUsed = []) {
  store.history.push({ id: uid(), role: "user", text: redact(userText), time: new Date().toISOString() });
  store.history.push({ id: uid(), role: "assistant", text: replyText, time: new Date().toISOString(), meta, tools: toolsUsed });
  if (store.history.length > 240) store.history = store.history.slice(-240);
  syncActiveThread(store);
  trackUsage(store, meta, String(userText || "").length, String(replyText || "").length);
  saveStore(store);
}

// Start background samplers (#19 clipboard, #22 app usage, #10 Telegram if configured)
setInterval(() => {
  const s = loadStore();
  if (s.settings?.clipboardWatch) captureClipboardSnapshot(s).catch(() => {});
}, 15000);
setInterval(() => {
  const s = loadStore();
  sampleActiveApp(s).catch(() => {});
}, 60000);

function maybeStartTelegram() {
  startTelegramBridge(async (text) => {
    const store = loadStore();
    const out = await handleChatCore(text, store);
    recordTurn(store, `[Telegram] ${text}`, out.reply, out.model, out.toolsUsed);
    return out.reply;
  });
}
maybeStartTelegram();

// Fast CPU delta tracker & cached metrics for holographic dashboard gauges
let lastCpuInfo = os.cpus();
function getCpuPercent() {
  const cpus = os.cpus();
  let idleDiff = 0, totalDiff = 0;
  for (let i = 0; i < cpus.length; i++) {
    const a = lastCpuInfo[i]?.times || cpus[i].times;
    const b = cpus[i].times;
    const idle = b.idle - a.idle;
    const total = (b.user - a.user) + (b.nice - a.nice) + (b.sys - a.sys) + (b.irq - a.irq) + idle;
    idleDiff += idle;
    totalDiff += total;
  }
  lastCpuInfo = cpus;
  return totalDiff > 0 ? Math.max(1, Math.min(100, Math.round(100 - (100 * idleDiff) / totalDiff))) : 12;
}

let cachedDisk = { pct: 0, usedGb: 0, totalGb: 0, ts: 0 };
let cachedProcs = { list: [], ts: 0 };
let cachedBat = { data: { available: false, percent: 100, charging: true }, ts: 0 };

async function getFastMetrics() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const ramUsedGb = ((totalMem - freeMem) / 1e9).toFixed(1);
  const ramTotalGb = (totalMem / 1e9).toFixed(1);
  const ramPct = Math.round(((totalMem - freeMem) / totalMem) * 100);
  const cpuPct = getCpuPercent();

  if (Date.now() - cachedBat.ts > 15000) {
    cachedBat.data = await getBatteryInfo();
    cachedBat.ts = Date.now();
  }
  if (process.platform === "win32" && Date.now() - cachedDisk.ts > 30000) {
    try {
      const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", "$d=Get-PSDrive C; \"$($d.Used)|$($d.Free)\""], { windowsHide: true, timeout: 4000 });
      const [used, free] = stdout.trim().split("|").map(Number);
      const tot = used + free;
      cachedDisk = { pct: tot > 0 ? Math.round((used / tot) * 100) : 0, usedGb: Math.round(used / 1e9), totalGb: Math.round(tot / 1e9), ts: Date.now() };
    } catch { cachedDisk.ts = Date.now(); }
  }
  if (process.platform === "win32" && Date.now() - cachedProcs.ts > 10000) {
    try {
      const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 6 Name, @{N='RAM';E={[math]::Round($_.WorkingSet64/1MB)}} | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 4000 });
      const parsed = JSON.parse(stdout.trim() || "[]");
      cachedProcs = { list: Array.isArray(parsed) ? parsed : [parsed], ts: Date.now() };
    } catch { cachedProcs.ts = Date.now(); }
  }

  const net = await getNetStatus();
  return {
    cpu: cpuPct,
    ram: ramPct,
    ramUsedGb,
    ramTotalGb,
    disk: cachedDisk.pct,
    diskUsedGb: cachedDisk.usedGb,
    diskTotalGb: cachedDisk.totalGb,
    net,
    battery: cachedBat.data,
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    cores: os.cpus().length,
    uptimeHrs: (os.uptime() / 3600).toFixed(1),
    processes: cachedProcs.list,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/") && pathname !== "/api/health" && !isAuthorized(req)) {
      return sendJson(res, 401, { error: "PIN required. Provide x-groot-pin header." });
    }

    // --- Health, Metrics, Terminal & Shutdown ---
    if (pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, { ok: true, name: "GROOT", version: "3.4.0", features: 200, wsClients: getWsClientCount() });
    }
    // --- GROOT v3.2.0 Core & DevOps Routes ---
    if (pathname === "/api/v32/queue" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "run") return sendJson(res, 200, await processTaskQueue(s));
      const item = addTaskToQueue(s, b.title, b.prompt);
      return sendJson(res, 200, { ok: true, item, queue: s.taskQueue });
    }
    if (pathname === "/api/v32/schedules" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "run") return sendJson(res, 200, await runScheduledJob(s, b.jobId));
      const job = addScheduledJob(s, b.name, b.cadence, b.prompt);
      return sendJson(res, 200, { ok: true, job, schedules: s.schedules });
    }
    if (pathname === "/api/v32/consensus" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await consensusVote(b.question, loadStore()));
    }
    if (pathname === "/api/v32/snapshot" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "restore") return sendJson(res, 200, restoreSnapshot(s, b.snapshotId));
      return sendJson(res, 200, createTimeMachineSnapshot(s, b.label));
    }
    if (pathname === "/api/v32/port" && req.method === "GET") {
      return sendJson(res, 200, await findPortProcess(Number(url.searchParams.get("port")) || 8765));
    }
    if (pathname === "/api/v32/diff" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, diffConfigs(b.textA || "", b.textB || ""));
    }
    if (pathname === "/api/v32/repo-chat" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await chatWithLocalRepo(b.folderPath || process.cwd(), b.question, loadStore()));
    }
    if (pathname === "/api/v32/unit-tests" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await generateUnitTests(b.code, b.language || "javascript", loadStore()));
    }
    if (pathname === "/api/v32/tail-log" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, tailLogFile(b.filePath, Number(b.lines) || 40));
    }
    if (pathname === "/api/v32/pkg-check" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, checkPackageJson(b.folderPath || process.cwd()));
    }
    if (pathname === "/api/v32/research" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await generateDeepResearchReport(b.topic, loadStore()));
    }
    if (pathname === "/api/v32/power-profile" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await switchPowerProfile(b.profile || "balanced"));
    }
    // --- GROOT v3.2.0 Life, Wiki, Finance & Media Routes ---
    if (pathname === "/api/v32/wiki" && req.method === "GET") {
      return sendJson(res, 200, autoLinkWiki(loadStore()));
    }
    if (pathname === "/api/v32/archive-stale" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, archiveStaleItems(loadStore(), Number(b.daysOld) || 30));
    }
    if (pathname === "/api/v32/csv-chart" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, parseCsvChartData(b.csvText || ""));
    }
    if (pathname === "/api/v32/finance" && req.method === "GET") {
      return sendJson(res, 200, getFinanceDashboard(loadStore(), Number(url.searchParams.get("income")) || 50000));
    }
    if (pathname === "/api/v32/exam-plan" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await buildExamTimetable(b.syllabusText, Number(b.daysLeft) || 14, loadStore()));
    }
    if (pathname === "/api/v32/speaking-clarity" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, analyzeSpeakingClarity(b.transcript || ""));
    }
    if (pathname === "/api/v32/grocery" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await buildGroceryList(b.mealPlanText, loadStore()));
    }
    if (pathname === "/api/v32/travel-phrases" && req.method === "GET") {
      return sendJson(res, 200, getTravelPhrases(url.searchParams.get("destination") || ""));
    }
    if (pathname === "/api/v32/podcast" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await generatePodcastScript(b.topic, loadStore()));
    }
    if (pathname === "/api/v32/wellbeing" && req.method === "GET") {
      return sendJson(res, 200, getWellbeingReport(loadStore()));
    }
    if (pathname === "/api/v32/p2p-lan" && req.method === "GET") {
      return sendJson(res, 200, getP2PLanInfo());
    }
    if (pathname === "/api/v32/fact-check" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await compareNewsFactCheck(b.headline, loadStore()));
    }
    // --- GROOT v4.0 AI & Life Routes ---
    if (pathname === "/api/v4/goals" && req.method === "POST") {
      const b = await readBody(req);
      const s = loadStore();
      if (b.action === "add") addGoal(s, b.title, b.deadline);
      else if (b.action === "toggle") toggleGoalTask(s, b.goalId, b.taskId);
      else if (b.action === "breakdown") await breakdownGoalWithAI(s, b.goalId);
      else if (b.action === "delete") { s.goals = (s.goals || []).filter((g) => g.id !== b.id); saveStore(s); }
      return sendJson(res, 200, { ok: true, state: await publicState(loadStore()) });
    }
    if (pathname === "/api/v4/decisions" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      addDecision(s, b.title, b.pros, b.cons, b.reviewDate);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/subscriptions" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "delete") { s.subscriptions = (s.subscriptions || []).filter((x) => x.id !== b.id); saveStore(s); }
      else addSubscription(s, b.name, b.amount, b.billingCycle, b.nextDate);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/budget" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit")) || 20000;
      return sendJson(res, 200, getBudgetSummary(loadStore(), limit));
    }
    if (pathname === "/api/v4/clients" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      addClientProject(s, b.client, b.project, b.amount, b.deadline);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/workouts" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      logWorkout(s, b.exercise, b.sets, b.reps, b.weightKg);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/moods" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      logMood(s, b.mood, b.note);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/prompts" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "compare") return sendJson(res, 200, await comparePromptAB(b.prompt, s));
      savePromptTemplate(s, b.title, b.template);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/vault-scan" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, scanFolderForSecrets(b.folderPath || process.cwd()));
    }
    if (pathname === "/api/v4/check-url" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, checkUrlSafety(b.url || ""));
    }
    if (pathname === "/api/v4/downloads/organize" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, b.execute ? executeOrganizeDownloads() : previewOrganizeDownloads());
    }
    if (pathname === "/api/v4/benchmark-ollama" && req.method === "POST") {
      return sendJson(res, 200, await benchmarkOllama());
    }
    // --- GROOT v4.0 DevTools, Study & Security Routes ---
    if (pathname === "/api/v4/srs" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "review") reviewSrsCard(s, b.cardId, b.rating);
      else addSrsCard(s, b.q, b.a, b.deck || "General");
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/resume-ats" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await scoreResumeATS(b.resumeText, b.jobDesc, loadStore()));
    }
    if (pathname === "/api/v4/interview" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "evaluate") return sendJson(res, 200, await evaluateInterviewAnswer(b.question, b.answer, s));
      return sendJson(res, 200, await generateInterviewQuestion(b.role, b.type, s));
    }
    if (pathname === "/api/v4/pattern" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await buildDevPattern(b.kind, b.description, loadStore()));
    }
    if (pathname === "/api/v4/git-review" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await reviewLocalGitDiff(b.repoPath || process.cwd(), loadStore()));
    }
    if (pathname === "/api/v4/api-playground" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await runApiPlaygroundRequest(b.method, b.url, b.headers, b.body));
    }
    if (pathname === "/api/v4/downloads/scan" && req.method === "GET") {
      return sendJson(res, 200, scanRecentDownloads());
    }
    if (pathname === "/api/v4/lan-devices" && req.method === "GET") {
      return sendJson(res, 200, await listLanDevices());
    }
    if (pathname === "/api/v4/auto-readme" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await generateRepoReadme(b.folderPath || process.cwd(), loadStore()));
    }
    if (pathname === "/api/v4/reading-queue" && req.method === "POST") {
      const b = await readBody(req); const s = loadStore();
      if (b.action === "summarize") return sendJson(res, 200, await summarizeReadingQueue(s));
      addToReadingQueue(s, b.title, b.url, b.notes);
      return sendJson(res, 200, { ok: true, state: await publicState(s) });
    }
    if (pathname === "/api/v4/morning-radio" && req.method === "GET") {
      return sendJson(res, 200, await buildMorningRadioScript(loadStore()));
    }
    if (pathname === "/api/v4/mini-app" && req.method === "POST") {
      const b = await readBody(req);
      return sendJson(res, 200, await generateMiniAppHtml(b.description, loadStore()));
    }
    if (pathname === "/api/integrations" && req.method === "GET") {
      const voiceAdv = await getAdvancedVoiceStatus();
      return sendJson(res, 200, {
        smartHome: getSmartHomeStatus(),
        supabase: getSupabaseStatus(),
        googleOAuth: getGoogleOAuthStatus(),
        playwright: getPlaywrightStatus(),
        websocket: { path: "/ws", clients: getWsClientCount() },
        voiceAdvanced: voiceAdv,
        electronWrapper: "groot/electron/main.js (run: cd electron && npm install && npm start)",
      });
    }
    if (pathname === "/api/smarthome" && req.method === "POST") {
      const body = await readBody(req);
      const out = await callHomeAssistant(body.domain, body.service, body.entityId, body.data || {});
      return sendJson(res, 200, out);
    }
    if (pathname === "/api/pilot/click" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, await pilotClickButton(body.name));
    }
    if (pathname === "/api/pilot/type" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, await pilotTypeText(body.text));
    }
    if (pathname === "/api/pilot/scroll" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, await pilotScroll(body.direction, body.steps));
    }
    // --- GROOT v3.0 Studio Endpoints ---
    if (pathname === "/api/debate" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, await runDualDebate(body.topic, loadStore()));
    }
    if (pathname === "/api/skills/generate" && req.method === "POST") {
      const body = await readBody(req);
      const resSkill = await generateSkillFile(body.description, loadStore());
      SKILLS = await loadSkills();
      return sendJson(res, 200, { ok: true, ...resSkill, totalSkills: SKILLS.length });
    }
    if (pathname === "/api/backup/encrypted" && req.method === "POST") {
      const body = await readBody(req);
      const enc = encryptBackup(loadStore(), body.password);
      return sendJson(res, 200, enc);
    }
    if (pathname === "/api/backup/restore" && req.method === "POST") {
      const body = await readBody(req);
      const restored = decryptBackup(body.bundle, body.password);
      saveStore({ ...loadStore(), ...restored });
      return sendJson(res, 200, { ok: true, state: await publicState(loadStore()) });
    }
    if (pathname === "/api/update-check" && req.method === "GET") {
      return sendJson(res, 200, await checkForUpdates());
    }
    if (pathname === "/api/github/status" && req.method === "GET") {
      const repo = url.searchParams.get("repo") || "Alok1300/GROOT";
      return sendJson(res, 200, await getGithubRepoInfo(repo));
    }
    if (pathname === "/api/feeds" && req.method === "GET") {
      const topic = url.searchParams.get("topic") || "artificial intelligence";
      return sendJson(res, 200, { items: await fetchTechFeeds(topic) });
    }
    if (pathname === "/api/flashcards" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, { cards: await generateFlashcards(body.topic, loadStore()) });
    }
    if (pathname === "/api/trip-plan" && req.method === "POST") {
      const body = await readBody(req);
      const out = await generateTripPlan(body.destination, body.days, body.budget, loadStore());
      return sendJson(res, 200, { ...out, state: await publicState(loadStore()) });
    }
    if (pathname === "/api/diagram" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, { svg: await generateSvgDiagram(body.topic, loadStore()) });
    }
    if (pathname === "/api/shell" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, await runSafeShellPreview(body.cmd));
    }
    if (pathname === "/api/personas" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      store.customPersonas = store.customPersonas || [];
      if (body.action === "add" && body.name && body.prompt) {
        store.customPersonas.push({ id: uid(), name: String(body.name).slice(0, 30), prompt: String(body.prompt).slice(0, 400) });
      } else if (body.action === "delete" && body.id) {
        store.customPersonas = store.customPersonas.filter((p) => p.id !== body.id);
      }
      saveStore(store);
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }
    if (pathname === "/api/clipboard/action" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const map = {
        explain: "Explain this clearly in simple terms:",
        summarize: "Summarize this in 3 concise bullets:",
        translate: "Translate this to natural Hindi/Hinglish:",
        fix: "Fix grammar and polish tone:",
      };
      const prompt = `${map[body.action] || "Analyze this:"}\n\n${body.text || ""}`;
      const out = await quickGenerate(prompt, store);
      return sendJson(res, 200, { result: out.text });
    }
    if (pathname === "/api/run-js" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, runSafeJs(body.code || ""));
    }
    if (pathname === "/api/ticker" && req.method === "GET") {
      return sendJson(res, 200, await getMarketTicker());
    }
    if (pathname === "/api/wrapup" && req.method === "GET") {
      return sendJson(res, 200, { reply: buildDailyWrapUp(loadStore()) });
    }
    if (pathname === "/api/skills" && req.method === "GET") {
      SKILLS = await loadSkills();
      return sendJson(res, 200, { skills: SKILLS.map((s) => ({ name: s.name, description: s.description, file: s.file })) });
    }
    if (pathname === "/api/backup" && req.method === "GET") {
      const data = loadStore();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="groot-backup.json"' });
      return res.end(JSON.stringify(data, null, 2));
    }
    if (pathname === "/api/backup/import" && req.method === "POST") {
      const body = await readBody(req);
      if (!body || typeof body !== "object") return sendJson(res, 400, { error: "Invalid backup JSON" });
      saveStore({ ...loadStore(), ...body });
      return sendJson(res, 200, { ok: true, state: await publicState(loadStore()) });
    }
    if (pathname === "/api/threads" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      syncActiveThread(store);
      if (body.action === "new") {
        const id = uid();
        store.threads.push({ id, title: String(body.title || `Chat ${store.threads.length + 1}`).slice(0, 30), history: [], createdAt: new Date().toISOString() });
        store.activeThreadId = id;
        store.history = [];
      } else if (body.action === "switch" && body.id) {
        const t = store.threads.find((x) => x.id === body.id);
        if (t) { store.activeThreadId = t.id; store.history = t.history || []; }
      } else if (body.action === "delete" && body.id && store.threads.length > 1) {
        store.threads = store.threads.filter((x) => x.id !== body.id);
        if (store.activeThreadId === body.id) {
          store.activeThreadId = store.threads[0].id;
          store.history = store.threads[0].history || [];
        }
      }
      saveStore(store);
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }
    if (pathname === "/api/shutdown" && req.method === "POST") {
      stopTelegramBridge();
      sendJson(res, 200, { ok: true, message: "GROOT is shutting down." });
      console.log("\n  [GROOT] Shutdown requested via HUD Power button. Goodbye!\n");
      setTimeout(() => {
        server.close(() => process.exit(0));
        process.exit(0);
      }, 300);
      return;
    }
    if (pathname === "/api/metrics" && req.method === "GET") {
      return sendJson(res, 200, await getFastMetrics());
    }
    if (pathname === "/api/terminal" && req.method === "POST") {
      const body = await readBody(req);
      const cmd = String(body.cmd || "").trim().toLowerCase();
      const m = await getFastMetrics();
      let out = "";
      if (cmd === "help") out = "Commands: help, status, sysinfo, processes, battery, date, uptime, whoami, ip, clear";
      else if (cmd === "status") out = `CPU ${m.cpu}% | RAM ${m.ram}% (${m.ramUsedGb}/${m.ramTotalGb} GB) | DISK ${m.disk}% | BAT ${m.battery.available ? m.battery.percent + "%" : "AC"}`;
      else if (cmd === "sysinfo") out = `Host: ${m.hostname}\nOS: ${m.platform}\nCPU: ${m.cores} cores (${m.cpu}%)\nRAM: ${m.ramUsedGb}/${m.ramTotalGb} GB\nDisk C: ${m.diskUsedGb}/${m.diskTotalGb} GB\nUptime: ${m.uptimeHrs} hrs`;
      else if (cmd === "processes") out = m.processes.map((p) => `${p.Name.padEnd(20)} ${p.RAM} MB`).join("\n");
      else if (cmd === "battery") out = m.battery.message || "AC power (no battery)";
      else if (cmd === "date") out = new Date().toString();
      else if (cmd === "uptime") out = `${m.uptimeHrs} hours`;
      else if (cmd === "whoami") out = `${os.userInfo().username}@${m.hostname}`;
      else if (cmd === "ip") {
        const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal);
        out = nets.map((n) => n.address).join(", ") || "127.0.0.1";
      } else {
        out = `Unknown command "${cmd}". Type "help" for available commands.`;
      }
      return sendJson(res, 200, { output: out });
    }
    if (pathname === "/api/state" && req.method === "GET") {
      return sendJson(res, 200, await publicState(loadStore()));
    }

    // --- Bring-Your-Own-Key Setup Wizard (for anyone cloning/downloading GROOT!) ---
    if (pathname === "/api/setup" && req.method === "POST") {
      const body = await readBody(req);
      const envUpdates = {};
      if (typeof body.geminiApiKey === "string" && body.geminiApiKey.trim()) envUpdates.GEMINI_API_KEY = body.geminiApiKey.trim();
      if (typeof body.groqApiKey === "string") envUpdates.GROQ_API_KEY = body.groqApiKey.trim();
      if (typeof body.openrouterApiKey === "string") envUpdates.OPENROUTER_API_KEY = body.openrouterApiKey.trim();
      if (typeof body.openaiApiKey === "string") envUpdates.OPENAI_API_KEY = body.openaiApiKey.trim();
      if (typeof body.telegramBotToken === "string") envUpdates.TELEGRAM_BOT_TOKEN = body.telegramBotToken.trim();
      if (typeof body.telegramChatId === "string") envUpdates.TELEGRAM_CHAT_ID = body.telegramChatId.trim();
      if (typeof body.gmailAddress === "string") envUpdates.GMAIL_ADDRESS = body.gmailAddress.trim();
      if (typeof body.gmailAppPassword === "string") envUpdates.GMAIL_APP_PASSWORD = body.gmailAppPassword.trim();
      if (Object.keys(envUpdates).length) updateEnvFile(envUpdates);
      if (envUpdates.TELEGRAM_BOT_TOKEN || envUpdates.TELEGRAM_CHAT_ID) maybeStartTelegram();

      const store = loadStore();
      store.settings = {
        ...store.settings,
        ...(typeof body.userName === "string" ? { userName: body.userName.slice(0, 40) } : {}),
        ...(typeof body.city === "string" ? { city: body.city.slice(0, 50) } : {}),
        ...(typeof body.language === "string" ? { language: body.language } : {}),
        ...(typeof body.persona === "string" ? { persona: body.persona } : {}),
        ...(typeof body.offlineMode === "boolean" ? { offlineMode: body.offlineMode } : {}),
        setupCompleted: true,
      };
      saveStore(store);
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }

    // --- Standard Chat ---
    if (pathname === "/api/chat" && req.method === "POST") {
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "Message is required." });
      const store = loadStore();
      const out = await handleChatCore(message, store);
      recordTurn(store, message, out.reply, out.model, out.toolsUsed);
      return sendJson(res, 200, { ...out, state: await publicState(store) });
    }

    // --- #7 Streaming Chat (SSE) ---
    if (pathname === "/api/chat/stream" && req.method === "POST") {
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "Message is required." });

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      const emit = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      try {
        const store = loadStore();
        const out = await handleChatCore(message, store, (chunk) => emit("chunk", { text: chunk }));
        if (!body.stealth) {
          recordTurn(store, message, out.reply, out.model, out.toolsUsed);
        }
        emit("done", { ...out, stealth: Boolean(body.stealth), state: await publicState(store) });
      } catch (err) {
        emit("error", { error: err.message });
      }
      res.end();
      return;
    }

    // --- Confirmation Gate ---
    if (pathname === "/api/confirm" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      if (!store.pendingAction) return sendJson(res, 200, { reply: "Nothing pending.", state: await publicState(store) });
      const pending = store.pendingAction;
      store.pendingAction = null;
      saveStore(store);
      const reply = body.approve ? await executePendingAction(pending, store) : `Cancelled: ${pending.summary}.`;
      store.history.push({ id: uid(), role: "assistant", text: reply, time: new Date().toISOString(), meta: body.approve ? "confirmed" : "cancelled" });
      saveStore(store);
      return sendJson(res, 200, { reply, state: await publicState(store) });
    }

    // --- #5 Screen & Webcam Vision ---
    if (pathname === "/api/vision" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      let img = body.imageBase64;
      if (body.mode === "screen") img = await captureScreenshotBase64();
      const q = String(body.question || "What do you see here? Be concise and helpful.");
      const out = await analyzeImageWithGemini(img, body.mimeType || "image/jpeg", q, store);
      recordTurn(store, body.mode === "screen" ? `[Screen] ${q}` : `[Camera] ${q}`, out.text, out.model);
      return sendJson(res, 200, { reply: out.text, model: out.model, state: await publicState(store) });
    }

    // --- #13 Gemini Natural Voice TTS ---
    if (pathname === "/api/tts" && req.method === "POST") {
      const body = await readBody(req);
      const audio = await synthesizeSpeechWithGemini(body.text || "", body.voiceName || "Kore");
      return sendJson(res, 200, audio);
    }

    // --- #1 Morning Brief ---
    if (pathname === "/api/brief" && req.method === "GET") {
      const store = loadStore();
      const r = await runTool("morning_brief", {}, store);
      return sendJson(res, 200, { reply: r.message, state: await publicState(store) });
    }

    // --- #2 Routines ---
    if (pathname === "/api/routines" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      if (body.action === "run") {
        const r = await runRoutineByName(body.name || body.id, store);
        recordTurn(store, `Run routine: ${body.name || body.id}`, r.message, "routine");
        return sendJson(res, 200, { reply: r.message, state: await publicState(store) });
      }
      if (body.action === "add") {
        store.routines.push({
          id: uid(),
          name: String(body.name || "Custom Routine").slice(0, 40),
          trigger: String(body.trigger || body.name || "custom").toLowerCase().trim(),
          actions: Array.isArray(body.actions) ? body.actions : [],
          description: String(body.description || ""),
        });
        saveStore(store);
        return sendJson(res, 200, { ok: true, state: await publicState(store) });
      }
      if (body.action === "delete") {
        store.routines = store.routines.filter((r) => r.id !== body.id);
        saveStore(store);
        return sendJson(res, 200, { ok: true, state: await publicState(store) });
      }
      return sendJson(res, 400, { error: "Unknown routine action" });
    }

    // --- #3 Timers ---
    if (pathname === "/api/timers" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const r = await runTool("start_timer", { minutes: body.minutes, seconds: body.seconds, label: body.label }, store);
      return sendJson(res, 200, { reply: r.message, state: await publicState(store) });
    }
    if (pathname === "/api/timers" && req.method === "DELETE") {
      const id = url.searchParams.get("id");
      const store = loadStore();
      store.timers = store.timers.filter((t) => t.id !== id);
      saveStore(store);
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }

    // --- #12 Local Docs RAG ---
    if (pathname === "/api/docs/search" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, { result: searchLocalDocs(body.query || "") });
    }

    // --- #17 Habits ---
    if (pathname === "/api/habits" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      if (body.action === "add" && body.name) {
        store.habits.unshift({ id: uid(), name: String(body.name).slice(0, 50), streak: 0, lastDoneDate: null, history: [] });
        saveStore(store);
      } else if (body.action === "toggle" && body.id) {
        toggleHabitToday(store, body.id);
      } else if (body.action === "delete" && body.id) {
        store.habits = store.habits.filter((h) => h.id !== body.id);
        saveStore(store);
      }
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }

    // --- #18 Expenses + CSV Export ---
    if (pathname === "/api/expenses" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      if (body.action === "delete") {
        store.expenses = store.expenses.filter((e) => e.id !== body.id);
        saveStore(store);
      } else {
        await runTool("log_expense", body, store);
      }
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }
    if (pathname === "/api/expenses/csv" && req.method === "GET") {
      const csv = expensesToCsv(loadStore().expenses);
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="groot-expenses.csv"',
      });
      return res.end(csv);
    }

    // --- #18 Notes ---
    if (pathname === "/api/notes" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      if (body.action === "delete") {
        store.notes = store.notes.filter((n) => n.id !== body.id);
        saveStore(store);
      } else {
        await runTool("add_note", body, store);
      }
      return sendJson(res, 200, { ok: true, state: await publicState(store) });
    }

    // --- #19 Clipboard ---
    if (pathname === "/api/clipboard/snapshot" && req.method === "POST") {
      const store = loadStore();
      const item = await captureClipboardSnapshot(store);
      return sendJson(res, 200, { ok: true, item, state: await publicState(store) });
    }

    // --- #20 Email / Message Writer ---
    if (pathname === "/api/writer" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const prompt = `Rewrite/draft a ${body.tone || "polite and concise"} message based on this request:\n\n${body.text || ""}`;
      const out = await quickGenerate(prompt, store);
      return sendJson(res, 200, { draft: out.text, model: out.model });
    }

    // --- #25 Voice Journal / Brain Dump ---
    if (pathname === "/api/journal" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const raw = String(body.text || "").trim();
      if (!raw) return sendJson(res, 400, { error: "Journal text required." });
      let summary = raw;
      let tasks = [];
      if (!store.settings?.offlineMode && getApiKey()) {
        try {
          const out = await quickGenerate(
            `Turn this spoken brain dump into concise bullet points. Then list any action items prefixed with "TASK: ".\n\n${raw}`,
            store
          );
          summary = out.text;
          tasks = out.text.split("\n").filter((l) => /^TASK:/i.test(l.trim())).map((l) => l.replace(/^TASK:\s*/i, "").trim());
        } catch {}
      }
      const entry = { id: uid(), raw: redact(raw), summary, tasks, createdAt: new Date().toISOString() };
      store.journal.unshift(entry);
      for (const t of tasks.slice(0, 5)) {
        store.reminders.unshift({ id: uid(), text: t, when: "From brain dump", dueAt: null, done: false, fired: false, createdAt: new Date().toISOString() });
      }
      saveStore(store);
      return sendJson(res, 200, { ok: true, entry, state: await publicState(store) });
    }

    // --- #23 System Inspector & #11 Pilot ---
    if (pathname === "/api/inspector" && req.method === "GET") {
      const [processes, startup, battery] = await Promise.all([getTopProcesses(), getStartupApps(), getBatteryInfo()]);
      return sendJson(res, 200, { processes, startup, battery });
    }
    if (pathname === "/api/pilot" && req.method === "GET") {
      return sendJson(res, 200, await inspectActiveWindowButtons());
    }

    // --- #26 Proactive Alerts ---
    if (pathname === "/api/alerts" && req.method === "GET") {
      return sendJson(res, 200, { alerts: await getProactiveAlerts(loadStore()) });
    }

    // --- #27 Windows Auto-Start ---
    if (pathname === "/api/autostart" && req.method === "POST") {
      const body = await readBody(req);
      const result = setAutoStart(Boolean(body.enable));
      return sendJson(res, 200, { ...result, state: await publicState(loadStore()) });
    }

    // --- #29 Memory & Reminders ---
    if (pathname === "/api/memories" && req.method === "DELETE") {
      const id = url.searchParams.get("id");
      const store = loadStore();
      store.memories = store.memories.filter((m) => m.id !== id);
      saveStore(store);
      return sendJson(res, 200, { ok: true, memories: store.memories });
    }
    if (pathname === "/api/memories/consolidate" && req.method === "POST") {
      const store = loadStore();
      const resInfo = consolidateMemoriesSimple(store);
      return sendJson(res, 200, { ok: true, ...resInfo, state: await publicState(store) });
    }
    if (pathname === "/api/reminders" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const item = store.reminders.find((r) => r.id === body.id);
      if (item) { item.done = !item.done; saveStore(store); }
      return sendJson(res, 200, { ok: true, reminders: store.reminders });
    }

    // --- Settings & History ---
    if (pathname === "/api/settings" && req.method === "POST") {
      const body = await readBody(req);
      const store = loadStore();
      const allowed = ["userName", "city", "provider", "model", "ollamaModel", "offlineMode", "theme", "language", "persona", "wakePhrase", "voiceEnabled", "voiceName", "voiceProfile", "chimePack", "ttsProvider", "wakeWordEnabled", "proactiveAlerts", "healthReminders", "clipboardWatch"];
      for (const k of allowed) {
        if (k in body) store.settings[k] = body[k];
      }
      saveStore(store);
      return sendJson(res, 200, { ok: true, settings: store.settings, state: await publicState(store) });
    }
    if (pathname === "/api/history" && req.method === "DELETE") {
      const store = loadStore();
      store.history = [];
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    // --- Static Files (Minimal UI default + /hud Orbital Hologram + /handsfree voice mode!) ---
    const mapped = pathname === "/" || pathname === "/minimal" ? "minimal.html" : pathname === "/hud" ? "hud.html" : pathname === "/handsfree" ? "handsfree.html" : pathname;
    let filePath = path.normalize(path.join(PUBLIC_DIR, mapped));
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, "index.html");
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error("[GROOT ERROR]", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

attachWebSocketServer(server);
server.on("close", () => stopTelegramBridge());

server.listen(PORT, HOST, () => {
  console.log(`\n  GROOT v3.4.0 Personal AI Assistant is online`);
  console.log(`  Orbital HUD: http://${HOST}:${PORT}/hud`);
  console.log(`  Minimal UI:  http://${HOST}:${PORT}`);
  console.log(`  Hands-Free:  http://${HOST}:${PORT}/handsfree`);
  console.log(`  WS Sync:   ws://${HOST}:${PORT}/ws`);
  console.log(`  Cloud AI:  ${getApiKey() ? "Gemini key configured" : "Not set (use Setup Wizard or Ollama offline)"}`);
  console.log(`  Privacy:   Bound to ${HOST} only\n`);
});
