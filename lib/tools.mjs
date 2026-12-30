// Complete GROOT tool suite (PC control, web, weather, news, routines, timers, files, RAG docs, trackers, math, Pilot, safety gates)
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { looksSecretText, redact } from "./safety.mjs";
import { logAction, saveStore, todayKey, uid } from "./storage.mjs";
import {
  buildMorningBrief,
  captureClipboardSnapshot,
  cleanTempFilesSafe,
  consolidateMemoriesSimple,
  fetchAndExtractWebPage,
  getBatteryInfo,
  getStartupApps,
  getTempFolderSizeMB,
  getTopProcesses,
  inspectActiveWindowButtons,
  safeEvaluateMath,
  searchLocalDocs,
  searchUserFiles,
  setBrightness,
  toggleHabitToday,
} from "./features.mjs";

const execFileAsync = promisify(execFile);

const APP_MAP = {
  chrome: { cmd: "cmd.exe", args: ["/c", "start", "", "chrome"] },
  "google chrome": { cmd: "cmd.exe", args: ["/c", "start", "", "chrome"] },
  edge: { cmd: "cmd.exe", args: ["/c", "start", "", "msedge"] },
  "microsoft edge": { cmd: "cmd.exe", args: ["/c", "start", "", "msedge"] },
  notepad: { cmd: "notepad.exe", args: [] },
  calculator: { cmd: "calc.exe", args: [] },
  calc: { cmd: "calc.exe", args: [] },
  explorer: { cmd: "explorer.exe", args: [] },
  "file explorer": { cmd: "explorer.exe", args: [] },
  files: { cmd: "explorer.exe", args: [] },
  downloads: { cmd: "explorer.exe", args: [os.homedir() + "\\Downloads"] },
  desktop: { cmd: "explorer.exe", args: [os.homedir() + "\\Desktop"] },
  documents: { cmd: "explorer.exe", args: [os.homedir() + "\\Documents"] },
  settings: { cmd: "cmd.exe", args: ["/c", "start", "", "ms-settings:"] },
  wifi: { cmd: "cmd.exe", args: ["/c", "start", "", "ms-settings:network-wifi"] },
  "wi-fi": { cmd: "cmd.exe", args: ["/c", "start", "", "ms-settings:network-wifi"] },
  bluetooth: { cmd: "cmd.exe", args: ["/c", "start", "", "ms-settings:bluetooth"] },
  paint: { cmd: "mspaint.exe", args: [] },
  "task manager": { cmd: "taskmgr.exe", args: [] },
  cmd: { cmd: "cmd.exe", args: ["/c", "start", "cmd"] },
  terminal: { cmd: "cmd.exe", args: ["/c", "start", "", "wt"] },
  powershell: { cmd: "cmd.exe", args: ["/c", "start", "", "powershell"] },
  "vs code": { cmd: "cmd.exe", args: ["/c", "start", "", "code"] },
  vscode: { cmd: "cmd.exe", args: ["/c", "start", "", "code"] },
  spotify: { cmd: "cmd.exe", args: ["/c", "start", "", "spotify:"] },
  whatsapp: { cmd: "cmd.exe", args: ["/c", "start", "", "whatsapp:"] },
  discord: { cmd: "cmd.exe", args: ["/c", "start", "", "discord:"] },
  youtube: { cmd: "cmd.exe", args: ["/c", "start", "", "https://www.youtube.com"] },
  gmail: { cmd: "cmd.exe", args: ["/c", "start", "", "https://mail.google.com"] },
  calendar: { cmd: "cmd.exe", args: ["/c", "start", "", "https://calendar.google.com"] },
  github: { cmd: "cmd.exe", args: ["/c", "start", "", "https://github.com"] },
};

const SAFE_DOMAINS = [
  "google.com", "youtube.com", "github.com", "wikipedia.org", "reddit.com",
  "x.com", "twitter.com", "linkedin.com", "gmail.com", "mail.google.com",
  "calendar.google.com", "docs.google.com", "drive.google.com", "chatgpt.com",
  "gemini.google.com", "spotify.com", "netflix.com", "amazon.com", "amazon.in",
  "stackoverflow.com",
];

const PROCESS_MAP = {
  chrome: "chrome.exe",
  edge: "msedge.exe",
  notepad: "notepad.exe",
  calculator: "CalculatorApp.exe",
  calc: "CalculatorApp.exe",
  spotify: "Spotify.exe",
  discord: "Discord.exe",
  "vs code": "Code.exe",
  vscode: "Code.exe",
  paint: "mspaint.exe",
};

export const TOOL_DECLARATIONS = [
  { name: "get_time", description: "Get current local date, time, and day.", parameters: { type: "OBJECT", properties: {} } },
  { name: "get_system_status", description: "Get PC status (CPU, RAM, uptime, battery).", parameters: { type: "OBJECT", properties: {} } },
  { name: "morning_brief", description: "Generate a full Morning Brief (date, weather, news, reminders, PC/battery).", parameters: { type: "OBJECT", properties: {} } },
  { name: "get_battery", description: "Get laptop battery percentage and charging status.", parameters: { type: "OBJECT", properties: {} } },
  { name: "set_brightness", description: "Set screen brightness (5-100%).", parameters: { type: "OBJECT", properties: { level: { type: "NUMBER" } }, required: ["level"] } },
  { name: "get_weather", description: "Get live weather for a city (Open-Meteo).", parameters: { type: "OBJECT", properties: { city: { type: "STRING" } }, required: ["city"] } },
  { name: "web_search", description: "Search the web using DuckDuckGo.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "read_webpage", description: "Fetch and extract readable text from a web URL to summarize it.", parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
  { name: "get_news", description: "Get latest news headlines for an optional topic.", parameters: { type: "OBJECT", properties: { topic: { type: "STRING" } } } },
  { name: "youtube_search", description: "Search and open YouTube for a video, song, or tutorial.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "search_local_docs", description: "Search local documents in groot/docs/ (RAG memory, works offline).", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "find_files", description: "Safely search files in Desktop, Documents, and Downloads (skips secret files).", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "remember", description: "Save a personal fact to local memory (refuses secrets).", parameters: { type: "OBJECT", properties: { fact: { type: "STRING" }, category: { type: "STRING" } }, required: ["fact"] } },
  { name: "recall_memories", description: "List or search saved memories.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } } } },
  { name: "forget_memory", description: "Delete a saved memory matching keyword or ID.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "consolidate_memories", description: "Categorize memories and remove duplicates.", parameters: { type: "OBJECT", properties: {} } },
  { name: "add_reminder", description: "Add a reminder (with optional minutes_from_now for alert).", parameters: { type: "OBJECT", properties: { text: { type: "STRING" }, when: { type: "STRING" }, minutes_from_now: { type: "NUMBER" } }, required: ["text"] } },
  { name: "list_reminders", description: "List active reminders.", parameters: { type: "OBJECT", properties: {} } },
  { name: "complete_reminder", description: "Mark a reminder done by keyword or ID.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "start_timer", description: "Start a real countdown timer with notification alert.", parameters: { type: "OBJECT", properties: { minutes: { type: "NUMBER" }, seconds: { type: "NUMBER" }, label: { type: "STRING" } } } },
  { name: "start_pomodoro", description: "Start a focus / Pomodoro session (default 25 minutes).", parameters: { type: "OBJECT", properties: { minutes: { type: "NUMBER" }, task: { type: "STRING" } } } },
  { name: "run_routine", description: "Run a saved routine/macro by name or trigger.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } }, required: ["name"] } },
  { name: "add_habit", description: "Add a daily habit to track.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } }, required: ["name"] } },
  { name: "log_habit", description: "Mark a daily habit completed for today.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } }, required: ["name"] } },
  { name: "log_expense", description: "Log an expense entry.", parameters: { type: "OBJECT", properties: { amount: { type: "NUMBER" }, category: { type: "STRING" }, note: { type: "STRING" }, currency: { type: "STRING" } }, required: ["amount"] } },
  { name: "list_expenses", description: "Get recent expenses and total spent.", parameters: { type: "OBJECT", properties: {} } },
  { name: "add_note", description: "Save a quick note.", parameters: { type: "OBJECT", properties: { title: { type: "STRING" }, text: { type: "STRING" } }, required: ["text"] } },
  { name: "calculate", description: "Safely evaluate math expressions and calculations.", parameters: { type: "OBJECT", properties: { expression: { type: "STRING" } }, required: ["expression"] } },
  { name: "get_top_processes", description: "List top RAM/CPU processes on Windows.", parameters: { type: "OBJECT", properties: {} } },
  { name: "get_startup_apps", description: "List Windows startup programs.", parameters: { type: "OBJECT", properties: {} } },
  { name: "clean_temp_files", description: "Request temporary file cleanup (asks confirmation first).", parameters: { type: "OBJECT", properties: {} } },
  { name: "pilot_inspect_window", description: "Read visible button names from the active Windows app (Pilot mode).", parameters: { type: "OBJECT", properties: {} } },
  { name: "open_app", description: "Open a Windows app or settings page (Chrome, Edge, Notepad, Calculator, Explorer, Downloads, Wi-Fi, Bluetooth, VS Code, Spotify, etc.).", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } }, required: ["name"] } },
  { name: "open_website", description: "Open a website URL (unknown domains require confirmation).", parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
  { name: "control_media", description: "Control volume or media playback (play_pause, next, previous, volume_up, volume_down, mute).", parameters: { type: "OBJECT", properties: { action: { type: "STRING" } }, required: ["action"] } },
  { name: "read_clipboard", description: "Read current Windows clipboard text (redacted).", parameters: { type: "OBJECT", properties: {} } },
  { name: "lock_pc", description: "Lock the Windows workstation.", parameters: { type: "OBJECT", properties: {} } },
  { name: "close_app", description: "Request closing a running app (asks confirmation).", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } }, required: ["name"] } },
  { name: "power_action", description: "Request sleep, restart, or shutdown (asks confirmation).", parameters: { type: "OBJECT", properties: { action: { type: "STRING" } }, required: ["action"] } },
];

async function sendMediaKey(vkCode) {
  const ps = `$wshell = New-Object -ComObject WScript.Shell; $wshell.SendKeys([char]${vkCode})`;
  await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
}

export async function runRoutineByName(name, store) {
  const q = String(name || "").trim().toLowerCase();
  const routine = store.routines.find(
    (r) => r.name.toLowerCase().includes(q) || r.trigger.toLowerCase().includes(q) || r.id === q
  );
  if (!routine) return { ok: false, message: `No routine found matching "${name}".` };
  const outputs = [`Running routine "${routine.name}":`];
  for (const act of routine.actions || []) {
    if (act === "morning_brief") outputs.push((await runTool("morning_brief", {}, store)).message);
    else if (act === "get_news") outputs.push((await runTool("get_news", {}, store)).message);
    else if (act === "mute_volume") outputs.push((await runTool("control_media", { action: "mute" }, store)).message);
    else if (act.startsWith("open_app:")) outputs.push((await runTool("open_app", { name: act.slice(9) }, store)).message);
    else if (act.startsWith("open_website:")) outputs.push((await runTool("open_website", { url: act.slice(13) }, store)).message);
    else if (act.startsWith("start_pomodoro:")) outputs.push((await runTool("start_pomodoro", { minutes: Number(act.slice(15)) || 25 }, store)).message);
    else if (act.startsWith("volume:")) outputs.push((await runTool("control_media", { action: act.slice(7) }, store)).message);
  }
  logAction(store, "run_routine", { name: routine.name }, `Ran ${routine.actions.length} step(s)`);
  return { ok: true, message: outputs.join("\n\n") };
}

// Fast 0.1s offline instant commands — work with ZERO internet or LLM!
export async function tryInstantCommand(text, store) {
  const t = String(text || "").trim().toLowerCase().replace(/^(?:hey |hi |ok |okay )?groot[,:\s]+/i, "");

  if (/^(what(?:'s| is) the )?(time|date|day)( is it)?\??$/.test(t)) {
    const r = await runTool("get_time", {}, store);
    return { text: r.message, tool: "get_time", instant: true };
  }
  if (/^(morning brief|daily brief|my brief)$/.test(t)) {
    const r = await runTool("morning_brief", {}, store);
    return { text: r.message, tool: "morning_brief", instant: true };
  }
  if (/^(battery|battery status|battery level|how much battery)$/.test(t)) {
    const r = await runTool("get_battery", {}, store);
    return { text: r.message, tool: "get_battery", instant: true };
  }
  if (/^(mute|unmute)( the)?( volume| sound| audio)?$/.test(t)) {
    const r = await runTool("control_media", { action: "mute" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^(volume up|louder|turn up( the)? volume)$/.test(t)) {
    const r = await runTool("control_media", { action: "volume_up" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^(volume down|quieter|turn down( the)? volume)$/.test(t)) {
    const r = await runTool("control_media", { action: "volume_down" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^(pause|resume|play\/pause|pause( the)? music|resume( the)? music)$/.test(t)) {
    const r = await runTool("control_media", { action: "play_pause" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^(next|next song|next track|skip)$/.test(t)) {
    const r = await runTool("control_media", { action: "next" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^(previous|previous song|previous track|last song)$/.test(t)) {
    const r = await runTool("control_media", { action: "previous" }, store);
    return { text: r.message, tool: "control_media", instant: true };
  }
  if (/^lock( the)?( pc| computer| screen)?$/.test(t)) {
    const r = await runTool("lock_pc", {}, store);
    return { text: r.message, tool: "lock_pc", instant: true };
  }
  if (/^(system status|pc status|status)$/.test(t)) {
    const r = await runTool("get_system_status", {}, store);
    return { text: r.message, tool: "get_system_status", instant: true };
  }
  if (/^(top processes|what(?:'s| is) slowing down my pc\??)$/.test(t)) {
    const r = await runTool("get_top_processes", {}, store);
    return { text: r.message, tool: "get_top_processes", instant: true };
  }
  if (/^(startup apps|list startup apps)$/.test(t)) {
    const r = await runTool("get_startup_apps", {}, store);
    return { text: r.message, tool: "get_startup_apps", instant: true };
  }
  // Exact routine trigger match
  const matchedRoutine = store.routines.find((r) => r.trigger.toLowerCase() === t);
  if (matchedRoutine) {
    const r = await runRoutineByName(matchedRoutine.name, store);
    return { text: r.message, tool: "run_routine", instant: true };
  }
  // Timer fast path: "timer 5 minutes" / "set a timer for 10 min"
  const timerMatch = t.match(/^(?:set (?:a )?)?timer(?: for)?\s+(\d+)\s*(s|sec|seconds|m|min|minutes)?$/);
  if (timerMatch) {
    const num = Number(timerMatch[1]);
    const unit = timerMatch[2] || "m";
    const isSec = unit.startsWith("s");
    const r = await runTool(
      "start_timer",
      { minutes: isSec ? 0 : num, seconds: isSec ? num : 0, label: `${num}${isSec ? "s" : "m"} timer` },
      store
    );
    return { text: r.message, tool: "start_timer", instant: true };
  }
  // Pomodoro fast path
  const pomoMatch = t.match(/^(?:start (?:a )?)?(\d+)?[- ]?(?:min(?:ute)? )?(?:focus|pomodoro)(?: session)?$/);
  if (pomoMatch) {
    const r = await runTool("start_pomodoro", { minutes: Number(pomoMatch[1]) || 25 }, store);
    return { text: r.message, tool: "start_pomodoro", instant: true };
  }
  // Brightness fast path
  const brightMatch = t.match(/^brightness\s+(\d{1,3})%?$/);
  if (brightMatch) {
    const r = await runTool("set_brightness", { level: Number(brightMatch[1]) }, store);
    return { text: r.message, tool: "set_brightness", instant: true };
  }
  // Open app fast path
  const openMatch = t.match(/^open\s+([a-z0-9 -]+)$/i);
  if (openMatch && APP_MAP[openMatch[1].trim().toLowerCase()]) {
    const r = await runTool("open_app", { name: openMatch[1].trim().toLowerCase() }, store);
    return { text: r.message, tool: "open_app", instant: true };
  }
  return null;
}

export async function runTool(name, args = {}, store) {
  try {
    switch (name) {
      case "get_time": {
        const message = new Date().toLocaleString("en-IN", {
          weekday: "long", year: "numeric", month: "long", day: "numeric",
          hour: "2-digit", minute: "2-digit", second: "2-digit",
        });
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "get_system_status": {
        const totalGb = (os.totalmem() / 1e9).toFixed(1);
        const freeGb = (os.freemem() / 1e9).toFixed(1);
        const usedGb = ((os.totalmem() - os.freemem()) / 1e9).toFixed(1);
        const usedPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
        const uptimeHrs = (os.uptime() / 3600).toFixed(1);
        const bat = await getBatteryInfo();
        const message = `System: ${os.hostname()} (${os.type()} ${os.release()} ${os.arch()}). CPUs: ${os.cpus().length} cores. RAM: ${usedGb}/${totalGb} GB used (${usedPct}%, ${freeGb} GB free). Uptime: ${uptimeHrs}h.${bat.available ? " " + bat.message : ""}`;
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "get_battery": {
        const b = await getBatteryInfo();
        logAction(store, name, args, b.message);
        return { ok: b.available, message: b.message };
      }

      case "set_brightness": {
        const r = await setBrightness(args.level);
        logAction(store, name, args, r.message);
        return r;
      }

      case "morning_brief": {
        const message = await buildMorningBrief(
          store,
          (city) => runTool("get_weather", { city }, store),
          (topic) => runTool("get_news", { topic }, store)
        );
        return { ok: true, message };
      }

      case "get_weather": {
        const city = String(args.city || store.settings?.city || "Delhi").trim();
        const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`);
        const geo = await geoRes.json();
        const place = geo.results?.[0];
        if (!place) return { ok: false, message: `Couldn't find weather location for "${city}".` };
        const wRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`);
        const w = await wRes.json();
        const c = w.current;
        const d = w.daily;
        const message = `Weather in ${place.name}, ${place.country}: ${c.temperature_2m}°C (feels like ${c.apparent_temperature}°C), humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h. High ${d.temperature_2m_max[0]}°C, low ${d.temperature_2m_min[0]}°C, rain chance ${d.precipitation_probability_max[0]}%.`;
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "web_search": {
        const query = String(args.query || "").trim();
        if (!query) return { ok: false, message: "Search query required." };
        const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`);
        const data = await res.json();
        const lines = [];
        if (data.AbstractText) lines.push(`${data.AbstractText} (${data.AbstractURL || "DuckDuckGo"})`);
        for (const topic of (data.RelatedTopics || []).slice(0, 5)) {
          if (topic.Text) lines.push(`- ${topic.Text}`);
        }
        if (!lines.length) {
          const htmlRes = await fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`, { headers: { "User-Agent": "Mozilla/5.0" } });
          const html = await htmlRes.text();
          for (const m of [...html.matchAll(/<td class="result-snippet"[^>]*>([\s\S]*?)<\/td>/gi)].slice(0, 4)) {
            const clean = m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
            if (clean) lines.push(`- ${clean}`);
          }
        }
        const message = redact(lines.length ? lines.join("\n") : `No results found for "${query}".`);
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "read_webpage": {
        const page = await fetchAndExtractWebPage(args.url);
        logAction(store, name, args, `Read ${page.title} (${page.text.length} chars)`);
        return { ok: true, message: `Page: ${page.title} (${page.url})\n\n${page.text}` };
      }

      case "get_news": {
        const topic = String(args.topic || "").trim();
        const rssUrl = topic
          ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-IN&gl=IN&ceid=IN:en`
          : `https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en`;
        const res = await fetch(rssUrl);
        const xml = await res.text();
        const titles = [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/gi)]
          .slice(0, 6)
          .map((m, i) => `${i + 1}. ${m[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim()}`);
        const message = redact(titles.length ? `Top headlines:\n${titles.join("\n")}` : "No headlines found.");
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "youtube_search": {
        const q = String(args.query || "").trim();
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        execFile("cmd.exe", ["/c", "start", "", url], { windowsHide: true }, () => {});
        const message = `Opened YouTube search for "${q}".`;
        logAction(store, name, args, message);
        return { ok: true, message };
      }

      case "search_local_docs": {
        const message = searchLocalDocs(args.query);
        logAction(store, name, args, `Searched local docs for "${args.query}"`);
        return { ok: true, message };
      }

      case "find_files": {
        const hits = searchUserFiles(args.query);
        const message = hits.length
          ? hits.map((h) => `- ${h.name} (${h.isDir ? "folder" : h.sizeKB + " KB"}) -> ${h.path}`).join("\n")
          : `No files matching "${args.query}" found in Desktop, Documents, or Downloads.`;
        logAction(store, name, args, `Found ${hits.length} file(s)`);
        return { ok: true, message };
      }

      case "remember": {
        const fact = String(args.fact || "").trim();
        if (!fact) return { ok: false, message: "Nothing to remember." };
        if (looksSecretText(fact)) {
          logAction(store, name, "[redacted]", "Blocked secret-like memory", "blocked");
          return { ok: false, message: "GROOT refuses to store passwords, keys, OTPs, or cards." };
        }
        const entry = { id: uid(), text: fact, category: args.category || "General", createdAt: new Date().toISOString() };
        store.memories.unshift(entry);
        saveStore(store);
        logAction(store, name, args, `Saved memory ${entry.id}`);
        return { ok: true, message: `Remembered: "${fact}"` };
      }

      case "recall_memories": {
        const q = String(args.query || "").trim().toLowerCase();
        const hits = q ? store.memories.filter((m) => m.text.toLowerCase().includes(q)) : store.memories;
        const message = hits.length ? hits.map((m) => `- [${m.category || "General"}] ${m.text}`).join("\n") : "No matching memories.";
        logAction(store, name, args, `Returned ${hits.length} memories`);
        return { ok: true, message };
      }

      case "forget_memory": {
        const q = String(args.query || "").trim().toLowerCase();
        const before = store.memories.length;
        store.memories = store.memories.filter((m) => m.id.toLowerCase() !== q && !m.text.toLowerCase().includes(q));
        const removed = before - store.memories.length;
        saveStore(store);
        return { ok: removed > 0, message: removed > 0 ? `Forgot ${removed} memory item(s).` : `No memory matched "${args.query}".` };
      }

      case "consolidate_memories": {
        const res = consolidateMemoriesSimple(store);
        return { ok: true, message: `Memories organized: ${res.total} kept, ${res.removed} duplicate(s) removed.` };
      }

      case "add_reminder": {
        const text = String(args.text || "").trim();
        if (!text) return { ok: false, message: "Reminder text required." };
        const mins = Number(args.minutes_from_now || 0);
        const dueAt = mins > 0 ? new Date(Date.now() + mins * 60000).toISOString() : null;
        const when = String(args.when || "").trim() || (mins > 0 ? `In ${mins} min` : "Anytime");
        store.reminders.unshift({ id: uid(), text, when, dueAt, done: false, fired: false, createdAt: new Date().toISOString() });
        saveStore(store);
        logAction(store, name, args, `Added reminder: ${text}`);
        return { ok: true, message: `Reminder added: "${text}" (${when}).` };
      }

      case "list_reminders": {
        const active = store.reminders.filter((r) => !r.done);
        return { ok: true, message: active.length ? active.map((r) => `- ${r.text} (${r.when})`).join("\n") : "No active reminders." };
      }

      case "complete_reminder": {
        const q = String(args.query || "").trim().toLowerCase();
        const hit = store.reminders.find((r) => !r.done && (r.id.toLowerCase() === q || r.text.toLowerCase().includes(q)));
        if (!hit) return { ok: false, message: `No active reminder matched "${args.query}".` };
        hit.done = true;
        saveStore(store);
        return { ok: true, message: `Marked done: "${hit.text}".` };
      }

      case "start_timer": {
        const totalSec = Math.max(5, Math.round(Number(args.minutes || 0) * 60 + Number(args.seconds || 0))) || 60;
        const label = String(args.label || `${Math.round(totalSec / 60) || totalSec + "s"} timer`);
        const entry = { id: uid(), label, durationSec: totalSec, endAt: Date.now() + totalSec * 1000, done: false, createdAt: new Date().toISOString() };
        store.timers.unshift(entry);
        saveStore(store);
        logAction(store, name, args, `Started timer: ${label}`);
        return { ok: true, message: `Timer started: "${label}" (${totalSec} seconds). I'll alert you when it finishes.` };
      }

      case "start_pomodoro": {
        const mins = Math.max(1, Math.min(120, Math.round(Number(args.minutes) || 25)));
        const task = String(args.task || "Deep Focus").trim();
        const entry = { id: uid(), label: `Focus: ${task}`, durationSec: mins * 60, endAt: Date.now() + mins * 60000, done: false, createdAt: new Date().toISOString() };
        store.timers.unshift(entry);
        store.pomodoroSessions.unshift({ id: uid(), minutes: mins, task, completedAt: new Date().toISOString() });
        saveStore(store);
        logAction(store, name, args, `Started ${mins}m Pomodoro`);
        return { ok: true, message: `Started a ${mins}-minute Pomodoro focus session for "${task}".` };
      }

      case "run_routine": {
        return runRoutineByName(args.name, store);
      }

      case "add_habit": {
        const hName = String(args.name || "").trim();
        if (!hName) return { ok: false, message: "Habit name required." };
        store.habits.unshift({ id: uid(), name: hName, streak: 0, lastDoneDate: null, history: [] });
        saveStore(store);
        return { ok: true, message: `Added habit: "${hName}".` };
      }

      case "log_habit": {
        const h = toggleHabitToday(store, args.name);
        return h ? { ok: true, message: `Updated habit "${h.name}" — streak is now ${h.streak} day(s).` } : { ok: false, message: `Habit "${args.name}" not found.` };
      }

      case "log_expense": {
        const amount = Number(args.amount);
        if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: "Provide a valid positive amount." };
        const entry = {
          id: uid(),
          amount,
          currency: String(args.currency || "INR").toUpperCase(),
          category: String(args.category || "General"),
          note: String(args.note || ""),
          date: todayKey(),
        };
        store.expenses.unshift(entry);
        saveStore(store);
        return { ok: true, message: `Logged expense: ${entry.currency} ${entry.amount} (${entry.category}) ${entry.note ? "— " + entry.note : ""}`.trim() };
      }

      case "list_expenses": {
        const total = store.expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
        const lines = store.expenses.slice(0, 8).map((e) => `- ${e.date}: ${e.currency} ${e.amount} (${e.category}) ${e.note}`);
        return { ok: true, message: lines.length ? `Total logged: ${total.toFixed(2)}\n${lines.join("\n")}` : "No expenses logged yet." };
      }

      case "add_note": {
        const text = String(args.text || "").trim();
        if (!text) return { ok: false, message: "Note text required." };
        if (looksSecretText(text)) return { ok: false, message: "Refused to save secret-like note." };
        store.notes.unshift({ id: uid(), title: String(args.title || "Note"), text, tags: [], createdAt: new Date().toISOString() });
        saveStore(store);
        return { ok: true, message: `Saved note: "${args.title || "Note"}".` };
      }

      case "calculate": {
        const out = safeEvaluateMath(args.expression);
        logAction(store, name, args, `= ${out}`);
        return { ok: true, message: `${args.expression} = ${out}` };
      }

      case "get_top_processes": {
        const message = await getTopProcesses();
        logAction(store, name, args, "Listed top processes");
        return { ok: true, message };
      }

      case "get_startup_apps": {
        const message = await getStartupApps();
        logAction(store, name, args, "Listed startup apps");
        return { ok: true, message };
      }

      case "clean_temp_files": {
        const info = await getTempFolderSizeMB();
        store.pendingAction = {
          id: uid(),
          action: "clean_temp_files",
          args: {},
          summary: `Delete ${info.count} temporary files (~${info.mb} MB) from ${info.dir}`,
          createdAt: new Date().toISOString(),
        };
        saveStore(store);
        return { ok: true, confirmRequired: true, message: `CONFIRM REQUIRED: Clean ${info.count} temp files (~${info.mb} MB)? Reply "yes" or "no".` };
      }

      case "pilot_inspect_window": {
        const r = await inspectActiveWindowButtons();
        logAction(store, name, args, r.message);
        return r;
      }

      case "open_app": {
        const key = String(args.name || "").trim().toLowerCase();
        const spec = APP_MAP[key];
        if (!spec) return { ok: false, message: `No safe shortcut for "${args.name}". Supported: ${Object.keys(APP_MAP).join(", ")}.` };
        execFile(spec.cmd, spec.args, { windowsHide: true }, () => {});
        logAction(store, name, args, `Opened ${args.name}`);
        return { ok: true, message: `Opening ${args.name}.` };
      }

      case "open_website": {
        let raw = String(args.url || "").trim();
        if (!raw) return { ok: false, message: "No URL provided." };
        if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
        const parsed = new URL(raw);
        if (!["http:", "https:"].includes(parsed.protocol)) return { ok: false, message: "Only http/https allowed." };
        const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
        if (!SAFE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
          store.pendingAction = { id: uid(), action: "open_website", args: { url: parsed.href }, summary: `Open external website: ${parsed.href}`, createdAt: new Date().toISOString() };
          saveStore(store);
          return { ok: true, confirmRequired: true, message: `CONFIRM REQUIRED: Open "${parsed.href}"? Reply "yes" or "no".` };
        }
        execFile("cmd.exe", ["/c", "start", "", parsed.href], { windowsHide: true }, () => {});
        return { ok: true, message: `Opened ${parsed.href}.` };
      }

      case "control_media": {
        const keyMap = { volume_down: 174, volume_up: 175, mute: 173, next: 176, previous: 177, play_pause: 179 };
        const vk = keyMap[String(args.action || "").toLowerCase()];
        if (!vk) return { ok: false, message: `Unknown media action: ${args.action}` };
        const reps = args.action === "volume_up" || args.action === "volume_down" ? 4 : 1;
        for (let i = 0; i < reps; i++) await sendMediaKey(vk);
        return { ok: true, message: `Executed media command: ${String(args.action).replace("_", " ")}.` };
      }

      case "read_clipboard": {
        await captureClipboardSnapshot(store);
        const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard"], { windowsHide: true });
        const clean = redact(stdout.trim());
        return { ok: true, message: clean ? `Clipboard:\n${clean.slice(0, 1500)}` : "Your clipboard is empty." };
      }

      case "lock_pc": {
        execFile("rundll32.exe", ["user32.dll,LockWorkStation"], { windowsHide: true }, () => {});
        return { ok: true, message: "Locking your PC now." };
      }

      case "close_app": {
        const exe = PROCESS_MAP[String(args.name || "").trim().toLowerCase()];
        if (!exe) return { ok: false, message: `Can't safely close "${args.name}". Supported: ${Object.keys(PROCESS_MAP).join(", ")}.` };
        store.pendingAction = { id: uid(), action: "close_app", args: { name: args.name, exe }, summary: `Close running app: ${args.name} (${exe})`, createdAt: new Date().toISOString() };
        saveStore(store);
        return { ok: true, confirmRequired: true, message: `CONFIRM REQUIRED: Close "${args.name}" (${exe})? Reply "yes" or "no".` };
      }

      case "power_action": {
        const action = String(args.action || "").toLowerCase();
        if (!["sleep", "restart", "shutdown"].includes(action)) return { ok: false, message: "Use sleep, restart, or shutdown." };
        store.pendingAction = { id: uid(), action: "power_action", args: { action }, summary: `Power action: ${action.toUpperCase()} this PC`, createdAt: new Date().toISOString() };
        saveStore(store);
        return { ok: true, confirmRequired: true, message: `CONFIRM REQUIRED: ${action.toUpperCase()} your PC now? Reply "yes" or "no".` };
      }

      default:
        return { ok: false, message: `Unknown tool: ${name}` };
    }
  } catch (err) {
    const msg = `Tool "${name}" failed: ${err.message}`;
    logAction(store, name, args, msg, "error");
    return { ok: false, message: msg };
  }
}

export async function executePendingAction(pending, store) {
  try {
    if (pending.action === "open_website") {
      execFile("cmd.exe", ["/c", "start", "", pending.args.url], { windowsHide: true }, () => {});
      const msg = `Confirmed and opened ${pending.args.url}.`;
      logAction(store, "open_website", pending.args, msg, "confirmed");
      return msg;
    }
    if (pending.action === "clean_temp_files") {
      const msg = cleanTempFilesSafe();
      logAction(store, "clean_temp_files", {}, msg, "confirmed");
      return msg;
    }
    if (pending.action === "close_app") {
      await execFileAsync("taskkill.exe", ["/IM", pending.args.exe, "/F"], { windowsHide: true });
      const msg = `Confirmed and closed ${pending.args.name}.`;
      logAction(store, "close_app", pending.args, msg, "confirmed");
      return msg;
    }
    if (pending.action === "power_action") {
      if (pending.args.action === "shutdown") execFile("shutdown.exe", ["/s", "/t", "10"], { windowsHide: true }, () => {});
      else if (pending.args.action === "restart") execFile("shutdown.exe", ["/r", "/t", "10"], { windowsHide: true }, () => {});
      else if (pending.args.action === "sleep") execFile("rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"], { windowsHide: true }, () => {});
      const msg = `Confirmed: ${pending.args.action}.`;
      logAction(store, "power_action", pending.args, msg, "confirmed");
      return msg;
    }
    return "Action could not be executed.";
  } catch (err) {
    const msg = `Confirmed action failed: ${err.message}`;
    logAction(store, pending.action, pending.args, msg, "error");
    return msg;
  }
}
