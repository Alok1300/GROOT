// GROOT Minimal+ Enhancement Pack (Clean Top-Bar Telemetry, Timer Pill, World Clock, Bell, Panic, Terminal, Code Scratchpad, Ctrl+K, Quick Calc, Offline Banner, Diagnostics)
(function () {
  const $ = (id) => document.getElementById(id);
  const notifs = [];
  const termHist = [];
  let termIdx = -1;

  // --- Inject Quiet Minimal Utility Strip into Top Header ---
  const topbar = document.querySelector("header, .topbar, .app-header") || document.body;
  const utils = document.createElement("div");
  utils.className = "m-top-utils";
  utils.innerHTML = `
    <span class="m-wave" title="Voice activity"><span></span><span></span><span></span><span></span></span>
    <button class="m-pill-btn m-tele-pill m-mono" id="mpTeleBtn" title="System resources"><span class="m-health-dot" id="mpDot"></span><span id="mpTeleText">CPU -- · RAM --</span></button>
    <button class="m-pill-btn m-timer-pill m-mono" id="mpTimerPill" style="display:none" title="Active timer">⏱ --:--</button>
    <button class="m-pill-btn m-clock-pill m-mono" id="mpClockBtn" title="World clocks">--:--</button>
    <button class="m-pill-btn" id="mpTermBtn" title="Quick Terminal (Ctrl+\`)">&gt;_</button>
    <button class="m-pill-btn" id="mpCodeBtn" title="Code Scratchpad">&lt;/&gt;</button>
    <button class="m-pill-btn" id="mpPalBtn" title="Command Palette (Ctrl+K)">⌘K</button>
    <button class="m-pill-btn" id="mpBellBtn" title="Notifications">🔔<span class="m-bell-dot hidden" id="mpBellDot"></span></button>
    <button class="m-pill-btn" id="mpPanicBtn" title="Privacy Panic (Ctrl+Shift+H)">👁</button>
    <a class="m-pill-btn" href="/hud" title="Open Orbital Hologram HUD" style="text-decoration:none">◎ HUD</a>
    <a class="m-pill-btn" href="/handsfree" title="Hands-Free / Car Mode" style="text-decoration:none">🚗</a>
  `;
  if (topbar && topbar !== document.body) {
    topbar.appendChild(utils);
  } else {
    utils.style.cssText = "position:fixed;top:10px;right:14px;z-index:70;";
    document.body.appendChild(utils);
  }

  // --- Offline Whisper Banner ---
  const offBar = document.createElement("div");
  offBar.id = "mpOffBar";
  offBar.className = "m-offline-bar hidden";
  offBar.textContent = "Server unreachable — checking connection...";
  document.body.appendChild(offBar);

  // --- Popovers: Telemetry, World Clock, Notifications ---
  const telePop = document.createElement("div");
  telePop.className = "m-popover hidden";
  telePop.innerHTML = `<div class="m-pop-head"><span>System Overview</span><span class="m-mono" id="mpHost">--</span></div><div id="mpTeleBody">Loading...</div><div class="m-divider"></div><div class="m-diag-row" id="mpDiagRow"></div>`;
  document.body.appendChild(telePop);

  const clockPop = document.createElement("div");
  clockPop.className = "m-popover hidden";
  clockPop.innerHTML = `<div class="m-pop-head"><span>World Clock</span><span class="m-mono">LIVE</span></div><div id="mpClockBody"></div>`;
  document.body.appendChild(clockPop);

  const bellPop = document.createElement("div");
  bellPop.className = "m-popover hidden";
  bellPop.innerHTML = `<div class="m-pop-head"><span>Notifications</span><button class="m-pill-btn" id="mpClearBell" style="padding:2px 7px;font-size:10px">Clear</button></div><div id="mpBellBody" style="opacity:0.7">No alerts yet.</div>`;
  document.body.appendChild(bellPop);

  function closeAllPopovers(except = null) {
    [telePop, clockPop, bellPop].forEach((p) => { if (p !== except) p.classList.add("hidden"); });
  }
  $("mpTeleBtn").onclick = (e) => { e.stopPropagation(); closeAllPopovers(telePop); telePop.classList.toggle("hidden"); };
  $("mpClockBtn").onclick = (e) => { e.stopPropagation(); closeAllPopovers(clockPop); clockPop.classList.toggle("hidden"); };
  $("mpBellBtn").onclick = (e) => { e.stopPropagation(); closeAllPopovers(bellPop); bellPop.classList.toggle("hidden"); $("mpBellDot").classList.add("hidden"); };
  $("mpClearBell").onclick = () => { notifs.length = 0; $("mpBellBody").textContent = "Cleared."; };
  document.addEventListener("click", (e) => { if (!e.target.closest(".m-popover, .m-top-utils")) closeAllPopovers(); });

  function pushNotif(text) {
    notifs.unshift({ text, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    if (notifs.length > 20) notifs.length = 20;
    $("mpBellDot").classList.remove("hidden");
    $("mpBellBody").innerHTML = notifs.map((n) => `<div class="m-kv"><span>${n.text}</span><span class="m-mono">${n.time}</span></div>`).join("");
  }

  // --- Slide-Over Terminal Drawer (Ctrl + `) ---
  const termSheet = document.createElement("div");
  termSheet.className = "m-sheet hidden";
  termSheet.innerHTML = `
    <div class="m-sheet-head"><span>&gt;_ Quick Terminal</span><button class="m-pill-btn" id="mpTermClose">✕</button></div>
    <div class="m-term-out" id="mpTermOut">groot@windows:~$ help\nCommands: help, status, sysinfo, processes, battery, ip, uptime, date, whoami, clear</div>
    <form class="m-term-in" id="mpTermForm"><span>$</span><input id="mpTermIn" type="text" placeholder="Type command (↑/↓ history, Tab complete)" autocomplete="off" /></form>
  `;
  document.body.appendChild(termSheet);
  $("mpTermBtn").onclick = () => { codeSheet.classList.add("hidden"); termSheet.classList.toggle("hidden"); if (!termSheet.classList.contains("hidden")) $("mpTermIn").focus(); };
  $("mpTermClose").onclick = () => termSheet.classList.add("hidden");

  const CMDS = ["help", "status", "sysinfo", "processes", "battery", "ip", "uptime", "date", "whoami", "clear"];
  $("mpTermIn").addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" && termHist.length) { e.preventDefault(); termIdx = Math.min(termHist.length - 1, termIdx + 1); $("mpTermIn").value = termHist[termIdx]; }
    else if (e.key === "ArrowDown") { e.preventDefault(); termIdx = Math.max(-1, termIdx - 1); $("mpTermIn").value = termIdx === -1 ? "" : termHist[termIdx]; }
    else if (e.key === "Tab") { e.preventDefault(); const m = CMDS.find((c) => c.startsWith($("mpTermIn").value.toLowerCase())); if (m) $("mpTermIn").value = m; }
  });
  $("mpTermForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const cmd = $("mpTermIn").value.trim(); if (!cmd) return;
    $("mpTermIn").value = ""; termHist.unshift(cmd); termIdx = -1;
    const out = $("mpTermOut");
    if (cmd.toLowerCase() === "clear") { out.textContent = "groot@windows:~$ "; return; }
    try {
      const d = await (await fetch("/api/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd }) })).json();
      out.textContent += `\ngroot@windows:~$ ${cmd}\n${d.output}`;
    } catch (err) { out.textContent += `\n[error] ${err.message}`; }
    out.scrollTop = out.scrollHeight;
  });

  // --- Slide-Over Code Scratchpad ---
  const codeSheet = document.createElement("div");
  codeSheet.className = "m-sheet hidden";
  codeSheet.innerHTML = `
    <div class="m-sheet-head"><span>&lt;/&gt; Code Scratchpad</span><div style="display:flex;gap:5px"><button class="m-pill-btn" id="mpCodeRun">▶ Run</button><button class="m-pill-btn" id="mpCodeCopy">Copy</button><button class="m-pill-btn" id="mpCodeClose">✕</button></div></div>
    <textarea class="m-code-area" id="mpCodeArea" spellcheck="false">console.log("Hello from GROOT Minimal+!");\n[10, 20, 30].reduce((a, b) => a + b, 0);</textarea>
    <div class="m-code-out" id="mpCodeOut">Ready (sandboxed node:vm)</div>
  `;
  document.body.appendChild(codeSheet);
  $("mpCodeBtn").onclick = () => { termSheet.classList.add("hidden"); codeSheet.classList.toggle("hidden"); };
  $("mpCodeClose").onclick = () => codeSheet.classList.add("hidden");
  $("mpCodeCopy").onclick = () => navigator.clipboard?.writeText($("mpCodeArea").value).then(() => { $("mpCodeCopy").textContent = "✓"; setTimeout(() => { $("mpCodeCopy").textContent = "Copy"; }, 1200); });
  $("mpCodeRun").onclick = async () => {
    $("mpCodeOut").textContent = "Running...";
    try {
      const d = await (await fetch("/api/run-js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: $("mpCodeArea").value }) })).json();
      $("mpCodeOut").textContent = [...(d.logs || []), d.result ? `=> ${d.result}` : ""].filter(Boolean).join("\n") || "(no output)";
    } catch (e) { $("mpCodeOut").textContent = `Error: ${e.message}`; }
  };

  // --- Privacy Panic (Ctrl + Shift + H) ---
  function togglePanic() {
    const on = document.body.classList.toggle("m-panic");
    $("mpPanicBtn").classList.toggle("active", on);
    if (on) window.speechSynthesis?.cancel();
  }
  $("mpPanicBtn").onclick = togglePanic;

  // --- Unified Ctrl + K Command Palette ---
  const palBack = document.createElement("div");
  palBack.className = "m-pal-back hidden";
  palBack.innerHTML = `<div class="m-pal-card"><input id="mpPalIn" type="text" placeholder="Jump to tool, drawer, mode, or action..." autocomplete="off" /><div class="m-pal-list" id="mpPalList"></div></div>`;
  document.body.appendChild(palBack);

  const ACTIONS = [
    { label: "Open Quick Terminal", kbd: "Ctrl+`", fn: () => $("mpTermBtn").click() },
    { label: "Open Code Scratchpad", kbd: "JS", fn: () => $("mpCodeBtn").click() },
    { label: "System Resources Popover", kbd: "CPU/RAM", fn: () => $("mpTeleBtn").click() },
    { label: "World Clock Popover", kbd: "IST/UTC", fn: () => $("mpClockBtn").click() },
    { label: "Notifications Center", kbd: "Bell", fn: () => $("mpBellBtn").click() },
    { label: "Privacy Panic Blur", kbd: "Ctrl+Shift+H", fn: togglePanic },
    { label: "Hands-Free / Car Mode", kbd: "Voice", fn: () => { location.href = "/handsfree"; } },
    { label: "Export Brain Backup (JSON)", kbd: "Backup", fn: () => { location.href = "/api/backup"; } },
    { label: "Open Idle Calm Clock", kbd: "Zen", fn: () => showIdleClock() },
    { label: "Check Updates (GitHub)", kbd: "API", fn: async () => {
      const u = await (await fetch("/api/update-check")).json();
      pushNotif(u.ok ? `Latest main: ${u.latestSha} — ${u.latestMessage.slice(0, 40)}` : "Update check failed");
      $("mpBellBtn").click();
    }},
    { label: "Power Off GROOT", kbd: "Exit", fn: async () => { try { await fetch("/api/shutdown", { method: "POST" }); } catch {} pushNotif("GROOT shutting down..."); } },
  ];
  function openPalette() {
    palBack.classList.remove("hidden"); $("mpPalIn").value = ""; renderPal(""); setTimeout(() => $("mpPalIn").focus(), 20);
  }
  function renderPal(q) {
    const hits = ACTIONS.filter((a) => a.label.toLowerCase().includes(q.toLowerCase()));
    $("mpPalList").innerHTML = hits.map((a, i) => `<div class="m-pal-item" data-pi="${i}"><span>${a.label}</span><kbd>${a.kbd}</kbd></div>`).join("");
    $("mpPalList").querySelectorAll(".m-pal-item").forEach((el) => el.onclick = () => { palBack.classList.add("hidden"); hits[Number(el.dataset.pi)].fn(); });
  }
  $("mpPalBtn").onclick = openPalette;
  $("mpPalIn").oninput = (e) => renderPal(e.target.value);
  palBack.onclick = (e) => { if (e.target === palBack) palBack.classList.add("hidden"); };

  // --- Inline Quick Calculator Preview (`= 24 * 365`) ---
  const calcPill = document.createElement("div");
  calcPill.className = "m-calc-preview hidden";
  document.body.appendChild(calcPill);
  document.addEventListener("input", (e) => {
    if (e.target.tagName !== "INPUT" && e.target.tagName !== "TEXTAREA") return;
    if (e.target.id === "mpPalIn" || e.target.id === "mpTermIn" || e.target.id === "mpCodeArea") return;
    const v = String(e.target.value || "").trim();
    if (v.startsWith("=") && /^[=0-9+\-*/%^().\s]+$/.test(v)) {
      try {
        const expr = v.slice(1).replace(/\^/g, "**");
        if (expr.trim()) {
          const out = Function(`"use strict"; return (${expr});`)();
          if (Number.isFinite(out)) { calcPill.textContent = `= ${out.toLocaleString()}`; calcPill.classList.remove("hidden"); return; }
        }
      } catch {}
    }
    calcPill.classList.add("hidden");
  });

  // --- Global Keyboard Shortcuts ---
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "`") { e.preventDefault(); $("mpTermBtn").click(); }
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") { e.preventDefault(); togglePanic(); }
    else if (e.key === "Escape") { palBack.classList.add("hidden"); termSheet.classList.add("hidden"); codeSheet.classList.add("hidden"); closeAllPopovers(); }
  });

  // --- Live Telemetry, Diagnostics, Clocks & Timer Pill Polling ---
  function updateClocks() {
    const fmt = (tz) => new Date().toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
    $("mpClockBtn").textContent = fmt("Asia/Kolkata") + " IST";
    $("mpClockBody").innerHTML = [
      ["India (IST)", fmt("Asia/Kolkata")],
      ["UTC", fmt("UTC")],
      ["New York", fmt("America/New_York")],
      ["London", fmt("Europe/London")],
      ["Tokyo", fmt("Asia/Tokyo")],
    ].map(([k, v]) => `<div class="m-kv"><span>${k}</span><strong class="m-mono">${v}</strong></div>`).join("");
  }
  updateClocks(); setInterval(updateClocks, 15000);

  async function pollLive() {
    try {
      const [m, st] = await Promise.all([
        fetch("/api/metrics").then((r) => r.json()),
        fetch("/api/state").then((r) => r.json()),
      ]);
      offBar.classList.add("hidden");
      $("mpTeleText").textContent = `CPU ${m.cpu}% · RAM ${m.ram}%${m.net?.online ? ` · ${m.net.ms}ms` : ""}`;
      const dot = $("mpDot");
      dot.classList.toggle("warn", m.cpu >= 75 || m.ram >= 78);
      dot.classList.toggle("crit", m.cpu >= 92 || m.ram >= 90);
      $("mpHost").textContent = m.hostname || "PC";
      $("mpTeleBody").innerHTML = [
        ["CPU", `${m.cpu}% (${m.cores} cores)`],
        ["Memory", `${m.ramUsedGb} / ${m.ramTotalGb} GB (${m.ram}%)`],
        ["Disk C:", `${m.diskUsedGb} / ${m.diskTotalGb} GB (${m.disk}%)`],
        ["Battery", m.battery?.available ? `${m.battery.percent}%${m.battery.charging ? " ⚡" : ""}` : "AC Power"],
        ["Uptime", `${m.uptimeHrs} hrs`],
        ...(m.processes || []).slice(0, 4).map((p) => [`• ${p.Name}`, `${p.RAM} MB`]),
      ].map(([k, v]) => `<div class="m-kv"><span>${k}</span><strong class="m-mono">${v}</strong></div>`).join("");
      $("mpDiagRow").innerHTML = `
        <span class="m-diag-chip">Gemini ${st.providers?.gemini ? "✓" : "✗"}</span>
        <span class="m-diag-chip">Ollama ${st.ollama?.running ? "✓" : "✗"}</span>
        <span class="m-diag-chip">Voice ${st.settings?.voiceEnabled ? "✓" : "✗"}</span>
        <span class="m-diag-chip">v3.3</span>
      `;
      const activeTimer = (st.timers || []).find((t) => !t.done && t.endAt > Date.now());
      const tp = $("mpTimerPill");
      if (activeTimer) {
        const left = Math.max(0, Math.round((activeTimer.endAt - Date.now()) / 1000));
        tp.textContent = `⏱ ${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
        tp.style.display = "inline-flex";
      } else tp.style.display = "none";
    } catch {
      offBar.classList.remove("hidden");
      $("mpDot").classList.add("crit");
    }
  }
  pollLive(); setInterval(pollLive, 4000);

  // --- Idle Calm Clock Screensaver ---
  let saver = null;
  function showIdleClock() {
    if (saver) return;
    saver = document.createElement("div");
    saver.className = "m-idle-saver";
    saver.innerHTML = `<div class="m-idle-dot"></div><div class="m-idle-time" id="mpIdleTime"></div><div style="opacity:0.45;font-size:12px">Click anywhere to resume</div>`;
    const tick = () => { const el = $("mpIdleTime"); if (el) el.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
    tick(); const iv = setInterval(tick, 1000);
    saver.onclick = () => { clearInterval(iv); saver.remove(); saver = null; };
    document.body.appendChild(saver);
  }
})();
