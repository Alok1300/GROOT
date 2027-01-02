// GROOT v2.0 Command Center Frontend (Living Hologram + Dock + Gear Settings + All Features)
const $ = (id) => document.getElementById(id);

let state = {
  memories: [], reminders: [], timers: [], routines: [], habits: [],
  expenses: [], notes: [], clipboard: [], pomodoroSessions: [],
  appUsage: {}, journal: [], docs: [], skills: [], threads: [],
  activeThreadId: "main", history: [], actions: [], pendingAction: null,
  providers: {},
  settings: {
    userName: "Boss", city: "Delhi", provider: "gemini", model: "auto",
    ollamaModel: "llama3.2:3b", offlineMode: false, theme: "cyan",
    language: "en-IN", persona: "groot", voiceEnabled: true, voiceName: "",
    voiceProfile: "calm", chimePack: "cyber", ttsProvider: "browser",
    wakeWordEnabled: false, proactiveAlerts: true, clipboardWatch: false, setupCompleted: false,
  },
  ollama: { running: false, models: [] },
  battery: { available: false },
  autoStart: { supported: false, enabled: false },
  availableModels: ["auto", "gemini-flash-latest", "gemini-pro-latest", "gemini-3.5-flash-lite"],
  keyConfigured: false,
};

let orbMode = "standby";
let recognition = null, isRecording = false, wakeRecognition = null, camStream = null, activeAudio = null;
let ambientNode = null, ambientCtx = null;
const cpuHist = Array(24).fill(12), ramHist = Array(24).fill(50);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

function escapeHtml(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function highlightCode(code) {
  let s = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  s = s.replace(/(\/\/[^\n]*)/g, '<span class="tok-cmt">$1</span>');
  s = s.replace(/(&quot;[^&]*&quot;|'[^']*'|`[^`]*`)/g, '<span class="tok-str">$1</span>');
  s = s.replace(/\b(const|let|var|function|return|if|else|for|while|async|await|import|export|class|def|try|catch)\b/g, '<span class="tok-kw">$1</span>');
  s = s.replace(/\b(\d+)\b/g, '<span class="tok-num">$1</span>');
  return s;
}
function renderMarkdown(raw) {
  let h = escapeHtml(raw);
  h = h.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_, c) => `<pre><code>${highlightCode(c.trim())}</code></pre>`);
  h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  h = h.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  h = h.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return h.replace(/\n/g, "<br/>");
}

function setOrbMode(mode) {
  const prev = orbMode;
  orbMode = mode;
  const label = mode === "idle" ? "STANDBY" : mode.toUpperCase();
  $("orbStateText").textContent = label;
  const frame = $("orbClickArea");
  frame.classList.remove("listening", "thinking", "speaking");
  if (mode === "listening" || mode === "thinking" || mode === "speaking") frame.classList.add(mode);
  document.body.classList.toggle("ai-active", mode === "listening" || mode === "thinking" || mode === "speaking");
  if (prev !== mode && mode !== "idle") {
    frame.classList.remove("state-flash"); void frame.offsetWidth; frame.classList.add("state-flash");
  }
}

// --- Dock & Panel Visibility Controls ---
function updatePanelCount() {
  const open = document.querySelectorAll("[data-panel]:not(.hidden-panel)").length;
  $("panelCount").textContent = String(open);
}
document.querySelectorAll("[data-dock]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.dock;
    const panel = document.querySelector(`[data-panel="${key}"]`);
    if (!panel) return;
    const hidden = panel.classList.toggle("hidden-panel");
    btn.classList.toggle("active", !hidden);
    updatePanelCount();
  });
});
document.querySelectorAll(".p-ctrl i").forEach((ico) => {
  ico.addEventListener("click", () => {
    const panel = ico.closest("[data-panel]");
    if (!panel) return;
    if (ico.dataset.act === "min") panel.classList.toggle("collapsed");
    else if (ico.dataset.act === "hide") {
      panel.classList.add("hidden-panel");
      document.querySelector(`[data-dock="${panel.dataset.panel}"]`)?.classList.remove("active");
      updatePanelCount();
    }
  });
});
$("resetLayoutBtn").addEventListener("click", () => {
  document.querySelectorAll("[data-panel]").forEach((p) => p.classList.remove("hidden-panel", "collapsed"));
  document.querySelectorAll("[data-dock]").forEach((b) => b.classList.add("active"));
  updatePanelCount();
  showToast("Layout reset!");
});

// --- Live Metrics & Sparklines ---
function toSpark(arr) {
  return arr.map((v, i) => `${((i / (arr.length - 1)) * 240).toFixed(1)},${(40 - (Math.min(100, Math.max(0, v)) / 100) * 34).toFixed(1)}`).join(" ");
}
async function pollMetrics() {
  try {
    const r = await fetch("/api/metrics");
    if (!r.ok) throw new Error();
    const m = await r.json();
    $("hostPill").textContent = "● HOST ONLINE"; $("hostPill").classList.remove("offline");
    $("resPill").textContent = "● LIVE";
    $("vCpu").textContent = `${m.cpu}%`; $("bCpu").style.width = `${m.cpu}%`;
    $("vRam").textContent = `${m.ram}%`; $("bRam").style.width = `${m.ram}%`;
    $("vDisk").textContent = `${m.disk}%`; $("bDisk").style.width = `${m.disk}%`;
    const netMs = m.net?.online ? m.net.ms : 0;
    $("vNet").textContent = m.net?.online ? `${netMs} ms` : "OFF";
    $("bNet").style.width = m.net?.online ? `${Math.min(100, Math.max(15, 100 - netMs / 5))}%` : "0%";
    $("overviewSub").textContent = `${m.hostname} · ${m.ramUsedGb}/${m.ramTotalGb} GB · Up ${m.uptimeHrs}h${m.battery?.available ? " · Bat " + m.battery.percent + "%" : ""}`;
    cpuHist.push(m.cpu); cpuHist.shift(); ramHist.push(m.ram); ramHist.shift();
    $("sparkCpu").setAttribute("points", toSpark(cpuHist));
    $("sparkRam").setAttribute("points", toSpark(ramHist));
    $("procList").innerHTML = (m.processes || []).slice(0, 4).map((p) => `<div class="proc-row"><span>${escapeHtml(p.Name)}</span><span>${p.RAM} MB</span></div>`).join("");
  } catch {
    $("hostPill").textContent = "● HOST OFFLINE"; $("hostPill").classList.add("offline");
    $("resPill").textContent = "● OFFLINE";
  }
}
async function pollTicker() {
  try {
    const t = await (await fetch("/api/ticker")).json();
    $("tickStrip").textContent = `USD/INR ${t.usdInr || "--"} · BTC $${t.btcUsd || "--"}`;
  } catch {}
}
setInterval(pollMetrics, 3000);
setInterval(pollTicker, 300000);

// --- Audio & Voices ---
function playChime() {
  try {
    const pack = state.settings.chimePack || "cyber";
    if (pack === "minimal") return;
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.connect(g); g.connect(ac.destination);
    const map = { cyber: [580, 880, "sine", 0.06], soft: [440, 554, "triangle", 0.05], jarvis: [523, 784, "sine", 0.06] };
    const [f1, f2, type, vol] = map[pack] || map.cyber;
    osc.type = type; osc.frequency.value = f1; g.gain.value = vol; osc.start();
    setTimeout(() => { osc.frequency.value = f2; }, 110);
    setTimeout(() => { osc.stop(); ac.close(); }, 280);
  } catch {}
}
function toggleAmbient() {
  if (ambientNode) { try { ambientNode.stop(); ambientCtx.close(); } catch {} ambientNode = null; ambientCtx = null; $("ambientBtn").classList.remove("active"); showToast("Focus audio OFF"); return; }
  ambientCtx = new (window.AudioContext || window.webkitAudioContext)();
  const buf = ambientCtx.createBuffer(1, ambientCtx.sampleRate * 2, ambientCtx.sampleRate), out = buf.getChannelData(0);
  let last = 0; for (let i = 0; i < out.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; out[i] = last * 0.25; }
  ambientNode = ambientCtx.createBufferSource(); ambientNode.buffer = buf; ambientNode.loop = true;
  const g = ambientCtx.createGain(); g.gain.value = 0.25; ambientNode.connect(g); g.connect(ambientCtx.destination); ambientNode.start();
  $("ambientBtn").classList.add("active"); showToast("Focus Brown-Noise ON");
}
function showToast(text) {
  const el = $("alertToast"); el.textContent = text; el.classList.remove("hidden"); playChime();
  window.pushNotification?.(text);
  if ("Notification" in window && Notification.permission === "granted") new Notification("GROOT", { body: text });
  setTimeout(() => el.classList.add("hidden"), 4500);
}

const GEMINI_VOICES = [
  { name: "Kore", label: "Kore — Calm & Clear" }, { name: "Aoede", label: "Aoede — Warm & Smooth" },
  { name: "Charon", label: "Charon — Deep & Rich" }, { name: "Fenrir", label: "Fenrir — Bold & Cyber" },
  { name: "Puck", label: "Puck — Friendly & Upbeat" }, { name: "Leda", label: "Leda — Soft & Natural" },
  { name: "Orus", label: "Orus — Confident & Firm" }, { name: "Zephyr", label: "Zephyr — Bright & Crisp" },
];
function populateVoiceSelect() {
  const sel = $("setVoiceName"); if (!sel) return;
  const provider = $("setTts")?.value || state.settings.ttsProvider || "browser";
  const current = state.settings.voiceName || "";
  if (provider === "gemini") {
    sel.innerHTML = GEMINI_VOICES.map((v) => `<option value="${v.name}" ${v.name === current ? "selected" : ""}>${v.label}</option>`).join("");
    return;
  }
  const voices = (window.speechSynthesis?.getVoices?.() || []).slice().sort((a, b) => (/natural|neural|online/i.test(a.name) ? 0 : 1) - (/natural|neural|online/i.test(b.name) ? 0 : 1) || a.name.localeCompare(b.name));
  sel.innerHTML = [`<option value="">Auto (Best Natural Voice)</option>`, ...voices.map((v) => `<option value="${escapeHtml(v.name)}" ${v.name === current ? "selected" : ""}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`)].join("");
}
if ("speechSynthesis" in window) window.speechSynthesis.onvoiceschanged = populateVoiceSelect;

function stopSpeaking() {
  window.speechSynthesis?.cancel();
  if (activeAudio) { activeAudio.pause(); activeAudio = null; }
  $("stopSpeakBtn").classList.add("hidden"); setOrbMode("idle");
  window.showCaption?.("");
}
function cleanSpeechText(t) { return String(t || "").replace(/```[\s\S]*?```/g, " code snippet ").replace(/`([^`]+)`/g, "$1").replace(/https?:\/\/\S+/g, "link").replace(/[*_#>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 600); }
function pcmToWavUrl(b64, rate = 24000) {
  const bin = atob(b64), len = bin.length, buf = new ArrayBuffer(44 + len), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + len, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, len, true); for (let i = 0; i < len; i++) v.setUint8(44 + i, bin.charCodeAt(i));
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}
async function speak(text) {
  if (!state.settings.voiceEnabled) return;
  stopSpeaking();
  const clean = cleanSpeechText(text); if (!clean) return;
  if (state.settings.ttsProvider === "gemini" && !state.settings.offlineMode && state.keyConfigured) {
    try {
      const voiceMap = { calm: "Kore", warm: "Aoede", deep: "Charon", cyber: "Fenrir" };
      const chosen = GEMINI_VOICES.some((v) => v.name === state.settings.voiceName) ? state.settings.voiceName : (voiceMap[state.settings.voiceProfile] || "Kore");
      const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: clean, voiceName: chosen }) });
      if (r.ok) {
        const audio = await r.json(), url = pcmToWavUrl(audio.data);
        activeAudio = new Audio(url); setOrbMode("speaking"); $("stopSpeakBtn").classList.remove("hidden");
        activeAudio.onended = () => { stopSpeaking(); URL.revokeObjectURL(url); };
        await activeAudio.play(); return;
      }
    } catch {}
  }
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices?.() || [];
  let v = state.settings.voiceName ? voices.find((x) => x.name === state.settings.voiceName) : null;
  if (!v) v = voices.find((x) => /natural|neural|online/i.test(x.name)) || voices.find((x) => x.lang.startsWith("en")) || voices[0];
  const prof = { calm: [0.98, 0.95], warm: [1.02, 1.03], deep: [0.94, 0.82], cyber: [1.08, 0.9] }[state.settings.voiceProfile] || [0.98, 0.95];
  const u = new SpeechSynthesisUtterance(clean); if (v) u.voice = v; u.rate = prof[0]; u.pitch = prof[1];
  u.onstart = () => { setOrbMode("speaking"); $("stopSpeakBtn").classList.remove("hidden"); window.showCaption?.(clean); };
  u.onend = () => stopSpeaking(); u.onerror = () => stopSpeaking();
  window.speechSynthesis.speak(u);
}

// --- Renderers ---
function renderThreads() {
  const chips = (state.threads || []).slice(0, 4).map((t) => `<button class="thread-chip ${t.id === state.activeThreadId ? "active" : ""}" onclick="switchThread('${t.id}')">${escapeHtml(t.title)}</button>`);
  chips.push(`<button class="thread-chip" onclick="newThread()">+</button>`);
  $("threadBar").innerHTML = chips.join("");
}
function renderLogs() {
  const rows = (state.actions || []).slice(0, 10).map((a) => `<div class="log-row">${new Date(a.time).toLocaleTimeString([], { hour12: false })} <span class="${a.status === "error" || a.status === "blocked" ? "t-warn" : "t-info"}">[${escapeHtml(a.status.toUpperCase())}]</span> ${escapeHtml(a.tool)}: ${escapeHtml(String(a.result).slice(0, 42))}</div>`);
  $("logsList").innerHTML = rows.length ? rows.join("") : `<div class="log-row"><span class="t-info">[INFO]</span> Stream connected. Systems ready.</div>`;
}
function renderMessages(streaming = null) {
  const box = $("messages");
  if (!state.history.length && streaming === null) {
    box.innerHTML = `<div class="msg assistant"><div class="msg-meta">GROOT · ready</div><div class="msg-text">Hello! I am <strong>GROOT</strong>. Pick a quick starter below or ask anything:</div>
      <div class="starter-grid">
        <button class="starter-card" onclick="sendQuick('Give me a Morning Brief')">☀️ Morning Brief<small>Weather, news &amp; PC</small></button>
        <button class="starter-card" onclick="sendQuick('Check my PC health and top processes')">💻 PC Health<small>RAM, CPU &amp; apps</small></button>
        <button class="starter-card" onclick="sendQuick('Write a clean JS function to sort an array')">⚡ Code Helper<small>Fast snippets</small></button>
        <button class="starter-card" onclick="sendQuick('Start a 25 minute focus session')">🎯 Focus Timer<small>Pomodoro arc</small></button>
      </div>
    </div>`;
    return;
  }
  const items = state.history.map((m, i) => {
    const t = m.time ? new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const pills = (m.tools || []).map((x) => `<span class="tool-pill">${escapeHtml(x.name)}</span>`).join("");
    const acts = m.role === "assistant"
      ? `<div class="msg-actions"><button class="msg-act-btn" onclick="copyMsg(${i})">Copy</button><button class="msg-act-btn" onclick="speakMsg(${i})">Speak</button><button class="msg-act-btn" onclick="togglePinMsg(this)">Pin</button><button class="msg-act-btn" onclick="retryMsg(${i})">Retry</button></div>`
      : "";
    const isLastAi = m.role === "assistant" && i === state.history.length - 1;
    const chips = isLastAi
      ? `<div class="quick-chips"><button class="q-chip" onclick="sendQuick('Summarize that in 2 short bullets')">Summarize</button><button class="q-chip" onclick="sendQuick('Explain that more simply')">Simpler</button><button class="q-chip" onclick="sendQuick('Give a practical example')">Example</button></div>`
      : "";
    return `<div class="msg ${m.role === "user" ? "user" : "assistant"}"><div class="msg-meta">${m.role === "user" ? `You · ${t}` : `GROOT · ${escapeHtml(m.meta || state.settings.model)} · ${t}`}</div><div class="msg-text">${m.role === "user" ? escapeHtml(m.text) : renderMarkdown(m.text)}</div>${(pills || acts) ? `<div class="msg-foot"><div>${pills}</div>${acts}</div>` : ""}${chips}</div>`;
  });
  if (streaming !== null) items.push(`<div class="msg assistant"><div class="msg-meta">GROOT · streaming...</div><div class="msg-text">${renderMarkdown(streaming || "...")}</div></div>`);
  box.innerHTML = items.join(""); box.scrollTop = box.scrollHeight;
}
window.sendQuick = (t) => sendMessage(t);
window.retryMsg = (i) => {
  for (let j = i - 1; j >= 0; j--) {
    if (state.history[j]?.role === "user") { sendMessage(state.history[j].text); break; }
  }
};
function renderApproval() { $("approvalBanner").classList.toggle("hidden", !state.pendingAction); if (state.pendingAction) $("approvalSummary").textContent = state.pendingAction.summary; }

function renderDrawer() {
  document.body.dataset.theme = state.settings.theme || "cyan";
  $("offlineToggle").textContent = state.settings.offlineMode ? "OFFLINE" : "AUTO";
  $("offlineToggle").classList.toggle("active", Boolean(state.settings.offlineMode));
  $("chatModePill").textContent = state.settings.offlineMode ? "● OFFLINE" : "● AUTO";
  $("voiceToggle").textContent = `Voice: ${state.settings.voiceEnabled ? "ON" : "OFF"}`;
  $("voiceToggle").classList.toggle("active", Boolean(state.settings.voiceEnabled));
  setOrbMode(orbMode); renderThreads(); renderLogs();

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

  const activeTimers = (state.timers || []).filter((t) => !t.done);
  window.__grootActiveTimerEnd = activeTimers[0]?.endAt || null;
  window.__grootActiveTimerDur = activeTimers[0]?.durationSec || null;
  $("tab-routines").innerHTML = `
    <div class="section-title">Quick Timers</div>
    <div class="inline-form"><input id="timerMins" type="number" min="1" value="5" style="width:70px" /><input id="timerLabel" type="text" placeholder="Label" /><button class="mini-btn" onclick="startQuickTimer()">Start</button></div>
    ${activeTimers.map((t) => `<div class="list-item"><div><strong>${escapeHtml(t.label)}</strong><small>${Math.max(0, Math.round((t.endAt - Date.now()) / 1000))}s left</small></div><button class="mini-btn" onclick="deleteTimer('${t.id}')">Cancel</button></div>`).join("") || '<div class="empty-note">No active timers.</div>'}
    <div class="section-title">Routines / Macros</div>
    ${state.routines.map((r) => `<div class="list-item"><div><strong>${escapeHtml(r.name)}</strong><small>Say "${escapeHtml(r.trigger)}"</small></div><button class="mini-btn" onclick="runRoutine('${escapeHtml(r.name)}')">Run</button></div>`).join("")}
    <div class="section-title">Loaded Skills (${(state.skills || []).length})</div>
    ${(state.skills || []).map((s) => `<div class="list-item"><div><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.description)}</small></div></div>`).join("")}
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
    <div class="section-title">Expenses (${expTotal.toFixed(0)}) <a class="mini-btn" href="/api/expenses/csv" style="text-decoration:none">CSV</a></div>
    <div class="inline-form"><input id="expAmt" type="number" placeholder="Amt" style="width:70px" /><input id="expNote" type="text" placeholder="Note" /><button class="mini-btn" onclick="addExpense()">Log</button></div>
    ${state.expenses.slice(0, 5).map((e) => `<div class="list-item"><div>${escapeHtml(e.currency)} ${e.amount} — ${escapeHtml(e.note)}</div><button class="mini-btn" onclick="deleteExpense('${e.id}')">✕</button></div>`).join("")}
    <div class="section-title">Clipboard <button class="mini-btn" onclick="snapClipboard()">Capture</button></div>
    ${state.clipboard.slice(0, 5).map((c) => `<div class="list-item"><small>${escapeHtml(c.text.slice(0, 120))}</small></div>`).join("") || '<div class="empty-note">Empty.</div>'}
  `;
  $("tab-tools").innerHTML = `
    <div class="section-title">Local Docs RAG (${state.docs.length})</div>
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
}

// --- Command Palette ---
const PALETTE_ITEMS = [
  { label: "Morning Brief", hint: "Alt+B", fn: () => $("btnBrief").click() },
  { label: "Daily Wrap-Up", hint: "Summary", fn: () => $("btnWrap").click() },
  { label: "Read Screen (Vision)", hint: "Alt+S", fn: () => $("btnScreen").click() },
  { label: "Camera Vision", hint: "Webcam", fn: () => $("btnCamera").click() },
  { label: "Voice Input", hint: "Alt+M", fn: () => startPushToTalk() },
  { label: "Toggle Offline / Auto", hint: "Ollama", fn: () => $("offlineToggle").click() },
  { label: "Toggle Focus Audio", hint: "Brown Noise", fn: () => toggleAmbient() },
  { label: "Open Settings (⚙)", hint: "Drawer", fn: () => $("drawer").classList.remove("hidden") },
  { label: "Reset Layout", hint: "7 Panels", fn: () => $("resetLayoutBtn").click() },
  { label: "New Chat Thread", hint: "Multi-Chat", fn: () => window.newThread() },
  { label: "Power Off GROOT", hint: "Shutdown", fn: () => $("powerBtn").click() },
];
function openPalette() { $("paletteModal").classList.remove("hidden"); $("paletteInput").value = ""; renderPalette(""); setTimeout(() => $("paletteInput").focus(), 20); }
function renderPalette(q) {
  const hits = PALETTE_ITEMS.filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
  $("paletteList").innerHTML = hits.map((i, idx) => `<div class="palette-item" data-pidx="${idx}"><span>${escapeHtml(i.label)}</span><small>${escapeHtml(i.hint)}</small></div>`).join("");
  $("paletteList").querySelectorAll(".palette-item").forEach((el) => el.addEventListener("click", () => { $("paletteModal").classList.add("hidden"); hits[Number(el.dataset.pidx)].fn(); }));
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
  const clean = String(text || "").trim(); if (!clean) return;
  $("chatInput").value = ""; $("sendBtn").disabled = true; setOrbMode("thinking");
  state.history.push({ role: "user", text: clean, time: new Date().toISOString() });
  renderMessages("");
  try {
    const res = await fetch("/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: clean }) });
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let buffer = "", streamed = "", finalReply = "";
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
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
  } finally { $("sendBtn").disabled = false; if (orbMode === "thinking") setOrbMode("idle"); }
}
async function saveSettings(patch = {}) {
  const d = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })).json();
  if (d.state) { state = d.state; renderDrawer(); }
}

// --- Code Runner (Center Bottom Panel) ---
$("runCodeBtn").addEventListener("click", async () => {
  $("codeOut").textContent = "RUNNING...";
  try {
    const d = await (await fetch("/api/run-js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: $("codeInput").value }) })).json();
    $("codeOut").textContent = [...(d.logs || []), d.result ? `=> ${d.result}` : ""].filter(Boolean).join(" | ") || "DONE";
  } catch (e) { $("codeOut").textContent = `ERR: ${e.message}`; }
});
$("copyCodeBtn").addEventListener("click", () => navigator.clipboard?.writeText($("codeInput").value).then(() => showToast("Code copied!")));

// --- Drag-and-Drop ---
const dropZone = $("chatDropZone"), dropOverlay = $("dropOverlay");
dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropOverlay.classList.remove("hidden"); });
dropZone.addEventListener("dragleave", (e) => { if (e.target === dropZone) dropOverlay.classList.add("hidden"); });
dropZone.addEventListener("drop", async (e) => {
  e.preventDefault(); dropOverlay.classList.add("hidden");
  const file = e.dataTransfer?.files?.[0]; if (!file) return;
  if (file.type.startsWith("image/")) {
    const reader = new FileReader();
    reader.onload = async () => {
      setOrbMode("thinking");
      const d = await (await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: reader.result, mimeType: file.type, question: `Analyze ${file.name}` }) })).json();
      if (d.state) { state = d.state; renderMessages(); speak(d.reply); } setOrbMode("idle");
    };
    reader.readAsDataURL(file);
  } else sendMessage(`Analyze "${file.name}":\n\n${(await file.text()).slice(0, 4500)}`);
});

// --- Global Handlers ---
window.switchThread = async (id) => { state = (await (await fetch("/api/threads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "switch", id }) })).json()).state; renderMessages(); renderDrawer(); };
window.newThread = async () => { const title = prompt("New chat name:", `Chat ${state.threads.length + 1}`); if (!title) return; state = (await (await fetch("/api/threads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "new", title }) })).json()).state; renderMessages(); renderDrawer(); };
window.copyMsg = (i) => { const m = state.history[i]; if (m) navigator.clipboard?.writeText(m.text).then(() => showToast("Copied!")); };
window.speakMsg = (i) => { const m = state.history[i]; if (m) speak(m.text); };
window.startQuickTimer = async () => { await fetch("/api/timers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes: Number($("timerMins").value) || 5, label: $("timerLabel").value || "Timer" }) }); fetchState(); };
window.deleteTimer = async (id) => { await fetch(`/api/timers?id=${id}`, { method: "DELETE" }); fetchState(); };
window.runRoutine = async (name) => { const d = await (await fetch("/api/routines", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run", name }) })).json(); state = d.state; renderMessages(); renderDrawer(); speak(d.reply); };
window.deleteMemory = async (id) => { await fetch(`/api/memories?id=${id}`, { method: "DELETE" }); fetchState(); };
window.consolidateMem = async () => { const d = await (await fetch("/api/memories/consolidate", { method: "POST" })).json(); state = d.state; renderDrawer(); showToast(`Consolidated (${d.removed} removed)`); };
window.toggleReminder = async (id) => { await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); fetchState(); };
window.saveBrainDump = async () => { const t = $("journalInput").value.trim(); if (!t) return; state = (await (await fetch("/api/journal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) })).json()).state; renderDrawer(); showToast("Summarized!"); };
window.addHabit = async () => { const n = $("habitInput").value.trim(); if (!n) return; await fetch("/api/habits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", name: n }) }); fetchState(); };
window.toggleHabit = async (id) => { await fetch("/api/habits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "toggle", id }) }); fetchState(); };
window.addExpense = async () => { const a = Number($("expAmt").value); if (!a) return; await fetch("/api/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: a, note: $("expNote").value.trim() }) }); fetchState(); };
window.deleteExpense = async (id) => { await fetch("/api/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id }) }); fetchState(); };
window.snapClipboard = async () => { await fetch("/api/clipboard/snapshot", { method: "POST" }); fetchState(); };
window.runRagSearch = async () => { const d = await (await fetch("/api/docs/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: $("ragQuery").value }) })).json(); $("ragOut").textContent = d.result; $("ragOut").classList.remove("hidden"); };
window.runWriter = async () => { const out = $("writerOut"); out.textContent = "Drafting..."; out.classList.remove("hidden"); const d = await (await fetch("/api/writer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: $("writerInput").value, tone: $("writerTone").value }) })).json(); out.textContent = d.draft || d.error; };
window.loadInspector = async () => { const d = await (await fetch("/api/inspector")).json(); $("inspectorOut").textContent = `PROCESSES:\n${d.processes}\n\nSTARTUP:\n${d.startup}`; $("inspectorOut").classList.remove("hidden"); };
window.runPilotInspect = async () => { const d = await (await fetch("/api/pilot")).json(); $("inspectorOut").textContent = d.message; $("inspectorOut").classList.remove("hidden"); };

// --- Terminal ---
$("termForm").addEventListener("submit", async (e) => {
  e.preventDefault(); const cmd = $("termInput").value.trim(); if (!cmd) return; $("termInput").value = "";
  const out = $("termOut"); if (cmd.toLowerCase() === "clear") { out.textContent = "groot@windows:~$ "; return; }
  const d = await (await fetch("/api/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd }) })).json();
  out.textContent += `\ngroot@windows:~$ ${cmd}\n${d.output}`; out.scrollTop = out.scrollHeight;
});

// --- Voice ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
function startPushToTalk() {
  if (!SpeechRecognition) return showToast("Use Chrome/Edge for voice input.");
  if (isRecording && recognition) { recognition.stop(); return; }
  stopSpeaking();
  recognition = new SpeechRecognition(); recognition.lang = state.settings.language === "hinglish" ? "en-IN" : (state.settings.language || "en-IN");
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

// --- Hotkeys ---
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
  else if (e.altKey && e.key.toLowerCase() === "m") { e.preventDefault(); startPushToTalk(); }
  else if (e.altKey && e.key.toLowerCase() === "b") { e.preventDefault(); $("btnBrief").click(); }
  else if (e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); $("btnScreen").click(); }
  else if (e.key === "Escape") { $("paletteModal").classList.add("hidden"); $("drawer").classList.add("hidden"); }
});

// --- Events ---
$("drawerToggle").addEventListener("click", () => $("drawer").classList.toggle("hidden"));
$("closeDrawer").addEventListener("click", () => $("drawer").classList.add("hidden"));
$("ambientBtn").addEventListener("click", toggleAmbient);
$("fullscreenBtn").addEventListener("click", () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); });
$("powerBtn").addEventListener("click", async () => {
  stopSpeaking(); try { await fetch("/api/shutdown", { method: "POST" }); } catch {}
  document.body.innerHTML = `<div style="height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#050a14;color:#eaf4ff;font-family:'Segoe UI',sans-serif;text-align:center;"><div style="font-size:2.4rem;color:#ef4444;">⏻</div><h1 style="letter-spacing:0.24em;">GROOT OFFLINE</h1><p style="color:#7893b2;">Double-click <strong>GROOT App</strong> on your Desktop to turn back ON.</p></div>`;
  setTimeout(() => { try { window.close(); } catch {} }, 600);
});
$("chatForm").addEventListener("submit", (e) => { e.preventDefault(); sendMessage($("chatInput").value); });
$("micBtn").addEventListener("click", startPushToTalk);
$("orbClickArea").addEventListener("click", startPushToTalk);
$("stopSpeakBtn").addEventListener("click", stopSpeaking);
$("offlineToggle").addEventListener("click", () => saveSettings({ offlineMode: !state.settings.offlineMode }));
$("wakeToggle").addEventListener("click", toggleWakeWord);
$("voiceToggle").addEventListener("click", () => saveSettings({ voiceEnabled: !state.settings.voiceEnabled }));
$("btnBrief").addEventListener("click", async () => { setOrbMode("thinking"); const d = await (await fetch("/api/brief")).json(); state = d.state; state.history.push({ role: "assistant", text: d.reply, time: new Date().toISOString(), meta: "morning-brief" }); renderMessages(); renderDrawer(); speak(d.reply); });
$("btnWrap").addEventListener("click", async () => { const d = await (await fetch("/api/wrapup")).json(); state.history.push({ role: "assistant", text: d.reply, time: new Date().toISOString(), meta: "wrap-up" }); renderMessages(); speak(d.reply); });
$("btnScreen").addEventListener("click", async () => { setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "screen", question: "Describe what is on my screen concisely." }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("btnCamera").addEventListener("click", async () => { try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); $("camVideo").srcObject = camStream; $("cameraModal").classList.remove("hidden"); } catch (e) { showToast(e.message); } });
$("camClose").addEventListener("click", () => { camStream?.getTracks().forEach((t) => t.stop()); camStream = null; $("cameraModal").classList.add("hidden"); });
$("camSnap").addEventListener("click", async () => { const v = $("camVideo"), c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480; c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); const b64 = c.toDataURL("image/jpeg", 0.8), q = $("camQuestion").value.trim() || "What do you see?"; $("camClose").click(); setOrbMode("thinking"); try { const r = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: b64, question: q }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); state = d.state; renderMessages(); speak(d.reply); } catch (e) { showToast(e.message); } setOrbMode("idle"); });
$("openWizardBtn").addEventListener("click", () => $("setupModal").classList.remove("hidden"));
$("wizSkip").addEventListener("click", async () => { state = (await (await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offlineMode: true, userName: $("wizName").value || "Boss" }) })).json()).state; renderDrawer(); $("setupModal").classList.add("hidden"); });
$("wizSave").addEventListener("click", async () => { state = (await (await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userName: $("wizName").value.trim() || "Boss", city: $("wizCity").value.trim() || "Delhi", geminiApiKey: $("wizKey").value.trim(), groqApiKey: $("wizGroq").value.trim(), openrouterApiKey: $("wizOr").value.trim(), openaiApiKey: $("wizOai").value.trim(), telegramBotToken: $("wizTgToken").value.trim(), telegramChatId: $("wizTgChat").value.trim(), gmailAddress: $("wizGmail").value.trim(), gmailAppPassword: $("wizGmailPass").value.trim(), offlineMode: false }) })).json()).state; renderDrawer(); $("setupModal").classList.add("hidden"); showToast("Saved!"); });
document.querySelectorAll(".sc-card[data-prompt]").forEach((b) => b.addEventListener("click", () => sendMessage(b.dataset.prompt)));
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active")); document.querySelectorAll(".tab-pane").forEach((x) => x.classList.remove("active")); t.classList.add("active"); $(`tab-${t.dataset.tab}`).classList.add("active"); }));
document.querySelectorAll("[data-set-theme]").forEach((b) => b.addEventListener("click", () => { window.triggerThemeRipple?.(); saveSettings({ theme: b.dataset.setTheme }); }));
$("setTts").addEventListener("change", populateVoiceSelect);
$("testVoiceBtn").addEventListener("click", async () => { await saveSettings({ ttsProvider: $("setTts").value, voiceName: $("setVoiceName").value, voiceProfile: $("setVoiceProfile").value, voiceEnabled: true }); speak(`Hello ${state.settings.userName || "Boss"}, I am Groot. This is my new voice.`); });
$("saveSettingsBtn").addEventListener("click", async () => {
  await saveSettings({ userName: $("setUserName").value.trim() || "Boss", city: $("setCity").value.trim() || "Delhi", provider: $("setProvider").value, model: $("setModel").value, ollamaModel: $("setOllamaModel").value, language: $("setLang").value, persona: $("setPersona").value, voiceProfile: $("setVoiceProfile").value, voiceName: $("setVoiceName").value, chimePack: $("setChime").value, ttsProvider: $("setTts").value, proactiveAlerts: $("chkProactive").checked, clipboardWatch: $("chkClipboard").checked });
  await fetch("/api/autostart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enable: $("chkAutostart").checked }) });
  showToast("Settings saved!");
});
$("clearHistoryBtn").addEventListener("click", async () => { await fetch("/api/history", { method: "DELETE" }); fetchState(); });
$("approveBtn").addEventListener("click", async () => { const d = await (await fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: true }) })).json(); state = d.state; renderMessages(); renderApproval(); renderDrawer(); speak(d.reply); });
$("cancelBtn").addEventListener("click", async () => { const d = await (await fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: false }) })).json(); state = d.state; renderMessages(); renderApproval(); renderDrawer(); });

setInterval(async () => { try { const d = await (await fetch("/api/alerts")).json(); for (const a of d.alerts || []) { showToast(a.text); speak(a.text); } if (d.alerts?.length) fetchState(); } catch {} }, 10000);

fetchState();
