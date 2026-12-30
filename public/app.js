// GROOT v2.0 Holographic Command Center Frontend
const $ = (id) => document.getElementById(id);
const CIRC = 2 * Math.PI * 26;

let state = {
  memories: [], reminders: [], timers: [], routines: [], habits: [],
  expenses: [], notes: [], clipboard: [], pomodoroSessions: [],
  appUsage: {}, journal: [], docs: [], skills: [], threads: [],
  activeThreadId: "main", history: [], actions: [], pendingAction: null,
  providers: {},
  settings: {
    userName: "Boss", city: "Delhi", provider: "gemini", model: "auto",
    ollamaModel: "llama3.2:3b", offlineMode: false, theme: "cyan",
    language: "en-IN", persona: "groot", voiceEnabled: true, voiceProfile: "calm",
    chimePack: "cyber", ttsProvider: "browser", wakeWordEnabled: false,
    proactiveAlerts: true, clipboardWatch: false, setupCompleted: false,
  },
  ollama: { running: false, models: [] },
  battery: { available: false },
  autoStart: { supported: false, enabled: false },
  channels: { telegram: {}, gmail: {} },
  availableModels: ["auto", "gemini-flash-latest", "gemini-pro-latest", "gemini-3.5-flash-lite"],
  keyConfigured: false,
};

let orbMode = "idle";
let recognition = null, isRecording = false, wakeRecognition = null, camStream = null, activeAudio = null;
let ambientNode = null, ambientCtx = null;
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
  $("statusBadge").textContent = mode === "idle" ? (state.settings.offlineMode ? "OFFLINE" : "v2.0") : mode.toUpperCase();
}

// --- Live Gauges, Sparklines, NET Ping & Market Ticker ---
function setGauge(cId, vId, pct, override = null) {
  const cl = Math.max(0, Math.min(100, Number(pct) || 0));
  if ($(cId)) $(cId).style.strokeDashoffset = String(CIRC * (1 - cl / 100));
  if ($(vId)) $(vId).textContent = override ?? `${cl}%`;
}
function toSpark(arr) {
  return arr.map((v, i) => `${((i / (arr.length - 1)) * 120).toFixed(1)},${(24 - (Math.min(100, Math.max(0, v)) / 100) * 20).toFixed(1)}`).join(" ");
}
async function pollMetrics() {
  try {
    const r = await fetch("/api/metrics");
    if (!r.ok) return;
    const m = await r.json();
    setGauge("gCpu", "vCpu", m.cpu);
    setGauge("gRam", "vRam", m.ram);
    setGauge("gDisk", "vDisk", m.disk);
    setGauge("gBat", "vBat", m.battery?.available ? m.battery.percent : 100, m.battery?.available ? `${m.battery.percent}%` : "AC");
    $("overviewSub").textContent = `${m.hostname} · ${m.ramUsedGb}/${m.ramTotalGb} GB · Up ${m.uptimeHrs}h`;
    $("tickNet").textContent = m.net?.online ? `NET ${m.net.ms}ms` : "NET OFFLINE";
    $("mCpu").textContent = `${m.cpu}%`;
    $("mRam").textContent = `${m.ram}%`;
    cpuHist.push(m.cpu); cpuHist.shift(); ramHist.push(m.ram); ramHist.shift();
    $("sparkCpu").setAttribute("points", toSpark(cpuHist));
    $("sparkRam").setAttribute("points", toSpark(ramHist));
    $("procList").innerHTML = (m.processes || []).slice(0, 5).map((p) => `<div class="proc-row"><span>${escapeHtml(p.Name)}</span><span>${p.RAM} MB</span></div>`).join("");
  } catch {}
  $("teleClock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  $("teleBrain").textContent = state.settings.offlineMode ? "OLLAMA" : (state.settings.provider || "gemini").toUpperCase();
  $("teleTimers").textContent = String((state.timers || []).filter((t) => !t.done).length);
}
async function pollTicker() {
  try {
    const t = await (await fetch("/api/ticker")).json();
    if (t.usdInr) $("tickFx").textContent = `USD/INR ${t.usdInr}`;
    if (t.btcUsd) $("tickBtc").textContent = `BTC $${t.btcUsd}`;
  } catch {}
}
setInterval(pollMetrics, 3000);
setInterval(pollTicker, 300000);

// --- Chime Packs (#10) & Ambient Focus Sound (#32) ---
function playChime() {
  try {
    const pack = state.settings.chimePack || "cyber";
    if (pack === "minimal") return;
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.connect(g); g.connect(ac.destination);
    const presets = {
      cyber: [580, 880, "sine", 0.07],
      soft: [440, 554, "triangle", 0.05],
      jarvis: [523, 784, "sine", 0.06],
    };
    const [f1, f2, type, vol] = presets[pack] || presets.cyber;
    osc.type = type; osc.frequency.value = f1; g.gain.value = vol;
    osc.start();
    setTimeout(() => { osc.frequency.value = f2; }, 120);
    setTimeout(() => { osc.stop(); ac.close(); }, 300);
  } catch {}
}
function toggleAmbient() {
  if (ambientNode) {
    try { ambientNode.stop(); ambientCtx.close(); } catch {}
    ambientNode = null; ambientCtx = null;
    $("ambientBtn").classList.remove("active");
    showToast("Focus audio paused");
    return;
  }
  ambientCtx = new (window.AudioContext || window.webkitAudioContext)();
  const bufSize = ambientCtx.sampleRate * 2;
  const buf = ambientCtx.createBuffer(1, bufSize, ambientCtx.sampleRate);
  const out = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bufSize; i++) {
    const white = Math.random() * 2 - 1;
    out[i] = (last + 0.02 * white) / 1.02;
    last = out[i]; out[i] *= 0.25;
  }
  ambientNode = ambientCtx.createBufferSource();
  ambientNode.buffer = buf; ambientNode.loop = true;
  const gain = ambientCtx.createGain(); gain.gain.value = 0.25;
  ambientNode.connect(gain); gain.connect(ambientCtx.destination);
  ambientNode.start();
  $("ambientBtn").classList.add("active");
  showToast("Focus Brown-Noise ON");
}

function showToast(text) {
  const el = $("alertToast"); el.textContent = text; el.classList.remove("hidden");
  playChime();
  if ("Notification" in window && Notification.permission === "granted") new Notification("GROOT", { body: text });
  setTimeout(() => el.classList.add("hidden"), 4500);
}

// --- Smooth, Natural, Consistent AI Voice (#2) ---
function cleanSpeechText(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " code snippet ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/[*_#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}
const GEMINI_VOICES = [
  { name: "Kore", label: "Kore — Calm & Clear" },
  { name: "Aoede", label: "Aoede — Warm & Smooth" },
  { name: "Charon", label: "Charon — Deep & Rich" },
  { name: "Fenrir", label: "Fenrir — Bold & Cyber" },
  { name: "Puck", label: "Puck — Friendly & Upbeat" },
  { name: "Leda", label: "Leda — Soft & Natural" },
  { name: "Orus", label: "Orus — Confident & Firm" },
  { name: "Zephyr", label: "Zephyr — Bright & Crisp" },
];

function populateVoiceSelect() {
  const sel = $("setVoiceName");
  if (!sel) return;
  const provider = $("setTts")?.value || state.settings.ttsProvider || "browser";
  const current = state.settings.voiceName || "";
  if (provider === "gemini") {
    sel.innerHTML = GEMINI_VOICES.map((v) => `<option value="${v.name}" ${v.name === current ? "selected" : ""}>${v.label}</option>`).join("");
    return;
  }
  const voices = (window.speechSynthesis?.getVoices?.() || []).slice().sort((a, b) => {
    const aNat = /natural|neural|online/i.test(a.name) ? 0 : 1;
    const bNat = /natural|neural|online/i.test(b.name) ? 0 : 1;
    return aNat - bNat || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name);
  });
  const opts = [`<option value="">Auto (Best Natural Voice)</option>`];
  for (const v of voices) {
    opts.push(`<option value="${escapeHtml(v.name)}" ${v.name === current ? "selected" : ""}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`);
  }
  sel.innerHTML = opts.join("");
}
if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = populateVoiceSelect;
}

function pickBestNeuralVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  if (!voices.length) return null;
  if (state.settings.voiceName) {
    const exact = voices.find((v) => v.name === state.settings.voiceName);
    if (exact) return exact;
  }
  const lang = state.settings.language === "hinglish" ? "en-IN" : (state.settings.language || "en-IN");
  const preferred = [
    /aria online.*natural/i, /neerja online.*natural/i, /jenny online.*natural/i,
    /ryan online.*natural/i, /guy online.*natural/i, /natural/i, /neural/i, /google/i,
  ];
  for (const rx of preferred) {
    const match = voices.find((v) => rx.test(v.name) && v.lang.startsWith(lang.slice(0, 2)));
    if (match) return match;
  }
  return voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith("en")) || voices[0];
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
  const clean = cleanSpeechText(text);
  if (!clean) return;

  if (state.settings.ttsProvider === "gemini" && !state.settings.offlineMode && state.keyConfigured) {
    try {
      const voiceMap = { calm: "Kore", warm: "Aoede", deep: "Charon", cyber: "Fenrir" };
      const chosenVoice = GEMINI_VOICES.some((v) => v.name === state.settings.voiceName)
        ? state.settings.voiceName
        : (voiceMap[state.settings.voiceProfile] || "Kore");
      const r = await fetch("/api/tts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, voiceName: chosenVoice }),
      });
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
  const profiles = {
    calm: { rate: 0.98, pitch: 0.95 },
    warm: { rate: 1.02, pitch: 1.03 },
    deep: { rate: 0.94, pitch: 0.82 },
    cyber: { rate: 1.08, pitch: 0.9 },
  };
  const cfg = profiles[state.settings.voiceProfile] || profiles.calm;
  const bestVoice = pickBestNeuralVoice();
  const u = new SpeechSynthesisUtterance(clean);
  if (bestVoice) u.voice = bestVoice;
  u.rate = cfg.rate; u.pitch = cfg.pitch;
  u.onstart = () => { setOrbMode("speaking"); $("stopSpeakBtn").classList.remove("hidden"); };
  u.onend = () => stopSpeaking();
  u.onerror = () => stopSpeaking();
  window.speechSynthesis.speak(u);
}

// --- Renderers ---
function renderThreads() {
  const bar = $("threadBar");
  const chips = (state.threads || []).slice(0, 5).map((t) =>
    `<button class="thread-chip ${t.id === state.activeThreadId ? "active" : ""}" onclick="switchThread('${t.id}')">${escapeHtml(t.title)}</button>`
  );
  chips.push(`<button class="thread-chip" onclick="newThread()">+ New</button>`);
  bar.innerHTML = chips.join("");
}

function renderLogs() {
  const rows = (state.actions || []).slice(0, 12).map((a) => {
    const t = new Date(a.time).toLocaleTimeString([], { hour12: false });
    const cls = a.status === "error" || a.status === "blocked" ? "t-warn" : "t-info";
    return `<div class="log-row">${t} <span class="${cls}">[${escapeHtml(a.status.toUpperCase())}]</span> ${escapeHtml(a.tool)}: ${escapeHtml(String(a.result).slice(0, 48))}</div>`;
  });
  $("logsList").innerHTML = rows.length ? rows.join("") : `<div class="log-row"><span class="t-info">[INFO]</span> GROOT v2.0 online</div>`;
}

function renderMessages(streamingText = null) {
  const box = $("messages");
  if (!state.history.length && streamingText === null) {
    box.innerHTML = `<div class="msg assistant"><div class="msg-meta">GROOT v2.0 · ready</div><div class="msg-text">Hello! I am <strong>GROOT v2.0</strong>.<br/>• Smart Auto Model Router active<br/>• Press <code>Ctrl+K</code> for Command Palette<br/>• Drop any file here to analyze<br/>• Smooth Neural Voice enabled</div></div>`;
    return;
  }
  const items = state.history.map((m, i) => {
    const time = m.time ? new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const meta = m.role === "user" ? `You · ${time}` : `GROOT · ${m.meta || state.settings.model} · ${time}`;
    const pills = (m.tools || []).map((t) => `<span class="tool-pill">${escapeHtml(t.name)}</span>`).join("");
    const acts = m.role === "assistant" ? `<div class="msg-actions"><button class="msg-act-btn" onclick="copyMsg(${i})">Copy</button><button class="msg-act-btn" onclick="speakMsg(${i})">Speak</button></div>` : "";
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
  renderThreads();
  renderLogs();

  const activeTimers = (state.timers || []).filter((t) => !t.done);
  $("tab-routines").innerHTML = `
    <div class="section-title">Quick Timers</div>
    <div class="inline-form"><input id="timerMins" type="number" min="1" value="5" style="width:70px" /><input id="timerLabel" type="text" placeholder="Label" /><button class="mini-btn" onclick="startQuickTimer()">Start</button></div>
    ${activeTimers.map((t) => `<div class="list-item"><div><strong>${escapeHtml(t.label)}</strong><small>${Math.max(0, Math.round((t.endAt - Date.now()) / 1000))}s left</small></div><button class="mini-btn" onclick="deleteTimer('${t.id}')">Cancel</button></div>`).join("") || '<div class="empty-note">No active timers.</div>'}
    <div class="section-title">Routines / Macros</div>
    ${state.routines.map((r) => `<div class="list-item"><div><strong>${escapeHtml(r.name)}</strong><small>Say "${escapeHtml(r.trigger)}"</small></div><button class="mini-btn" onclick="runRoutine('${escapeHtml(r.name)}')">Run</button></div>`).join("")}
    <div class="section-title">Loaded Skills (${(state.skills || []).length})</div>
    ${(state.skills || []).map((s) => `<div class="list-item"><div><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.description)}</small></div></div>`).join("") || '<div class="empty-note">Drop .mjs files into groot/skills/</div>'}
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
    <div class="section-title">Live JS Code Runner</div>
    <textarea id="codeInput" class="box-input" rows="3" style="font-family:monospace">console.log("Hi from GROOT!");\n[1,2,3,4].reduce((a,b)=>a+b,0)</textarea>
    <div class="inline-form"><button class="mini-btn" onclick="runJsSandbox()">▶ Run JS</button><button class="mini-btn" onclick="navigator.clipboard?.writeText($('codeInput').value)">Copy</button></div>
    <div id="codeOut" class="output-box hidden"></div>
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
  $("setProvider").value = state.settings.provider || "gemini";
  $("setLang").value = state.settings.language || "en-IN";
  $("setPersona").value = state.settings.persona || "groot";
  $("setVoiceProfile").value = state.settings.voiceProfile || "calm";
  $("setChime").value = state.settings.chimePack || "cyber";
  $("setTts").value = state.settings.ttsProvider || "browser";
  populateVoiceSelect();
  $("chkProactive").checked = Boolean(state.settings.proactiveAlerts);
  $("chkClipboard").checked = Boolean(state.settings.clipboardWatch);
  $("chkAutostart").checked = Boolean(state.autoStart?.enabled);
  $("setModel").innerHTML = (state.availableModels || []).map((m) => `<option value="${m}" ${m === state.settings.model ? "selected" : ""}>${m}</option>`).join("");
  const oModels = state.ollama?.models?.length ? state.ollama.models : ["llama3.2:3b"];
  $("setOllamaModel").innerHTML = oModels.map((m) => `<option value="${m}" ${m === state.settings.ollamaModel ? "selected" : ""}>${m}</option>`).join("");
  $("ollamaStatus").textContent = state.ollama?.running ? `Ollama ONLINE (${state.ollama.models.length} model(s))` : "Ollama offline";
  $("keyStatus").textContent = `Keys — Gemini:${state.providers?.gemini ? "✓" : "✗"} Groq:${state.providers?.groq ? "✓" : "✗"} OpenRouter:${state.providers?.openrouter ? "✓" : "✗"} OpenAI:${state.providers?.openai ? "✓" : "✗"}`;
}

// --- Command Palette (Ctrl+K) ---
const PALETTE_ITEMS = [
  { label: "Morning Brief", hint: "Alt+B", fn: () => $("btnBrief").click() },
  { label: "Daily End-of-Day Wrap-Up", hint: "Summary", fn: () => $("btnWrap").click() },
  { label: "Read Screen (Vision)", hint: "Alt+S", fn: () => $("btnScreen").click() },
  { label: "Camera Vision", hint: "Webcam", fn: () => $("btnCamera").click() },
  { label: "Push-to-Talk Voice", hint: "Alt+M", fn: () => startPushToTalk() },
  { label: "Toggle Offline / Auto Mode", hint: "Ollama", fn: () => $("offlineToggle").click() },
  { label: "Toggle Focus Ambient Audio", hint: "Brown Noise", fn: () => toggleAmbient() },
  { label: "Cycle Hologram Theme", hint: "7 Colors", fn: () => $("themeCycleBtn").click() },
  { label: "Open Control Center", hint: "Drawer", fn: () => $("drawer").classList.remove("hidden") },
  { label: "New Chat Thread", hint: "Multi-Chat", fn: () => window.newThread() },
  { label: "Flip a Coin (Skill)", hint: "Plugin", fn: () => sendMessage("flip a coin") },
  { label: "Start 25-min Pomodoro", hint: "Focus", fn: () => sendMessage("start a 25 minute focus session") },
  { label: "Power Off GROOT", hint: "Shutdown", fn: () => $("powerBtn").click() },
];
function openPalette() {
  $("paletteModal").classList.remove("hidden");
  $("paletteInput").value = "";
  renderPalette("");
  setTimeout(() => $("paletteInput").focus(), 30);
}
function renderPalette(q) {
  const ql = q.toLowerCase();
  const hits = PALETTE_ITEMS.filter((i) => i.label.toLowerCase().includes(ql) || i.hint.toLowerCase().includes(ql));
  $("paletteList").innerHTML = hits.map((i, idx) => `<div class="palette-item" data-pidx="${idx}"><span>${escapeHtml(i.label)}</span><small>${escapeHtml(i.hint)}</small></div>`).join("");
  $("paletteList").querySelectorAll(".palette-item").forEach((el) => {
    el.addEventListener("click", () => { $("paletteModal").classList.add("hidden"); hits[Number(el.dataset.pidx)].fn(); });
  });
}
$("paletteInput").addEventListener("input", (e) => renderPalette(e.target.value));
$("paletteBtn").addEventListener("click", openPalette);

// --- API ---
async function fetchState() {
  state = await (await fetch("/api/state")).json();
  renderMessages(); renderApproval(); renderDrawer(); pollMetrics(); pollTicker();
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

// --- Drag-and-Drop File Analysis (#16) ---
const dropZone = $("chatDropZone"), dropOverlay = $("dropOverlay");
dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropOverlay.classList.remove("hidden"); });
dropZone.addEventListener("dragleave", (e) => { if (e.target === dropZone) dropOverlay.classList.add("hidden"); });
dropZone.addEventListener("drop", async (e) => {
  e.preventDefault(); dropOverlay.classList.add("hidden");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  if (file.type.startsWith("image/")) {
    const reader = new FileReader();
    reader.onload = async () => {
      setOrbMode("thinking");
      const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: reader.result, mimeType: file.type, question: `Analyze this dropped image (${file.name}).` }) });
      const d = await r.json(); if (d.state) { state = d.state; renderMessages(); speak(d.reply); } setOrbMode("idle");
    };
    reader.readAsDataURL(file);
  } else {
    const text = (await file.text()).slice(0, 4500);
    sendMessage(`Analyze this file "${file.name}":\n\n${text}`);
  }
});

// --- Global Handlers ---
window.switchThread = async (id) => { state = (await (await fetch("/api/threads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "switch", id }) })).json()).state; renderMessages(); renderDrawer(); };
window.newThread = async () => { const title = prompt("New chat name:", `Chat ${state.threads.length + 1}`); if (!title) return; state = (await (await fetch("/api/threads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "new", title }) })).json()).state; renderMessages(); renderDrawer(); };
window.copyMsg = (i) => { const m = state.history[i]; if (m) navigator.clipboard?.writeText(m.text).then(() => showToast("Copied!")); };
window.speakMsg = (i) => { const m = state.history[i]; if (m) speak(m.text); };
window.runJsSandbox = async () => {
  const out = $("codeOut"); out.classList.remove("hidden");
  try {
    const d = await (await fetch("/api/run-js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: $("codeInput").value }) })).json();
    out.textContent = [...(d.logs || []), d.result ? `=> ${d.result}` : ""].filter(Boolean).join("\n") || "(no output)";
  } catch (e) { out.textContent = `Error: ${e.message}`; }
};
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
  const out = $("writerOut"); out.textContent = "Drafting..."; out.classList.remove("hidden");
  try { const d = await (await fetch("/api/writer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: $("writerInput").value, tone: $("writerTone").value }) })).json(); out.textContent = d.draft || d.error; } catch (e) { out.textContent = `Error: ${e.message}`; }
};
window.loadInspector = async () => { const d = await (await fetch("/api/inspector")).json(); $("inspectorOut").textContent = `PROCESSES:\n${d.processes}\n\nSTARTUP:\n${d.startup}`; $("inspectorOut").classList.remove("hidden"); };
window.runPilotInspect = async () => { const d = await (await fetch("/api/pilot")).json(); $("inspectorOut").textContent = d.message; $("inspectorOut").classList.remove("hidden"); };

// --- Terminal & Panel Collapse ---
$("termForm").addEventListener("submit", async (e) => {
  e.preventDefault(); const cmd = $("termInput").value.trim(); if (!cmd) return; $("termInput").value = "";
  const out = $("termOut");
  if (cmd.toLowerCase() === "clear") { out.textContent = "groot@windows:~$ "; return; }
  const d = await (await fetch("/api/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd }) })).json();
  out.textContent += `\ngroot@windows:~$ ${cmd}\n${d.output}`; out.scrollTop = out.scrollHeight;
});
document.querySelectorAll(".panel-head .panel-dots").forEach((dots) => {
  dots.style.cursor = "pointer";
  dots.addEventListener("click", () => dots.closest(".panel")?.classList.toggle("collapsed"));
});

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

// --- Custom Keyboard Shortcuts (#7) ---
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
  else if (e.altKey && e.key.toLowerCase() === "m") { e.preventDefault(); startPushToTalk(); }
  else if (e.altKey && e.key.toLowerCase() === "b") { e.preventDefault(); $("btnBrief").click(); }
  else if (e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); $("btnScreen").click(); }
  else if (e.key === "Escape") {
    $("paletteModal").classList.add("hidden");
    $("drawer").classList.add("hidden");
  }
});

// --- Events ---
const THEMES = ["cyan", "groot", "violet", "red", "gold", "rose", "ice"];
$("themeCycleBtn").addEventListener("click", () => saveSettings({ theme: THEMES[(THEMES.indexOf(state.settings.theme || "cyan") + 1) % THEMES.length] }));
$("ambientBtn").addEventListener("click", toggleAmbient);
$("fullscreenBtn").addEventListener("click", () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); });
$("powerBtn").addEventListener("click", async () => {
  stopSpeaking();
  if (wakeRecognition) { wakeRecognition.onend = null; wakeRecognition.stop(); }
  try { await fetch("/api/shutdown", { method: "POST" }); } catch {}
  document.body.innerHTML = `<div style="height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#04070f;color:#eaf6ff;font-family:'Segoe UI',sans-serif;text-align:center;"><div style="font-size:2.4rem;color:#ef4444;">⏻</div><h1 style="letter-spacing:0.24em;">GROOT OFFLINE</h1><p style="color:#7ea0be;">Server stopped cleanly. Double-click <strong>GROOT</strong> on Desktop to turn back ON.</p></div>`;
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
$("btnWrap").addEventListener("click", async () => { const d = await (await fetch("/api/wrapup")).json(); state.history.push({ role: "assistant", text: d.reply, time: new Date().toISOString(), meta: "wrap-up" }); renderMessages(); speak(d.reply); });
$("btnScreen").addEventListener("click", async () => { setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "screen", question: "Describe what is on my screen concisely." }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("btnCamera").addEventListener("click", async () => { try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); $("camVideo").srcObject = camStream; $("cameraModal").classList.remove("hidden"); } catch (e) { showToast(e.message); } });
$("camClose").addEventListener("click", () => { camStream?.getTracks().forEach((t) => t.stop()); camStream = null; $("cameraModal").classList.add("hidden"); });
$("camSnap").addEventListener("click", async () => { const v = $("camVideo"), c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480; c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); const b64 = c.toDataURL("image/jpeg", 0.8), q = $("camQuestion").value.trim() || "What do you see?"; $("camClose").click(); setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: b64, question: q }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("openWizardBtn").addEventListener("click", () => $("setupModal").classList.remove("hidden"));
$("wizSkip").addEventListener("click", async () => { state = (await (await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offlineMode: true, userName: $("wizName").value || "Boss" }) })).json()).state; renderDrawer(); $("setupModal").classList.add("hidden"); });
$("wizSave").addEventListener("click", async () => {
  state = (await (await fetch("/api/setup", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userName: $("wizName").value.trim() || "Boss", city: $("wizCity").value.trim() || "Delhi",
      geminiApiKey: $("wizKey").value.trim(), groqApiKey: $("wizGroq").value.trim(),
      openrouterApiKey: $("wizOr").value.trim(), openaiApiKey: $("wizOai").value.trim(),
      telegramBotToken: $("wizTgToken").value.trim(), telegramChatId: $("wizTgChat").value.trim(),
      gmailAddress: $("wizGmail").value.trim(), gmailAppPassword: $("wizGmailPass").value.trim(),
      offlineMode: false,
    }),
  })).json()).state;
  renderDrawer(); $("setupModal").classList.add("hidden"); showToast("Saved!");
});
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active")); document.querySelectorAll(".tab-pane").forEach((x) => x.classList.remove("active")); t.classList.add("active"); $(`tab-${t.dataset.tab}`).classList.add("active"); }));
document.querySelectorAll("[data-set-theme]").forEach((b) => b.addEventListener("click", () => saveSettings({ theme: b.dataset.setTheme })));
$("setTts").addEventListener("change", populateVoiceSelect);
$("testVoiceBtn").addEventListener("click", async () => {
  await saveSettings({
    ttsProvider: $("setTts").value,
    voiceName: $("setVoiceName").value,
    voiceProfile: $("setVoiceProfile").value,
    voiceEnabled: true,
  });
  speak(`Hello ${state.settings.userName || "Boss"}, I am Groot. This is how my new voice sounds.`);
});

$("saveSettingsBtn").addEventListener("click", async () => {
  await saveSettings({
    userName: $("setUserName").value.trim() || "Boss", city: $("setCity").value.trim() || "Delhi",
    provider: $("setProvider").value, model: $("setModel").value, ollamaModel: $("setOllamaModel").value,
    language: $("setLang").value, persona: $("setPersona").value, voiceProfile: $("setVoiceProfile").value,
    voiceName: $("setVoiceName").value,
    chimePack: $("setChime").value, ttsProvider: $("setTts").value,
    proactiveAlerts: $("chkProactive").checked, clipboardWatch: $("chkClipboard").checked,
  });
  await fetch("/api/autostart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enable: $("chkAutostart").checked }) });
  showToast("Settings saved!");
});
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
