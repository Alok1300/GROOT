// Feature implementations covering GROOT points #1, #2, #3, #4, #6, #11, #12, #16-#19, #21-#24, #26-#27
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { redact } from "./safety.mjs";
import { logAction, saveStore, todayKey, uid } from "./storage.mjs";

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === "win32";
const SECRET_FILENAME = /(\.env|\.pem|\.key|\.pfx|\.p12|id_rsa|password|secret|credential|wallet|recovery)/i;

// --- #4 Safe File & Folder Search ---
export function searchUserFiles(query, maxResults = 15) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const home = os.homedir();
  const roots = ["Desktop", "Documents", "Downloads"].map((d) => path.join(home, d));
  const results = [];

  function walk(dir, depth) {
    if (depth > 3 || results.length >= maxResults) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= maxResults) return;
      if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
      if (SECRET_FILENAME.test(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.name.toLowerCase().includes(q)) {
        let size = 0;
        try {
          size = ent.isFile() ? fs.statSync(full).size : 0;
        } catch {}
        results.push({
          name: ent.name,
          path: full,
          isDir: ent.isDirectory(),
          sizeKB: Math.round(size / 1024),
        });
      }
      if (ent.isDirectory()) walk(full, depth + 1);
    }
  }

  for (const r of roots) {
    if (fs.existsSync(r)) walk(r, 0);
  }
  return results;
}

// --- #6 Smart System Controls (Battery, Brightness, Screenshot, Temp Cleanup) ---
export async function getBatteryInfo() {
  if (!IS_WIN) return { available: false, message: "Battery info is currently Windows-only." };
  try {
    const ps = "$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue; if ($b) { \"$($b.EstimatedChargeRemaining)|$($b.BatteryStatus)\" } else { 'NONE' }";
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    const val = stdout.trim();
    if (!val || val === "NONE") return { available: false, message: "No battery detected (desktop/AC)." };
    const [pct, status] = val.split("|");
    const charging = Number(status) === 2 || Number(status) === 6 || Number(status) === 7 || Number(status) === 8;
    return {
      available: true,
      percent: Number(pct),
      charging,
      message: `Battery is at ${pct}% (${charging ? "charging" : "on battery"}).`,
    };
  } catch (err) {
    return { available: false, message: `Could not read battery: ${err.message}` };
  }
}

export async function setBrightness(level) {
  if (!IS_WIN) return { ok: false, message: "Brightness control is Windows-only." };
  const pct = Math.max(5, Math.min(100, Math.round(Number(level))));
  if (Number.isNaN(pct)) return { ok: false, message: "Provide a brightness level between 5 and 100." };
  try {
    const ps = `(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, ${pct})`;
    await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    return { ok: true, message: `Screen brightness set to ${pct}%.` };
  } catch (err) {
    return { ok: false, message: `Could not adjust brightness on this display: ${err.message}` };
  }
}

export async function captureScreenshotBase64() {
  if (!IS_WIN) throw new Error("Server screenshot capture is Windows-only. Use browser screen share on other OSes.");
  const ps = [
    "Add-Type -AssemblyName System.Windows.Forms,System.Drawing",
    "$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds",
    "$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)",
    "$g = [System.Drawing.Graphics]::FromImage($bmp)",
    "$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)",
    "$ms = New-Object System.IO.MemoryStream",
    "$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)",
    "$g.Dispose(); $bmp.Dispose()",
    "[Convert]::ToBase64String($ms.ToArray())",
  ].join("; ");
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-Command", ps],
    { windowsHide: true, maxBuffer: 15 * 1024 * 1024 }
  );
  return stdout.trim();
}

export async function getTempFolderSizeMB() {
  const dir = os.tmpdir();
  let bytes = 0;
  let count = 0;
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      try {
        bytes += fs.statSync(path.join(dir, ent.name)).size;
        count++;
      } catch {}
    }
  } catch {}
  return { dir, count, mb: (bytes / (1024 * 1024)).toFixed(1) };
}

export function cleanTempFilesSafe() {
  const dir = os.tmpdir();
  let removed = 0;
  let failed = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isFile()) continue;
    try {
      fs.unlinkSync(path.join(dir, ent.name));
      removed++;
    } catch {
      failed++;
    }
  }
  return `Cleaned ${removed} temporary file(s) (${failed} in-use skipped).`;
}

// --- #11 Pilot Mode (Windows UI Automation Inspector — safe read-only list) ---
export async function inspectActiveWindowButtons() {
  if (!IS_WIN) return { ok: false, message: "Pilot UI inspection is Windows-only." };
  try {
    const ps = [
      "Add-Type -AssemblyName UIAutomationClient",
      "$root = [System.Windows.Automation.AutomationElement]::FocusedElement",
      "$win = $root",
      "while ($win -and $win.Current.ControlType.ProgrammaticName -ne 'ControlType.Window') { $p = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($win); if ($p -eq [System.Windows.Automation.AutomationElement]::RootElement -or -not $p) { break }; $win = $p }",
      "if (-not $win) { 'No active window found'; exit }",
      "$btns = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)))",
      "$names = @(); foreach ($b in $btns) { if ($b.Current.Name) { $names += $b.Current.Name }; if ($names.Count -ge 25) { break } }",
      "\"Window: $($win.Current.Name)`nButtons: $($names -join ', ')\"",
    ].join("; ");
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 8000 });
    return { ok: true, message: redact(stdout.trim() || "No clickable button names exposed by this window.") };
  } catch (err) {
    return { ok: false, message: `Pilot inspection error: ${err.message}` };
  }
}

// --- #12 Local Docs RAG Memory (100% Offline!) ---
export function getDocsDir() {
  const dir = path.resolve(process.cwd(), "docs");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function listLocalDocs() {
  const dir = getDocsDir();
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(txt|md|json|csv|log)$/i.test(e.name) && !SECRET_FILENAME.test(e.name))
    .map((e) => {
      const full = path.join(dir, e.name);
      const st = fs.statSync(full);
      return { name: e.name, sizeKB: Math.max(1, Math.round(st.size / 1024)), updatedAt: st.mtime.toISOString() };
    });
}

export function searchLocalDocs(query, maxChunks = 4) {
  const dir = getDocsDir();
  const terms = String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (!terms.length) {
    const docs = listLocalDocs();
    return docs.length
      ? `Indexed local docs in groot/docs/: ${docs.map((d) => d.name).join(", ")}`
      : "No documents found in groot/docs/ yet.";
  }
  const scored = [];
  for (const doc of listLocalDocs()) {
    const content = fs.readFileSync(path.join(dir, doc.name), "utf8");
    const chunks = content.split(/\n\s*\n/).filter((c) => c.trim());
    for (const chunk of chunks) {
      const lower = chunk.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score += 1;
      }
      if (score > 0) scored.push({ doc: doc.name, score, text: redact(chunk.trim().slice(0, 500)) });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, maxChunks);
  if (!top.length) return `No matching sections found in local docs for "${query}".`;
  return top.map((c) => `[${c.doc}] ${c.text}`).join("\n\n");
}

// --- #21 Live Web Page Reader ---
export async function fetchAndExtractWebPage(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  const parsed = new URL(u);
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http/https URLs supported.");
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname)) {
    throw new Error("Blocked local/private network URL for safety.");
  }
  const res = await fetch(parsed.href, {
    headers: { "User-Agent": "GROOT-Assistant/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching URL`);
  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : parsed.hostname;
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);
  return { url: parsed.href, title, text: redact(text) };
}

// --- #22 App Usage Tracker (samples active window name on Windows) ---
export async function sampleActiveApp(store) {
  if (!IS_WIN) return null;
  try {
    const ps = "(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Sort-Object CPU -Descending | Select-Object -First 1 -ExpandProperty ProcessName)";
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 4000 });
    const app = stdout.trim();
    if (!app) return null;
    const day = todayKey();
    store.appUsage[day] = store.appUsage[day] || {};
    store.appUsage[day][app] = (store.appUsage[day][app] || 0) + 60;
    saveStore(store);
    return app;
  } catch {
    return null;
  }
}

// --- #23 Startup Apps & Top Processes Inspector ---
export async function getTopProcesses() {
  if (!IS_WIN) return "Process inspector is currently Windows-only.";
  try {
    const ps = "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 Name, @{N='RAM_MB';E={[math]::Round($_.WorkingSet64/1MB,1)}}, @{N='CPU_s';E={[math]::Round($_.CPU,1)}} | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 6000 });
    const list = JSON.parse(stdout.trim() || "[]");
    const arr = Array.isArray(list) ? list : [list];
    return arr.map((p, i) => `${i + 1}. ${p.Name} — ${p.RAM_MB} MB RAM, ${p.CPU_s}s CPU`).join("\n");
  } catch (err) {
    return `Could not list processes: ${err.message}`;
  }
}

export async function getStartupApps() {
  if (!IS_WIN) return "Startup inspector is currently Windows-only.";
  try {
    const ps = "Get-CimInstance Win32_StartupCommand | Select-Object -First 15 Name, Location | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 6000 });
    const list = JSON.parse(stdout.trim() || "[]");
    const arr = Array.isArray(list) ? list : [list];
    return arr.length
      ? arr.map((s, i) => `${i + 1}. ${s.Name}`).join("\n")
      : "No startup apps reported.";
  } catch (err) {
    return `Could not read startup apps: ${err.message}`;
  }
}

// --- #24 Safe Math & Unit Conversion Sandbox (restricted node:vm) ---
export function safeEvaluateMath(expression) {
  const expr = String(expression || "").trim();
  if (!expr || expr.length > 160) throw new Error("Expression too long or empty.");
  if (!/^[0-9+\-*/%^().,\sA-Za-z]+$/.test(expr)) {
    throw new Error("Only math expressions and Math.* functions are allowed.");
  }
  const normalized = expr.replace(/\^/g, "**");
  const sandbox = {
    Math,
    round: Math.round,
    sqrt: Math.sqrt,
    abs: Math.abs,
    pow: Math.pow,
    min: Math.min,
    max: Math.max,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    log: Math.log,
    pi: Math.PI,
    e: Math.E,
    result: null,
  };
  vm.createContext(sandbox);
  const out = vm.runInContext(`(${normalized})`, sandbox, { timeout: 250 });
  if (typeof out === "function" || typeof out === "object") {
    throw new Error("Expression must evaluate to a number or string.");
  }
  return String(out);
}

// --- #17 Habit Check-in ---
export function toggleHabitToday(store, idOrName) {
  const q = String(idOrName || "").trim().toLowerCase();
  const today = todayKey();
  const habit = store.habits.find((h) => h.id === idOrName || h.name.toLowerCase().includes(q));
  if (!habit) return null;
  habit.history = Array.isArray(habit.history) ? habit.history : [];
  if (habit.lastDoneDate === today) {
    habit.history = habit.history.filter((d) => d !== today);
    habit.streak = Math.max(0, (habit.streak || 1) - 1);
    habit.lastDoneDate = habit.history[habit.history.length - 1] || null;
  } else {
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    habit.streak = habit.lastDoneDate === yesterday ? (habit.streak || 0) + 1 : 1;
    habit.lastDoneDate = today;
    if (!habit.history.includes(today)) habit.history.push(today);
  }
  saveStore(store);
  return habit;
}

// --- #18 Expense CSV Export ---
export function expensesToCsv(expenses) {
  const rows = [["Date", "Category", "Amount", "Currency", "Note"]];
  for (const e of expenses) {
    rows.push([e.date, e.category, e.amount, e.currency || "INR", `"${String(e.note || "").replace(/"/g, '""')}"`]);
  }
  return rows.map((r) => r.join(",")).join("\n");
}

// --- #27 Auto-Start with Windows ---
function getStartupCmdPath() {
  return path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "GROOT.cmd");
}

export function getAutoStartStatus() {
  if (!IS_WIN) return { supported: false, enabled: false };
  const p = getStartupCmdPath();
  return { supported: true, enabled: fs.existsSync(p), path: p };
}

export function setAutoStart(enable) {
  if (!IS_WIN) return { ok: false, message: "Auto-start shortcut is Windows-only." };
  const p = getStartupCmdPath();
  if (enable) {
    const grootDir = process.cwd();
    const content = `@echo off\r\ncd /d "${grootDir}"\r\nstart "" /b node server.mjs\r\n`;
    fs.writeFileSync(p, content, "utf8");
    return { ok: true, enabled: true, message: "GROOT will now start automatically with Windows." };
  }
  if (fs.existsSync(p)) fs.unlinkSync(p);
  return { ok: true, enabled: false, message: "Disabled GROOT Windows auto-start." };
}

// --- #1 Morning Brief ---
export async function buildMorningBrief(store, weatherFn, newsFn) {
  const now = new Date().toLocaleString("en-IN", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const city = store.settings?.city || "Delhi";
  const parts = [`Good day ${store.settings?.userName || "Boss"}. It is ${now}.`];

  if (!store.settings?.offlineMode) {
    try {
      const w = await weatherFn(city);
      if (w?.message) parts.push(w.message);
    } catch {}
    try {
      const n = await newsFn("");
      if (n?.message) parts.push(n.message.split("\n").slice(0, 4).join(" | "));
    } catch {}
  } else {
    parts.push("(Offline mode — skipping live weather and news.)");
  }

  const activeRem = store.reminders.filter((r) => !r.done);
  parts.push(
    activeRem.length
      ? `You have ${activeRem.length} active reminder(s): ${activeRem.slice(0, 3).map((r) => r.text).join("; ")}.`
      : "You have no pending reminders."
  );

  const totalMem = (os.totalmem() / 1e9).toFixed(1);
  const usedPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
  const bat = await getBatteryInfo();
  parts.push(`PC RAM: ${usedPct}% of ${totalMem} GB.${bat.available ? ` ${bat.message}` : ""}`);

  logAction(store, "morning_brief", { city }, "Generated morning brief");
  return parts.join("\n\n");
}

// --- #29 Memory Consolidation (deduplicates & categorizes) ---
export function consolidateMemoriesSimple(store) {
  const seen = new Set();
  const kept = [];
  for (const m of store.memories) {
    const key = m.text.trim().toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    if (!m.category) {
      if (/\b(work|job|project|code|office|client)\b/i.test(m.text)) m.category = "Work";
      else if (/\b(like|prefer|love|hate|favorite|favourite|coffee|food|music)\b/i.test(m.text)) m.category = "Preferences";
      else if (/\b(live|city|park|address|home|place)\b/i.test(m.text)) m.category = "Places";
      else if (/\b(mom|dad|friend|brother|sister|wife|boss|team)\b/i.test(m.text)) m.category = "People";
      else m.category = "General";
    }
    kept.push(m);
  }
  const removed = store.memories.length - kept.length;
  store.memories = kept;
  saveStore(store);
  return { total: kept.length, removed };
}

// --- #19 Clipboard Snapshot ---
export async function captureClipboardSnapshot(store) {
  if (!IS_WIN) return null;
  try {
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard"], { windowsHide: true, timeout: 3000 });
    const text = redact(stdout.trim());
    if (!text || text.length < 2) return null;
    if (store.clipboard[0]?.text === text) return null;
    store.clipboard.unshift({ id: uid(), text: text.slice(0, 600), time: new Date().toISOString() });
    if (store.clipboard.length > 20) store.clipboard.length = 20;
    saveStore(store);
    return store.clipboard[0];
  } catch {
    return null;
  }
}

// --- #26 Proactive Check-ins ---
export async function getProactiveAlerts(store) {
  const alerts = [];
  const now = Date.now();
  let changed = false;

  // Check timers
  for (const t of store.timers) {
    if (!t.done && now >= t.endAt) {
      t.done = true;
      changed = true;
      alerts.push({ type: "timer", id: t.id, text: `Timer finished: ${t.label}` });
    }
  }
  // Check due reminders
  for (const r of store.reminders) {
    if (!r.done && !r.fired && r.dueAt && now >= new Date(r.dueAt).getTime()) {
      r.fired = true;
      changed = true;
      alerts.push({ type: "reminder", id: r.id, text: `Reminder: ${r.text}` });
    }
  }
  if (changed) saveStore(store);

  if (store.settings?.proactiveAlerts) {
    const bat = await getBatteryInfo();
    if (bat.available && !bat.charging && bat.percent <= 20) {
      alerts.push({ type: "battery", id: "bat-low", text: `Low battery (${bat.percent}%). Consider plugging in your charger.` });
    }
  }
  return alerts;
}
