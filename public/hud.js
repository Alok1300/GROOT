// GROOT Orbital Arc-Reactor Hologram HUD (60 FPS Vector Core, 3D Geodesic Wireframe, Radar, Starfield, SSE Chat, Voice Picker)
(function () {
  const $ = (id) => document.getElementById(id);
  let state = { history: [], settings: { language: "en-IN", voiceEnabled: true, voiceProfile: "calm", voiceName: "", ttsProvider: "browser", provider: "gemini", model: "auto" }, availableModels: ["auto", "gemini-flash-latest", "gemini-pro-latest", "gemini-3.5-flash-lite"], ollama: { models: [] } };
  let coreMode = "standby"; // standby | listening | thinking | speaking
  let stealth = false, camStream = null, rec = null, activeAudio = null;
  let mouseX = 0, mouseY = 0;
  const termHist = []; let termIdx = -1;

  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const md = (s) => esc(s).replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_, c) => `<pre>${c.trim()}</pre>`).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br/>");
  const getRgb = () => getComputedStyle(document.body).getPropertyValue("--accent-rgb").trim() || "0, 229, 255";
  const getAcc2 = () => getComputedStyle(document.body).getPropertyValue("--accent-2").trim() || "#ffab00";
  const toast = (t) => { const el = $("hudToast"); el.textContent = t; el.classList.remove("hidden"); setTimeout(() => el.classList.add("hidden"), 3800); };

  function setCoreMode(m) {
    coreMode = m;
    $("coreState").textContent = m.toUpperCase();
    $("coreMeta").textContent = state.settings.offlineMode ? "OLLAMA · OFFLINE" : `${(state.settings.provider || "gemini").toUpperCase()} · ${stealth ? "STEALTH" : "LINKED"}`;
  }

  // --- 1) Deep Space Starfield ---
  const sc = $("starCanvas"), sctx = sc.getContext("2d");
  const stars = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() * 1.6 + 0.4 }));
  const fitStar = () => { sc.width = innerWidth; sc.height = innerHeight; };
  fitStar(); addEventListener("resize", fitStar);
  function drawStars() {
    sctx.clearRect(0, 0, sc.width, sc.height);
    const rgb = getRgb();
    for (const s of stars) {
      s.y = (s.y + 0.00018 * s.z) % 1;
      sctx.fillStyle = `rgba(${rgb}, ${(0.18 + s.z * 0.25).toFixed(2)})`;
      sctx.fillRect(s.x * sc.width, s.y * sc.height, s.z * 1.3, s.z * 1.3);
    }
    requestAnimationFrame(drawStars);
  }
  requestAnimationFrame(drawStars);

  // --- 2) 60 FPS Vector Arc-Reactor + Rotating 3D Geodesic Sphere + Audio Spectrum ---
  const rc = $("reactorCanvas"), rctx = rc.getContext("2d");
  addEventListener("mousemove", (e) => {
    mouseX = (e.clientX / innerWidth - 0.5) * 2;
    mouseY = (e.clientY / innerHeight - 0.5) * 2;
  });
  function drawReactor(ts) {
    const box = rc.parentElement.getBoundingClientRect();
    const w = Math.max(260, Math.round(box.width)), h = Math.max(260, Math.round(box.height));
    if (rc.width !== w || rc.height !== h) { rc.width = w; rc.height = h; }
    const cx = w / 2 + mouseX * 10, cy = h / 2 + mouseY * 8;
    const baseR = Math.min(w, h) * 0.36;
    const t = ts * 0.001;
    const rgb = getRgb(), acc2 = getAcc2();
    const spd = coreMode === "speaking" ? 2.6 : coreMode === "thinking" ? 2.1 : coreMode === "listening" ? 1.6 : 1;

    rctx.clearRect(0, 0, w, h);

    // Core radial halo
    const g = rctx.createRadialGradient(cx, cy, baseR * 0.1, cx, cy, baseR * 1.35);
    g.addColorStop(0, `rgba(${rgb}, ${coreMode === "speaking" ? 0.32 : 0.18})`);
    g.addColorStop(0.55, `rgba(${rgb}, 0.06)`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    rctx.fillStyle = g;
    rctx.beginPath(); rctx.arc(cx, cy, baseR * 1.35, 0, Math.PI * 2); rctx.fill();

    // Outer precision degree ticks
    rctx.save(); rctx.translate(cx, cy); rctx.rotate(t * 0.08 * spd);
    for (let i = 0; i < 72; i++) {
      const a = (Math.PI * 2 * i) / 72, maj = i % 6 === 0;
      const r1 = baseR * 1.08, r2 = r1 + (maj ? 12 : 5);
      rctx.strokeStyle = `rgba(${rgb}, ${maj ? 0.72 : 0.25})`;
      rctx.lineWidth = maj ? 2 : 1;
      rctx.beginPath(); rctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); rctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); rctx.stroke();
    }
    rctx.restore();

    // Counter-rotating segmented turbine arcs
    const drawArcRing = (rad, count, span, rot, color, lw) => {
      rctx.save(); rctx.translate(cx, cy); rctx.rotate(rot);
      rctx.strokeStyle = color; rctx.lineWidth = lw;
      for (let i = 0; i < count; i++) {
        const start = (Math.PI * 2 * i) / count;
        rctx.beginPath(); rctx.arc(0, 0, rad, start, start + span); rctx.stroke();
      }
      rctx.restore();
    };
    drawArcRing(baseR * 0.96, 6, 0.72, -t * 0.22 * spd, `rgba(${rgb}, 0.7)`, 2.5);
    drawArcRing(baseR * 0.84, 3, 1.35, t * 0.34 * spd, acc2, 1.8);
    drawArcRing(baseR * 0.72, 8, 0.45, -t * 0.42 * spd, `rgba(${rgb}, 0.55)`, 3);

    // Rotating 3D wireframe latitude/longitude ellipses
    rctx.save(); rctx.translate(cx, cy);
    rctx.strokeStyle = `rgba(${rgb}, 0.24)`; rctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      rctx.beginPath();
      rctx.ellipse(0, 0, baseR * 0.62 * Math.abs(Math.cos(t * 0.25 + i * 0.78)), baseR * 0.62, 0, 0, Math.PI * 2);
      rctx.stroke();
    }
    rctx.restore();

    // Live radial spectrum equalizer bars
    const active = coreMode === "speaking" || coreMode === "listening";
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const a = (Math.PI * 2 * i) / bars + t * 0.15;
      const amp = active ? 8 + Math.abs(Math.sin(t * 9 + i * 0.6)) * 22 : 2 + Math.abs(Math.sin(t * 2 + i * 0.4)) * 4;
      const r1 = baseR * 1.24, r2 = r1 + amp;
      rctx.strokeStyle = i % 4 === 0 ? acc2 : `rgba(${rgb}, ${active ? 0.85 : 0.32})`;
      rctx.lineWidth = 2;
      rctx.beginPath(); rctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); rctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); rctx.stroke();
    }

    requestAnimationFrame(drawReactor);
  }
  requestAnimationFrame(drawReactor);

  // --- 3) Mini Radar Sweep ---
  const rad = $("radarCanvas"), rdctx = rad.getContext("2d");
  let rAngle = 0;
  function drawRadar() {
    const cx = 56, cy = 56, R = 50, rgb = getRgb();
    rdctx.clearRect(0, 0, 112, 112);
    rdctx.strokeStyle = `rgba(${rgb}, 0.28)`; rdctx.lineWidth = 1;
    [16, 33, 50].forEach((r) => { rdctx.beginPath(); rdctx.arc(cx, cy, r, 0, Math.PI * 2); rdctx.stroke(); });
    rdctx.beginPath(); rdctx.moveTo(cx - R, cy); rdctx.lineTo(cx + R, cy); rdctx.moveTo(cx, cy - R); rdctx.lineTo(cx, cy + R); rdctx.stroke();
    rAngle += 0.04;
    rdctx.fillStyle = `rgba(${rgb}, 0.28)`;
    rdctx.beginPath(); rdctx.moveTo(cx, cy); rdctx.arc(cx, cy, R, rAngle, rAngle + 0.7); rdctx.closePath(); rdctx.fill();
    // Blips
    rdctx.fillStyle = getAcc2();
    rdctx.beginPath(); rdctx.arc(cx + 22, cy - 14, 2.5, 0, Math.PI * 2); rdctx.arc(cx - 18, cy + 20, 2, 0, Math.PI * 2); rdctx.fill();
    requestAnimationFrame(drawRadar);
  }
  requestAnimationFrame(drawRadar);

  // --- 4) Voice Output (Preserves personal en-IN neural voice!) ---
  const GEMINI_VOICES = ["Kore", "Aoede", "Charon", "Fenrir", "Puck", "Leda", "Orus", "Zephyr"];
  function populateVoices() {
    const sel = $("dVoice"); if (!sel) return;
    const prov = $("dTts").value, cur = state.settings.voiceName || "";
    if (prov === "gemini") {
      sel.innerHTML = GEMINI_VOICES.map((v) => `<option value="${v}" ${v === cur ? "selected" : ""}>${v}</option>`).join("");
      return;
    }
    const list = (speechSynthesis.getVoices() || []).slice().sort((a, b) => (/natural|neural|online/i.test(a.name) ? 0 : 1) - (/natural|neural|online/i.test(b.name) ? 0 : 1));
    sel.innerHTML = [`<option value="">Auto (Best Natural)</option>`, ...list.map((v) => `<option value="${esc(v.name)}" ${v.name === cur ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`)].join("");
  }
  if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = populateVoices;

  function stopVoice() {
    speechSynthesis?.cancel();
    if (activeAudio) { activeAudio.pause(); activeAudio = null; }
    $("stopVoiceBtn").classList.add("hidden");
    $("captionLine").classList.add("hidden");
    setCoreMode("standby");
  }
  function speak(text) {
    if (!state.settings.voiceEnabled) return;
    stopVoice();
    const clean = String(text || "").replace(/```[\s\S]*?```/g, "code").replace(/[*_`#]/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!clean) return;
    const voices = speechSynthesis.getVoices() || [];
    const chosen = state.settings.voiceName ? voices.find((v) => v.name === state.settings.voiceName) : null;
    const u = new SpeechSynthesisUtterance(clean);
    if (chosen) u.voice = chosen;
    u.lang = state.settings.language || "en-IN";
    u.onstart = () => { setCoreMode("speaking"); $("stopVoiceBtn").classList.remove("hidden"); $("captionLine").textContent = clean.slice(0, 110); $("captionLine").classList.remove("hidden"); };
    u.onend = stopVoice; u.onerror = stopVoice;
    speechSynthesis.speak(u);
  }

  // --- 5) Renderers & Live Polling ---
  function renderChat(stream = null) {
    const box = $("chatBox");
    const items = (state.history || []).map((m, i) => `
      <div class="msg ${m.role === "user" ? "user" : "ai"}">
        <div class="msg-meta">${m.role === "user" ? "YOU" : `GROOT · ${esc(m.meta || "")}`}</div>
        <div>${m.role === "user" ? esc(m.text) : md(m.text)}</div>
        ${m.role === "assistant" ? `<div class="msg-acts"><button class="tiny-btn" onclick="hudCopy(${i})">Copy</button><button class="tiny-btn" onclick="hudSpeak(${i})">Speak</button></div>` : ""}
      </div>`);
    if (stream !== null) items.push(`<div class="msg ai"><div class="msg-meta">GROOT · STREAMING</div><div>${md(stream || "...")}</div></div>`);
    box.innerHTML = items.join("") || `<div class="msg ai"><div class="msg-meta">GROOT</div><div>Arc-Reactor Core online. Click the center reactor or transmit a message below.</div></div>`;
    box.scrollTop = box.scrollHeight;
  }
  window.hudCopy = (i) => { const m = state.history[i]; if (m) navigator.clipboard?.writeText(m.text).then(() => toast("Copied reply")); };
  window.hudSpeak = (i) => { const m = state.history[i]; if (m) speak(m.text); };

  function renderLogs() {
    $("logBox").innerHTML = (state.actions || []).slice(0, 14).map((a) => `<div>[${esc(a.status.toUpperCase())}] ${esc(a.tool)}: ${esc(String(a.result).slice(0, 40))}</div>`).join("") || "<div>[OK] Neural link nominal</div>";
  }

  async function fetchState() {
    state = await (await fetch("/api/state")).json();
    $("modeBtn").textContent = state.settings.offlineMode ? "OFFLINE" : "AUTO";
    $("modeBtn").classList.toggle("active", Boolean(state.settings.offlineMode));
    $("dTts").value = state.settings.ttsProvider || "browser";
    $("dProfile").value = state.settings.voiceProfile || "calm";
    $("dProvider").value = state.settings.provider || "gemini";
    $("dModel").innerHTML = (state.availableModels || []).map((m) => `<option value="${m}" ${m === state.settings.model ? "selected" : ""}>${m}</option>`).join("");
    const oModels = state.ollama?.models?.length ? state.ollama.models : ["llama3.2:3b"];
    $("dOllama").innerHTML = oModels.map((m) => `<option value="${m}" ${m === state.settings.ollamaModel ? "selected" : ""}>${m}</option>`).join("");
    $("dStatus").textContent = `Voice: ${state.settings.voiceName || "Auto"} · Ollama: ${state.ollama?.running ? "ONLINE" : "OFF"}`;
    populateVoices(); renderChat(); renderLogs(); setCoreMode("standby");
  }

  async function pollMetrics() {
    try {
      const m = await (await fetch("/api/metrics")).json();
      $("mCpu").textContent = `${m.cpu}%`; $("bCpu").style.width = `${m.cpu}%`;
      $("mRam").textContent = `${m.ram}%`; $("bRam").style.width = `${m.ram}%`;
      $("mDisk").textContent = `${m.disk}%`; $("bDisk").style.width = `${m.disk}%`;
      $("mNet").textContent = m.net?.online ? `${m.net.ms}ms` : "OFF"; $("bNet").style.width = m.net?.online ? `${Math.min(100, Math.max(15, 100 - m.net.ms / 5))}%` : "0%";
      $("mBat").textContent = m.battery?.available ? `${m.battery.percent}%` : "AC"; $("bBat").style.width = m.battery?.available ? `${m.battery.percent}%` : "100%";
      $("hostName").textContent = m.hostname || "HOST";
      $("procList").innerHTML = (m.processes || []).slice(0, 5).map((p) => `<div class="proc-row"><span>${esc(p.Name)}</span><span>${p.RAM} MB</span></div>`).join("");
    } catch {}
    $("istClock").textContent = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }) + " IST";
  }
  async function pollTicker() {
    try {
      const t = await (await fetch("/api/ticker")).json();
      $("marketTicker").textContent = `USD/INR ${t.usdInr || "--"} · BTC $${t.btcUsd || "--"} · WS ${window.__grootWsOnline ? "LIVE" : "READY"}`;
    } catch {}
  }

  // --- 6) Streaming Chat ---
  async function send(text) {
    const clean = String(text || "").trim(); if (!clean) return;
    $("chatIn").value = ""; setCoreMode("thinking");
    if (!stealth) state.history.push({ role: "user", text: clean });
    renderChat("");
    try {
      const res = await fetch("/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: clean, stealth }) });
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = "", streamed = "", final = "";
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n"); buf = parts.pop() || "";
        for (const blk of parts) {
          const em = blk.match(/event:\s*(\w+)/), dm = blk.match(/data:\s*([\s\S]+)/);
          if (!em || !dm) continue;
          const d = JSON.parse(dm[1]);
          if (em[1] === "chunk") { streamed += d.text; renderChat(streamed); }
          else if (em[1] === "done") {
            final = d.reply;
            if (!stealth) state = d.state;
            else state.history.push({ role: "user", text: `[Stealth] ${clean}` }, { role: "assistant", text: d.reply, meta: d.model });
            renderChat(); renderLogs(); speak(final);
          } else if (em[1] === "error") throw new Error(d.error);
        }
      }
    } catch (e) { toast(e.message); setCoreMode("standby"); }
  }

  // --- 7) Voice Input ---
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function talk() {
    if (!SR) return toast("Use Chrome/Edge for voice input.");
    stopVoice();
    if (rec) { try { rec.stop(); } catch {} rec = null; return; }
    rec = new SR(); rec.lang = state.settings.language || "en-IN";
    rec.onstart = () => { $("micBtn").classList.add("recording"); setCoreMode("listening"); };
    rec.onresult = (e) => send(e.results[0][0].transcript);
    rec.onerror = () => setCoreMode("standby");
    rec.onend = () => { $("micBtn").classList.remove("recording"); rec = null; if (coreMode === "listening") setCoreMode("standby"); };
    rec.start();
  }

  // --- 8) Events ---
  $("chatForm").onsubmit = (e) => { e.preventDefault(); send($("chatIn").value); };
  $("micBtn").onclick = talk; $("coreClick").onclick = talk; $("stopVoiceBtn").onclick = stopVoice;
  $("stealthBtn").onclick = () => { stealth = !stealth; $("stealthBtn").classList.toggle("active", stealth); setCoreMode(coreMode); };
  $("modeBtn").onclick = async () => { const d = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offlineMode: !state.settings.offlineMode }) })).json(); state = d.state; fetchState(); };
  $("panicBtn").onclick = () => { document.body.classList.toggle("panic"); stopVoice(); };
  $("sysDrawerBtn").onclick = () => $("sysDrawer").classList.toggle("hidden");
  $("closeDrawer").onclick = () => $("sysDrawer").classList.add("hidden");
  $("powerBtn").onclick = async () => { stopVoice(); try { await fetch("/api/shutdown", { method: "POST" }); } catch {} document.body.innerHTML = `<div style="height:100vh;display:grid;place-items:center;background:#02050a;color:#eaf6ff;font-family:monospace;text-align:center"><div><div style="font-size:2rem;color:#ff3b5c">⏻</div><div style="letter-spacing:0.25em;margin-top:8px">GROOT OFFLINE</div></div></div>`; };
  document.querySelectorAll("[data-set-acc]").forEach((b) => b.onclick = () => { document.body.dataset.accent = b.dataset.setAcc; });

  // Quick Protocols
  $("pBrief").onclick = async () => { const d = await (await fetch("/api/brief")).json(); state = d.state; state.history.push({ role: "assistant", text: d.reply, meta: "brief" }); renderChat(); speak(d.reply); };
  $("pWrap").onclick = async () => { const d = await (await fetch("/api/wrapup")).json(); state.history.push({ role: "assistant", text: d.reply, meta: "wrap-up" }); renderChat(); speak(d.reply); };
  $("pScreen").onclick = async () => { setCoreMode("thinking"); const d = await (await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "screen", question: "Summarize what is on my screen concisely." }) })).json(); if (d.state) { state = d.state; renderChat(); speak(d.reply); } else toast(d.error); };
  $("pCam").onclick = async () => { try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); $("camVideo").srcObject = camStream; $("camModal").classList.remove("hidden"); } catch (e) { toast(e.message); } };
  $("camClose").onclick = () => { camStream?.getTracks().forEach((t) => t.stop()); $("camModal").classList.add("hidden"); };
  $("camSnap").onclick = async () => { const v = $("camVideo"), c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480; c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); const b64 = c.toDataURL("image/jpeg", 0.8), q = $("camQ").value || "What do you see?"; $("camClose").click(); setCoreMode("thinking"); const d = await (await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: b64, question: q }) })).json(); if (d.state) { state = d.state; renderChat(); speak(d.reply); } };

  // Terminal & JS Sandbox
  $("termForm").onsubmit = async (e) => { e.preventDefault(); const cmd = $("termIn").value.trim(); if (!cmd) return; $("termIn").value = ""; termHist.unshift(cmd); termIdx = -1; if (cmd === "clear") { $("termOut").textContent = "groot@core:~$ "; return; } const d = await (await fetch("/api/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd }) })).json(); $("termOut").textContent += `\ngroot@core:~$ ${cmd}\n${d.output}`; $("termOut").scrollTop = $("termOut").scrollHeight; };
  $("termIn").onkeydown = (e) => { if (e.key === "ArrowUp" && termHist.length) { e.preventDefault(); termIdx = Math.min(termHist.length - 1, termIdx + 1); $("termIn").value = termHist[termIdx]; } else if (e.key === "ArrowDown") { termIdx = Math.max(-1, termIdx - 1); $("termIn").value = termIdx < 0 ? "" : termHist[termIdx]; } };
  $("runJsBtn").onclick = async () => { const d = await (await fetch("/api/run-js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: $("jsIn").value }) })).json(); $("jsOut").textContent = [...(d.logs || []), d.result ? `=> ${d.result}` : ""].join(" | ") || "DONE"; };
  $("copyJsBtn").onclick = () => navigator.clipboard?.writeText($("jsIn").value).then(() => toast("Code copied"));

  // Drawer Controls
  $("dTts").onchange = populateVoices;
  $("dTestVoice").onclick = async () => { await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ttsProvider: $("dTts").value, voiceName: $("dVoice").value, voiceProfile: $("dProfile").value, voiceEnabled: true }) }); await fetchState(); speak(`Hello ${state.settings.userName || "Boss"}, Arc-Reactor Core online.`); };
  $("dSave").onclick = async () => { await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ttsProvider: $("dTts").value, voiceName: $("dVoice").value, voiceProfile: $("dProfile").value, provider: $("dProvider").value, model: $("dModel").value, ollamaModel: $("dOllama").value }) }); await fetchState(); toast("Settings saved"); };
  $("secUrlBtn").onclick = async () => { const d = await (await fetch("/api/v4/check-url", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: $("secUrl").value }) })).json(); $("secOut").classList.remove("hidden"); $("secOut").textContent = `Verdict: ${d.verdict.toUpperCase()} (Risk ${d.score}/100)\n${(d.flags || []).map((f) => "- " + f.detail).join("\n")}`; };
  $("dLanBtn").onclick = async () => { const d = await (await fetch("/api/v4/lan-devices")).json(); $("secOut").classList.remove("hidden"); $("secOut").textContent = (d.devices || []).map((x) => `${x.ip} · ${x.mac}`).join("\n") || "None found"; };
  $("dDlBtn").onclick = async () => { const d = await (await fetch("/api/v4/downloads/scan")).json(); $("secOut").classList.remove("hidden"); $("secOut").textContent = `Scanned ${d.files?.length || 0} file(s), flagged: ${d.flagged?.length || 0}`; };
  $("dBackupBtn").onclick = () => { location.href = "/api/backup"; };
  $("dClearBtn").onclick = async () => { await fetch("/api/history", { method: "DELETE" }); fetchState(); };

  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.key.toLowerCase() === "m") { e.preventDefault(); talk(); }
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") { e.preventDefault(); $("panicBtn").click(); }
    else if (e.key === "Escape") $("sysDrawer").classList.add("hidden");
  });

  fetchState(); pollMetrics(); pollTicker();
  setInterval(pollMetrics, 3000);
  setInterval(pollTicker, 300000);
})();
