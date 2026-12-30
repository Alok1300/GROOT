// GROOT v1.0 Holographic Command Center Frontend
const $ = (id) => document.getElementById(id);
const CIRC = 2 * Math.PI * 26;

let state = {
  memories: [], reminders: [], timers: [], routines: [], habits: [],
  expenses: [], notes: [], clipboard: [], pomodoroSessions: [],
  appUsage: {}, journal: [], docs: [], history: [], actions: [],
  pendingAction: null,
  settings: {
    userName: "Boss", city: "Delhi", model: "gemini-flash-latest",
    ollamaModel: "llama3.2:3b", offlineMode: false, theme: "cyan",
    language: "en-IN", persona: "groot", voiceEnabled: true, ttsProvider: "browser",
    wakeWordEnabled: false, proactiveAlerts: true, clipboardWatch: false, setupCompleted: false,
  },
  ollama: { running: false, models: [] },
  battery: { available: false },
  autoStart: { supported: false, enabled: false },
  channels: { telegram: {}, gmail: {} },
  availableModels: ["gemini-flash-latest", "gemini-pro-latest", "gemini-3.5-flash-lite"],
  keyConfigured: false,
};

let orbMode = "idle";
let recognition = null, isRecording = false, wakeRecognition = null, camStream = null, activeAudio = null;
const cpuHist = Array(20).fill(15);
const ramHist = Array(20).fill(45);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function renderMarkdown(raw) {
  let html = escapeHtml(raw);
  html = html.replace(/```([\s\S]*?)```/g, (_, code) => `<pre><code>${code.trim()}</code></pre>`);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  html = html.replace(/\n/g, "<br/>");
  return html;
}

function setOrbMode(mode) {
  orbMode = mode;
  $("orbStateText").textContent = mode.toUpperCase();
  const stage = $("orbClickArea");
  stage.classList.remove("listening", "thinking", "speaking");
  if (mode !== "idle") stage.classList.add(mode);
  $("statusBadge").textContent = mode === "idle" ? (state.settings.offlineMode ? "OFFLINE" : "ONLINE") : mode.toUpperCase();
}

// --- Live Telemetry Gauges & Sparklines ---
function setGauge(circleId, valId, pct, labelOverride = null) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const el = $(circleId);
  if (el) el.style.strokeDashoffset = String(CIRC * (1 - clamped / 100));
  if ($(valId)) $(valId).textContent = labelOverride ?? `${clamped}%`;
}

function toSparkPoints(arr) {
  return arr.map((v, i) => `${((i / (arr.length - 1)) * 120).toFixed(1)},${(24 - (Math.min(100, Math.max(0, v)) / 100) * 20).toFixed(1)}`).join(" ");
}

async function pollMetrics() {
  try {
    const res = await fetch("/api/metrics");
    if (!res.ok) return;
    const m = await res.json();
    setGauge("gCpu", "vCpu", m.cpu);
    setGauge("gRam", "vRam", m.ram);
    setGauge("gDisk", "vDisk", m.disk);
    setGauge("gBat", "vBat", m.battery?.available ? m.battery.percent : 100, m.battery?.available ? `${m.battery.percent}%` : "AC");
    $("overviewSub").textContent = `${m.hostname} · ${m.ramUsedGb}/${m.ramTotalGb} GB RAM · Up ${m.uptimeHrs}h`;
    $("mCpu").textContent = `${m.cpu}%`;
    $("mRam").textContent = `${m.ram}%`;
    cpuHist.push(m.cpu); cpuHist.shift();
    ramHist.push(m.ram); ramHist.shift();
    $("sparkCpu").setAttribute("points", toSparkPoints(cpuHist));
    $("sparkRam").setAttribute("points", toSparkPoints(ramHist));
    $("procList").innerHTML = (m.processes || []).slice(0, 5)
      .map((p) => `<div class="proc-row"><span>${escapeHtml(p.Name)}</span><span>${p.RAM} MB</span></div>`).join("");
  } catch {}
  $("teleClock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  $("teleBrain").textContent = state.settings.offlineMode ? "OLLAMA" : (state.keyConfigured ? "GEMINI" : "LOCAL");
  $("teleTimers").textContent = String((state.timers || []).filter((t) => !t.done).length);
}
setInterval(pollMetrics, 3000);

// --- Audio Alerts & TTS ---
function playChime() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.connect(g); g.connect(ac.destination);
    osc.frequency.value = 660; g.gain.value = 0.08;
    osc.start();
    setTimeout(() => { osc.frequency.value = 880; }, 140);
    setTimeout(() => { osc.stop(); ac.close(); }, 340);
  } catch {}
}
function showToast(text) {
  const el = $("alertToast"); el.textContent = text; el.classList.remove("hidden");
  playChime();
  if ("Notification" in window && Notification.permission === "granted") new Notification("GROOT", { body: text });
  setTimeout(() => el.classList.add("hidden"), 5500);
}
function stopSpeaking() {
  window.speechSynthesis?.cancel();
  if (activeAudio) { activeAudio.pause(); activeAudio = null; }
  $("stopSpeakBtn").classList.add("hidden");
  setOrbMode("idle");
}
function pcmToWavUrl(base64, rate = 24000) {
  const bin = atob(base64), len = bin.length, buf = new ArrayBuffer(44 + len), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + len, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, len, true);
  for (let i = 0; i < len; i++) v.setUint8(44 + i, bin.charCodeAt(i));
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}
async function speak(text) {
  if (!state.settings.voiceEnabled) return;
  stopSpeaking();
  const clean = String(text).replace(/```[\s\S]*?```/g, "code block").replace(/https?:\/\/\S+/g, "link").replace(/[*_`#]/g, "").slice(0, 500);
  if (state.settings.ttsProvider === "gemini" && !state.settings.offlineMode && state.keyConfigured) {
    try {
      const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: clean }) });
      if (r.ok) {
        const audio = await r.json();
        const url = pcmToWavUrl(audio.data);
        activeAudio = new Audio(url);
        setOrbMode("speaking"); $("stopSpeakBtn").classList.remove("hidden");
        activeAudio.onended = () => { stopSpeaking(); URL.revokeObjectURL(url); };
        await activeAudio.play();
        return;
      }
    } catch {}
  }
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = state.settings.language === "hinglish" ? "en-IN" : (state.settings.language || "en-IN");
  u.rate = 1.04; u.pitch = 0.94;
  u.onstart = () => { setOrbMode("speaking"); $("stopSpeakBtn").classList.remove("hidden"); };
  u.onend = () => stopSpeaking();
  u.onerror = () => stopSpeaking();
  window.speechSynthesis.speak(u);
}

// --- Renderers ---
function renderLogs() {
  const rows = (state.actions || []).slice(0, 12).map((a) => {
    const t = new Date(a.time).toLocaleTimeString([], { hour12: false });
    const cls = a.status === "error" || a.status === "blocked" ? "t-warn" : "t-info";
    return `<div class="log-row">${t} <span class="${cls}">[${escapeHtml(a.status.toUpperCase())}]</span> ${escapeHtml(a.tool)}: ${escapeHtml(String(a.result).slice(0, 48))}</div>`;
  });
  $("logsList").innerHTML = rows.length ? rows.join("") : `<div class="log-row"><span class="t-info">[INFO]</span> GROOT systems online &amp; ready</div>`;
}

function renderMessages(streamingText = null) {
  const box = $("messages");
  if (!state.history.length && streamingText === null) {
    box.innerHTML = `<div class="msg assistant"><div class="msg-meta">GROOT · online</div><div class="msg-text">Hello! I am <strong>GROOT</strong>, your personal AI Command Center.<br/>• True Gemini token streaming active<br/>• Local Ollama offline fallback ready<br/>• Live system gauges &amp; terminal online</div></div>`;
    return;
  }
  const items = state.history.map((m, idx) => {
    const time = m.time ? new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const meta = m.role === "user" ? `You · ${time}` : `GROOT · ${m.meta || state.settings.model} · ${time}`;
    const pills = (m.tools || []).map((t) => `<span class="tool-pill">${escapeHtml(t.name)}</span>`).join("");
    const acts = m.role === "assistant" ? `<div class="msg-actions"><button class="msg-act-btn" onclick="copyMsg(${idx})">Copy</button><button class="msg-act-btn" onclick="speakMsg(${idx})">Speak</button></div>` : "";
    return `<div class="msg ${m.role === "user" ? "user" : "assistant"}">
      <div class="msg-meta">${escapeHtml(meta)}</div>
      <div class="msg-text">${m.role === "user" ? escapeHtml(m.text) : renderMarkdown(m.text)}</div>
      ${(pills || acts) ? `<div class="msg-foot"><div>${pills}</div>${acts}</div>` : ""}
    </div>`;
  });
  if (streamingText !== null) {
    items.push(`<div class="msg assistant"><div class="msg-meta">GROOT · streaming...</div><div class="msg-text">${renderMarkdown(streamingText || "...")}</div></div>`);
  }
  box.innerHTML = items.join("");
  box.scrollTop = box.scrollHeight;
}

function renderApproval() {
  $("approvalBanner").classList.toggle("hidden", !state.pendingAction);
  if (state.pendingAction) $("approvalSummary").textContent = state.pendingAction.summary;
}

function renderDrawer() {
  document.body.dataset.theme = state.settings.theme || "cyan";
  $("offlineToggle").textContent = state.settings.offlineMode ? "OFFLINE" : "AUTO";
  $("offlineToggle").classList.toggle("active", Boolean(state.settings.offlineMode));
  $("voiceToggle").textContent = `Voice: ${state.settings.voiceEnabled ? "ON" : "OFF"}`;
  $("voiceToggle").classList.toggle("active", Boolean(state.settings.voiceEnabled));
  setOrbMode(orbMode);
  renderLogs();

  const activeTimers = (state.timers || []).filter((t) => !t.done);
  $("tab-routines").innerHTML = `
    <div class="section-title">Quick Timers</div>
    <div class="inline-form">
      <input id="timerMins" type="number" min="1" value="5" style="width:70px" />
      <input id="timerLabel" type="text" placeholder="Label" />
      <button class="mini-btn" onclick="startQuickTimer()">Start</button>
    </div>
    ${activeTimers.map((t) => `<div class="list-item"><div><strong>${escapeHtml(t.label)}</strong><small>${Math.max(0, Math.round((t.endAt - Date.now()) / 1000))}s left</small></div><button class="mini-btn" onclick="deleteTimer('${t.id}')">Cancel</button></div>`).join("") || '<div class="empty-note">No active timers.</div>'}
    <div class="section-title">Routines / Macros</div>
    ${state.routines.map((r) => `<div class="list-item"><div><strong>${escapeHtml(r.name)}</strong><small>Say "${escapeHtml(r.trigger)}"</small></div><button class="mini-btn" onclick="runRoutine('${escapeHtml(r.name)}')">Run</button></div>`).join("")}
  `;
  $("tab-memory").innerHTML = `
    <div class="section-title">Memories <button class="mini-btn" onclick="consolidateMem()">Consolidate</button></div>
    ${state.memories.map((m) => `<div class="list-item"><div><strong>[${escapeHtml(m.category || "General")}]</strong> ${escapeHtml(m.text)}</div><button class="mini-btn" onclick="deleteMemory('${m.id}')">Forget</button></div>`).join("") || '<div class="empty-note">No memories yet.</div>'}
    <div class="section-title">Reminders</div>
    ${state.reminders.map((r) => `<div class="list-item ${r.done ? "done" : ""}"><div>${escapeHtml(r.text)}<small>${escapeHtml(r.when)}</small></div><button class="mini-btn" onclick="toggleReminder('${r.id}')">${r.done ? "Undo" : "Done"}</button></div>`).join("") || '<div class="empty-note">No reminders yet.</div>'}
    <div class="section-title">Brain Dump</div>
    <div class="inline-form"><input id="journalInput" type="text" placeholder="Dictate or type..." /><button class="mini-btn" onclick="saveBrainDump()">Summarize</button></div>
    ${state.journal.slice(0, 3).map((j) => `<div class="list-item"><div>${renderMarkdown(j.summary)}</div></div>`).join("")}
  `;
  const expTotal = state.expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  $("tab-trackers").innerHTML = `
    <div class="section-title">Habits</div>
    <div class="inline-form"><input id="habitInput" type="text" placeholder="New habit" /><button class="mini-btn" onclick="addHabit()">Add</button></div>
    ${state.habits.map((h) => `<div class="list-item"><div><strong>${escapeHtml(h.name)}</strong><small>Streak: ${h.streak}d</small></div><button class="mini-btn" onclick="toggleHabit('${h.id}')">Check</button></div>`).join("") || '<div class="empty-note">No habits yet.</div>'}
    <div class="section-title">Expenses (Total: ${expTotal.toFixed(0)}) <a class="mini-btn" href="/api/expenses/csv" style="text-decoration:none">CSV</a></div>
    <div class="inline-form"><input id="expAmt" type="number" placeholder="Amt" style="width:70px" /><input id="expNote" type="text" placeholder="Note" /><button class="mini-btn" onclick="addExpense()">Log</button></div>
    ${state.expenses.slice(0, 5).map((e) => `<div class="list-item"><div>${escapeHtml(e.currency)} ${e.amount} — ${escapeHtml(e.note)}</div><button class="mini-btn" onclick="deleteExpense('${e.id}')">✕</button></div>`).join("")}
    <div class="section-title">Clipboard <button class="mini-btn" onclick="snapClipboard()">Capture</button></div>
    ${state.clipboard.slice(0, 5).map((c) => `<div class="list-item"><small>${escapeHtml(c.text.slice(0, 120))}</small></div>`).join("") || '<div class="empty-note">Empty.</div>'}
  `;
  $("tab-tools").innerHTML = `
    <div class="section-title">Local Docs RAG (${state.docs.length} file(s))</div>
    <div class="inline-form"><input id="ragQuery" type="text" placeholder="Search groot/docs/" /><button class="mini-btn" onclick="runRagSearch()">Search</button></div>
    <div id="ragOut" class="output-box hidden"></div>
    <div class="section-title">Message Writer</div>
    <textarea id="writerInput" class="box-input" rows="2" placeholder="Draft message..."></textarea>
    <div class="inline-form"><select id="writerTone"><option value="polite and professional">Professional</option><option value="short and casual">Short</option></select><button class="mini-btn" onclick="runWriter()">Draft</button></div>
    <div id="writerOut" class="output-box hidden"></div>
    <div class="section-title">Inspector &amp; Pilot</div>
    <div class="inline-form"><button class="hud-btn full-w" onclick="loadInspector()">Processes</button><button class="hud-btn full-w" onclick="runPilotInspect()">Pilot Window</button></div>
    <div id="inspectorOut" class="output-box hidden"></div>
  `;
  $("tab-log").innerHTML = state.actions.map((a) => `<div class="list-item"><div><strong>${escapeHtml(a.tool)}</strong> (${escapeHtml(a.status)})<small>${escapeHtml(a.result)}</small></div></div>`).join("") || '<div class="empty-note">Empty.</div>';

  $("setUserName").value = state.settings.userName || "Boss";
  $("setCity").value = state.settings.city || "Delhi";
  $("setLang").value = state.settings.language || "en-IN";
  $("setPersona").value = state.settings.persona || "groot";
  $("setTts").value = state.settings.ttsProvider || "browser";
  $("chkProactive").checked = Boolean(state.settings.proactiveAlerts);
  $("chkClipboard").checked = Boolean(state.settings.clipboardWatch);
  $("chkAutostart").checked = Boolean(state.autoStart?.enabled);
  $("setModel").innerHTML = (state.availableModels || []).map((m) => `<option value="${m}" ${m === state.settings.model ? "selected" : ""}>${m}</option>`).join("");
  const oModels = state.ollama?.models?.length ? state.ollama.models : ["llama3.2:3b"];
  $("setOllamaModel").innerHTML = oModels.map((m) => `<option value="${m}" ${m === state.settings.ollamaModel ? "selected" : ""}>${m}</option>`).join("");
  $("ollamaStatus").textContent = state.ollama?.running ? `Ollama ONLINE (${state.ollama.models.length} model(s))` : "Ollama offline";
  $("keyStatus").textContent = state.keyConfigured ? "Gemini API key configured (.env)" : "No Gemini key set";
  $("channelStatus").textContent = `Telegram: ${state.channels?.telegram?.configured ? "Connected" : "Off"} · Gmail: ${state.channels?.gmail?.configured ? "Set" : "Off"}`;
}

// --- API ---
async function fetchState() {
  state = await (await fetch("/api/state")).json();
  renderMessages(); renderApproval(); renderDrawer(); pollMetrics();
  if (!state.settings.setupCompleted && !state.keyConfigured && !state.ollama?.models?.length) $("setupModal").classList.remove("hidden");
}

async function sendMessage(text) {
  const clean = String(text || "").trim();
  if (!clean) return;
  $("chatInput").value = ""; $("sendBtn").disabled = true; setOrbMode("thinking");
  state.history.push({ role: "user", text: clean, time: new Date().toISOString() });
  renderMessages("");
  try {
    const res = await fetch("/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: clean }) });
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let buffer = "", streamed = "", finalReply = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n"); buffer = blocks.pop() || "";
      for (const block of blocks) {
        const em = block.match(/event:\s*(\w+)/), dm = block.match(/data:\s*([\s\S]+)/);
        if (!em || !dm) continue;
        const d = JSON.parse(dm[1]);
        if (em[1] === "chunk") { streamed += d.text; renderMessages(streamed); }
        else if (em[1] === "done") { state = d.state; finalReply = d.reply; renderMessages(); renderApproval(); renderDrawer(); speak(finalReply); }
        else if (em[1] === "error") throw new Error(d.error);
      }
    }
  } catch (err) {
    state.history.push({ role: "assistant", text: `Error: ${err.message}`, time: new Date().toISOString(), meta: "error" });
    renderMessages(); setOrbMode("idle");
  } finally {
    $("sendBtn").disabled = false;
    if (orbMode === "thinking") setOrbMode("idle");
  }
}

async function saveSettings(patch = {}) {
  const d = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })).json();
  if (d.state) { state = d.state; renderDrawer(); }
}

// --- Terminal ---
$("termForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const cmd = $("termInput").value.trim(); if (!cmd) return;
  $("termInput").value = "";
  const out = $("termOut");
  if (cmd.toLowerCase() === "clear") { out.textContent = "groot@windows:~$ "; return; }
  const d = await (await fetch("/api/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd }) })).json();
  out.textContent += `\ngroot@windows:~$ ${cmd}\n${d.output}`;
  out.scrollTop = out.scrollHeight;
});

// --- Global Handlers ---
window.copyMsg = (i) => { const m = state.history[i]; if (m) navigator.clipboard?.writeText(m.text).then(() => showToast("Copied!")); };
window.speakMsg = (i) => { const m = state.history[i]; if (m) speak(m.text); };
window.startQuickTimer = async () => { await fetch("/api/timers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes: Number($("timerMins").value) || 5, label: $("timerLabel").value || "Timer" }) }); fetchState(); };
window.deleteTimer = async (id) => { await fetch(`/api/timers?id=${id}`, { method: "DELETE" }); fetchState(); };
window.runRoutine = async (name) => { const d = await (await fetch("/api/routines", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run", name }) })).json(); state = d.state; renderMessages(); renderDrawer(); speak(d.reply); };
window.deleteMemory = async (id) => { await fetch(`/api/memories?id=${id}`, { method: "DELETE" }); fetchState(); };
window.consolidateMem = async () => { const d = await (await fetch("/api/memories/consolidate", { method: "POST" })).json(); state = d.state; renderDrawer(); showToast(`Consolidated (${d.removed} removed)`); };
window.toggleReminder = async (id) => { await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); fetchState(); };
window.saveBrainDump = async () => { const t = $("journalInput").value.trim(); if (!t) return; const d = await (await fetch("/api/journal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) })).json(); state = d.state; renderDrawer(); showToast("Summarized!"); };
window.addHabit = async () => { const n = $("habitInput").value.trim(); if (!n) return; await fetch("/api/habits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", name: n }) }); fetchState(); };
window.toggleHabit = async (id) => { await fetch("/api/habits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "toggle", id }) }); fetchState(); };
window.addExpense = async () => { const a = Number($("expAmt").value); if (!a) return; await fetch("/api/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: a, note: $("expNote").value.trim() }) }); fetchState(); };
window.deleteExpense = async (id) => { await fetch("/api/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id }) }); fetchState(); };
window.snapClipboard = async () => { await fetch("/api/clipboard/snapshot", { method: "POST" }); fetchState(); };
window.runRagSearch = async () => { const d = await (await fetch("/api/docs/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: $("ragQuery").value }) })).json(); $("ragOut").textContent = d.result; $("ragOut").classList.remove("hidden"); };
window.runWriter = async () => {
  const out = $("writerOut");
  out.textContent = "Drafting..."; out.classList.remove("hidden");
  try {
    const res = await fetch("/api/writer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: $("writerInput").value, tone: $("writerTone").value }) });
    const d = await res.json();
    out.textContent = d.draft || d.error || "No draft returned.";
  } catch (err) { out.textContent = `Error: ${err.message}`; }
};

// Make panel header minimize/collapse icons actually work
document.querySelectorAll(".panel-head .panel-dots").forEach((dots) => {
  dots.style.cursor = "pointer";
  dots.title = "Collapse / expand panel";
  dots.addEventListener("click", () => {
    const panel = dots.closest(".panel");
    if (!panel) return;
    panel.classList.toggle("collapsed");
  });
});
window.loadInspector = async () => { const d = await (await fetch("/api/inspector")).json(); $("inspectorOut").textContent = `PROCESSES:\n${d.processes}\n\nSTARTUP:\n${d.startup}`; $("inspectorOut").classList.remove("hidden"); };
window.runPilotInspect = async () => { const d = await (await fetch("/api/pilot")).json(); $("inspectorOut").textContent = d.message; $("inspectorOut").classList.remove("hidden"); };

// --- Voice ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
function startPushToTalk() {
  if (!SpeechRecognition) return showToast("Use Chrome/Edge for voice input.");
  if (isRecording && recognition) { recognition.stop(); return; }
  stopSpeaking();
  recognition = new SpeechRecognition();
  recognition.lang = state.settings.language === "hinglish" ? "en-IN" : (state.settings.language || "en-IN");
  recognition.onstart = () => { isRecording = true; $("micBtn").classList.add("recording"); setOrbMode("listening"); };
  recognition.onresult = (e) => sendMessage(e.results[0][0].transcript);
  recognition.onerror = () => setOrbMode("idle");
  recognition.onend = () => { isRecording = false; $("micBtn").classList.remove("recording"); if (orbMode === "listening") setOrbMode("idle"); };
  recognition.start();
}
function toggleWakeWord() {
  if (!SpeechRecognition) return showToast("Wake word requires Chrome/Edge.");
  if (wakeRecognition) { wakeRecognition.onend = null; wakeRecognition.stop(); wakeRecognition = null; $("wakeToggle").textContent = "Wake: OFF"; $("wakeToggle").classList.remove("active"); return; }
  wakeRecognition = new SpeechRecognition(); wakeRecognition.lang = "en-IN"; wakeRecognition.continuous = true;
  wakeRecognition.onresult = (e) => {
    const last = e.results[e.results.length - 1][0].transcript.trim();
    if (/\b(groot|grut|grot|hey groot|ok groot)\b/i.test(last)) sendMessage(last.replace(/^.*?\b(?:groot|grut|grot)\b[,:\s]*/i, "").trim() || "Hello Groot");
  };
  wakeRecognition.onend = () => { if (wakeRecognition) try { wakeRecognition.start(); } catch {} };
  wakeRecognition.start(); $("wakeToggle").textContent = "Wake: ON"; $("wakeToggle").classList.add("active");
}

// --- Events ---
const THEMES = ["cyan", "groot", "violet", "red", "gold", "rose", "ice"];
$("themeCycleBtn").addEventListener("click", () => saveSettings({ theme: THEMES[(THEMES.indexOf(state.settings.theme || "cyan") + 1) % THEMES.length] }));
$("fullscreenBtn").addEventListener("click", () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
});
$("powerBtn").addEventListener("click", async () => {
  stopSpeaking();
  if (wakeRecognition) { wakeRecognition.onend = null; wakeRecognition.stop(); wakeRecognition = null; }
  if (recognition) { try { recognition.stop(); } catch {} }
  camStream?.getTracks().forEach((t) => t.stop());
  try { await fetch("/api/shutdown", { method: "POST" }); } catch {}
  document.body.innerHTML = `<div style="height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#04070f;color:#eaf6ff;font-family:'Segoe UI',system-ui,sans-serif;text-align:center;padding:24px;">
    <div style="font-size:2.4rem;color:#ef4444;">⏻</div>
    <h1 style="letter-spacing:0.24em;font-size:1.3rem;">GROOT OFFLINE</h1>
    <p style="color:#7ea0be;font-size:0.9rem;max-width:360px;">The background assistant and server have been completely turned off. You can close this window safely.</p>
    <p style="color:#7ea0be;font-size:0.8rem;">To turn it back ON, double-click <strong>GROOT</strong> on your Desktop or run <strong>Start GROOT.cmd</strong>.</p>
  </div>`;
  setTimeout(() => { try { window.close(); } catch {} }, 600);
});
$("chatForm").addEventListener("submit", (e) => { e.preventDefault(); sendMessage($("chatInput").value); });
$("micBtn").addEventListener("click", startPushToTalk);
$("orbClickArea").addEventListener("click", startPushToTalk);
$("stopSpeakBtn").addEventListener("click", stopSpeaking);
$("offlineToggle").addEventListener("click", () => saveSettings({ offlineMode: !state.settings.offlineMode }));
$("wakeToggle").addEventListener("click", toggleWakeWord);
$("voiceToggle").addEventListener("click", () => saveSettings({ voiceEnabled: !state.settings.voiceEnabled }));
$("drawerToggle").addEventListener("click", () => $("drawer").classList.toggle("hidden"));
$("closeDrawer").addEventListener("click", () => $("drawer").classList.add("hidden"));
$("btnBrief").addEventListener("click", async () => { setOrbMode("thinking"); const d = await (await fetch("/api/brief")).json(); state = d.state; state.history.push({ role: "assistant", text: d.reply, time: new Date().toISOString(), meta: "morning-brief" }); renderMessages(); renderDrawer(); speak(d.reply); });
$("btnScreen").addEventListener("click", async () => { setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "screen", question: "Describe what is on my screen concisely." }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("btnCamera").addEventListener("click", async () => { try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); $("camVideo").srcObject = camStream; $("cameraModal").classList.remove("hidden"); } catch (e) { showToast(e.message); } });
$("camClose").addEventListener("click", () => { camStream?.getTracks().forEach((t) => t.stop()); camStream = null; $("cameraModal").classList.add("hidden"); });
$("camSnap").addEventListener("click", async () => { const v = $("camVideo"), c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480; c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); const b64 = c.toDataURL("image/jpeg", 0.8), q = $("camQuestion").value.trim() || "What do you see?"; $("camClose").click(); setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: b64, question: q }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("openWizardBtn").addEventListener("click", () => $("setupModal").classList.remove("hidden"));
$("wizSkip").addEventListener("click", async () => { state = (await (await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offlineMode: true, userName: $("wizName").value || "Boss" }) })).json()).state; renderDrawer(); $("setupModal").classList.add("hidden"); });
$("wizSave").addEventListener("click", async () => { state = (await (await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userName: $("wizName").value.trim() || "Boss", city: $("wizCity").value.trim() || "Delhi", geminiApiKey: $("wizKey").value.trim(), language: $("wizLang").value, persona: $("wizPersona").value, telegramBotToken: $("wizTgToken").value.trim(), telegramChatId: $("wizTgChat").value.trim(), gmailAddress: $("wizGmail").value.trim(), gmailAppPassword: $("wizGmailPass").value.trim(), offlineMode: false }) })).json()).state; renderDrawer(); $("setupModal").classList.add("hidden"); showToast("Saved!"); });
document.querySelectorAll(".sc-btn[data-prompt]").forEach((b) => b.addEventListener("click", () => sendMessage(b.dataset.prompt)));
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active")); document.querySelectorAll(".tab-pane").forEach((x) => x.classList.remove("active")); t.classList.add("active"); $(`tab-${t.dataset.tab}`).classList.add("active"); }));
document.querySelectorAll("[data-set-theme]").forEach((b) => b.addEventListener("click", () => saveSettings({ theme: b.dataset.setTheme })));
$("saveSettingsBtn").addEventListener("click", async () => { await saveSettings({ userName: $("setUserName").value.trim() || "Boss", city: $("setCity").value.trim() || "Delhi", language: $("setLang").value, persona: $("setPersona").value, model: $("setModel").value, ollamaModel: $("setOllamaModel").value, ttsProvider: $("setTts").value, proactiveAlerts: $("chkProactive").checked, clipboardWatch: $("chkClipboard").checked }); await fetch("/api/autostart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enable: $("chkAutostart").checked }) }); showToast("Settings saved!"); });
$("clearHistoryBtn").addEventListener("click", async () => { await fetch("/api/history", { method: "DELETE" }); fetchState(); });
$("approveBtn").addEventListener("click", async () => { const d = await (await fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: true }) })).json(); state = d.state; renderMessages(); renderApproval(); renderDrawer(); speak(d.reply); });
$("cancelBtn").addEventListener("click", async () => { const d = await (await fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: false }) })).json(); state = d.state; renderMessages(); renderApproval(); renderDrawer(); });

setInterval(async () => {
  try {
    const d = await (await fetch("/api/alerts")).json();
    for (const a of d.alerts || []) { showToast(a.text); speak(a.text); }
    if (d.alerts?.length) fetchState();
  } catch {}
}, 10000);

fetchState();
