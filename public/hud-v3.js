// GROOT Hologram HUD v3.0 — Globe, Cone, Orbiters, Ripples, Radar, World Clocks, Ticker, Radial Menu, SFX, Idle Saver, Theme Export
(function () {
  const $ = (id) => document.getElementById(id);

  // --- #1 Starfield + Wireframe Globe Elements inside Hologram Frame ---
  const holoBody = document.querySelector(".holo-body");
  if (holoBody) {
    // Volumetric light cone (#2)
    const cone = document.createElement("div"); cone.className = "holo-cone"; holoBody.prepend(cone);
    // Orbiting satellites (#5)
    const orb = document.createElement("div"); orb.className = "holo-orbit"; orb.innerHTML = "<i></i><i></i><i></i><i></i>"; holoBody.prepend(orb);
    // Speaking ripple rings (#6)
    const r1 = document.createElement("div"); r1.className = "holo-ripple"; holoBody.prepend(r1);
    const r2 = document.createElement("div"); r2.className = "holo-ripple r-delay"; holoBody.prepend(r2);
  }

  // --- #33 Radar Sweep badge in System Monitor head ---
  const monHead = document.querySelector('[data-panel="monitor"] .sub-head');
  if (monHead) {
    const radar = document.createElement("div");
    radar.className = "radar-mini";
    radar.title = "Active job & alert radar";
    monHead.appendChild(radar);
  }

  // --- #35 Live Session Chronometer + #39 World Clocks in Sub-bar ---
  const subBar = document.querySelector(".subbar");
  const startTs = Date.now();
  if (subBar) {
    const wc = document.createElement("div");
    wc.className = "world-clocks";
    wc.id = "worldClocks";
    subBar.insertBefore(wc, subBar.querySelector(".sub-right"));
  }
  function tickClocks() {
    const el = $("worldClocks"); if (!el) return;
    const fmt = (tz) => new Date().toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
    const upSec = Math.floor((Date.now() - startTs) / 1000);
    const hh = String(Math.floor(upSec / 3600)).padStart(2, "0");
    const mm = String(Math.floor((upSec % 3600) / 60)).padStart(2, "0");
    const ss = String(upSec % 60).padStart(2, "0");
    el.innerHTML = `<span>IST <strong>${fmt("Asia/Kolkata")}</strong></span><span>UTC <strong>${fmt("UTC")}</strong></span><span>NYC <strong>${fmt("America/New_York")}</strong></span><span>TYO <strong>${fmt("Asia/Tokyo")}</strong></span><span>SES <strong>${hh}:${mm}:${ss}</strong></span>`;
  }
  tickClocks(); setInterval(tickClocks, 1000);

  // --- #38 Bottom Scrolling Hex/Telemetry Ticker ---
  const ticker = document.createElement("div");
  ticker.className = "hud-ticker";
  ticker.innerHTML = `<div class="hud-ticker-inner">GROOT NEURAL CORE v3.2.0 &nbsp;///&nbsp; ENCRYPTION: LOCALHOST 127.0.0.1 &nbsp;///&nbsp; VOICE: en-IN NEURAL &nbsp;///&nbsp; WEBSOCKET: /ws &nbsp;///&nbsp; MODES: HUD · MINIMAL · HANDS-FREE &nbsp;///&nbsp; RIGHT-CLICK ANYWHERE FOR RADIAL MENU &nbsp;///&nbsp; CTRL+K COMMAND PALETTE &nbsp;///&nbsp; CTRL+SHIFT+H PRIVACY PANIC &nbsp;///&nbsp;</div>`;
  document.body.appendChild(ticker);

  // --- #59 Usage Streak Badge in Header ---
  const topRight = document.querySelector(".top-right");
  if (topRight) {
    const streak = document.createElement("span");
    streak.className = "streak-badge";
    streak.textContent = "⚡ HUD v3";
    streak.title = "GROOT Hologram HUD v3.0 active";
    topRight.insertBefore(streak, topRight.firstChild);

    // #14 Cockpit 3D tilt toggle
    const tiltBtn = document.createElement("button");
    tiltBtn.className = "gear-btn";
    tiltBtn.title = "Toggle 3D Panoramic Cockpit Tilt";
    tiltBtn.textContent = "◈";
    tiltBtn.addEventListener("click", () => {
      const on = document.body.classList.toggle("cockpit-3d");
      tiltBtn.classList.toggle("sfx-on", on);
    });
    topRight.insertBefore(tiltBtn, $("drawerToggle"));

    // #51 Subtle sci-fi UI SFX toggle
    let sfxEnabled = false;
    const sfxBtn = document.createElement("button");
    sfxBtn.className = "gear-btn";
    sfxBtn.title = "Toggle Sci-Fi UI Click Sounds";
    sfxBtn.textContent = "♪";
    sfxBtn.addEventListener("click", () => {
      sfxEnabled = !sfxEnabled;
      sfxBtn.classList.toggle("sfx-on", sfxEnabled);
      if (sfxEnabled) playBlip(760);
    });
    topRight.insertBefore(sfxBtn, $("drawerToggle"));

    function playBlip(freq = 620) {
      if (!sfxEnabled) return;
      try {
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine"; o.frequency.value = freq; g.gain.value = 0.025;
        o.connect(g); g.connect(ac.destination); o.start();
        setTimeout(() => { o.stop(); ac.close(); }, 45);
      } catch {}
    }
    document.addEventListener("click", (e) => { if (e.target.closest("button, a")) playBlip(660); });
  }

  // --- #45 Right-Click Floating Radial Pie Menu ---
  let radial = null;
  const RADIAL_ITEMS = [
    { label: "Brief", fn: () => $("btnBrief")?.click() },
    { label: "Mic", fn: () => $("micBtn")?.click() },
    { label: "Screen", fn: () => $("btnScreen")?.click() },
    { label: "Minimal", fn: () => { location.href = "/minimal"; } },
    { label: "Voice", fn: () => { location.href = "/handsfree"; } },
    { label: "Panic", fn: () => window.togglePrivacyPanic?.() },
  ];
  document.addEventListener("contextmenu", (e) => {
    if (e.target.closest("input, textarea, select")) return;
    e.preventDefault();
    radial?.remove();
    radial = document.createElement("div");
    radial.className = "radial-menu";
    radial.style.left = `${Math.max(110, Math.min(window.innerWidth - 110, e.clientX))}px`;
    radial.style.top = `${Math.max(110, Math.min(window.innerHeight - 110, e.clientY))}px`;
    RADIAL_ITEMS.forEach((it, idx) => {
      const a = (Math.PI * 2 * idx) / RADIAL_ITEMS.length - Math.PI / 2;
      const b = document.createElement("button");
      b.textContent = it.label;
      b.style.left = `${74 + Math.cos(a) * 68}px`;
      b.style.top = `${74 + Math.sin(a) * 68}px`;
      b.onclick = () => { radial?.remove(); radial = null; it.fn(); };
      radial.appendChild(b);
    });
    document.body.appendChild(radial);
  });
  document.addEventListener("click", () => { if (radial) { radial.remove(); radial = null; } });

  // --- #24 High-Load Red Alert Strobe Vignette ---
  setInterval(() => {
    const cpu = parseInt($("vCpu")?.textContent) || 0;
    const ram = parseInt($("vRam")?.textContent) || 0;
    document.body.classList.toggle("sys-critical", cpu >= 92 || ram >= 92);
  }, 3000);

  // --- #56 Idle Screensaver (after 5 min inactivity) ---
  let idleTimer = null, saver = null;
  function showSaver() {
    if (saver) return;
    saver = document.createElement("div");
    saver.className = "idle-saver";
    saver.innerHTML = `<div class="boot-ring"></div><div class="idle-clock" id="saverClk"></div><div class="boot-sub">GROOT STANDBY · CLICK TO RESUME</div>`;
    const upd = () => { const c = $("saverClk"); if (c) c.textContent = new Date().toLocaleTimeString([], { hour12: false }); };
    upd(); const iv = setInterval(upd, 1000);
    saver.onclick = () => { clearInterval(iv); saver.remove(); saver = null; resetIdle(); };
    document.body.appendChild(saver);
  }
  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(showSaver, 5 * 60 * 1000);
  }
  ["mousemove", "keydown", "click"].forEach((ev) => document.addEventListener(ev, resetIdle, { passive: true }));
  resetIdle();

  // --- #60 Export HUD Theme JSON button in Settings ---
  const settingsPane = $("tab-settings");
  if (settingsPane) {
    const expBtn = document.createElement("button");
    expBtn.type = "button";
    expBtn.className = "hud-btn full-w";
    expBtn.textContent = "🎨 Export HUD Theme Preset (JSON)";
    expBtn.addEventListener("click", () => {
      const preset = {
        name: "GROOT Custom HUD",
        theme: document.body.dataset.theme || "cyan",
        cockpit3d: document.body.classList.contains("cockpit-3d"),
        uiPrefs: JSON.parse(localStorage.getItem("groot_ui_prefs_v3") || "{}"),
      };
      const blob = new Blob([JSON.stringify(preset, null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "groot-hud-theme.json"; a.click();
    });
    settingsPane.insertBefore(expBtn, $("saveSettingsBtn"));
  }
})();
