// GROOT v2.5 UI/UX Pack — implements all 30 visual & UX polish features cleanly
(function () {
  const $ = (id) => document.getElementById(id);
  const PREFS_KEY = "groot_ui_prefs_v3";
  const DEFAULT_PREFS = {
    bg: "particles",     // grid | particles | matrix | pure
    glass: "balanced",   // solid | balanced | ultra
    density: "comfortable", // compact | comfortable | large
    avatar: "sentinel",  // sentinel | orb | minimal | custom
    customAvatar: "",
    accentHex: "",
    workspace: "desktop", // desktop | coding | focus
    leftW: 310,
    rightW: 360,
    focusDim: true,
    tourDone: false,
  };

  let prefs = { ...DEFAULT_PREFS };
  try { prefs = { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") }; } catch {}
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };

  const notifications = [];
  const pinnedMsgs = new Set();
  const termHistory = [];
  let termIdx = -1;

  // --- #30 Theme Ripple Sweep ---
  window.triggerThemeRipple = function () {
    const r = document.createElement("div");
    r.className = "theme-ripple";
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 700);
  };

  // --- Apply all saved UI prefs ---
  function applyPrefs() {
    document.body.dataset.bg = prefs.bg;
    document.body.dataset.glass = prefs.glass;
    document.body.dataset.density = prefs.density;
    document.body.dataset.ws = prefs.workspace;
    document.body.classList.toggle("focus-dim-on", Boolean(prefs.focusDim));
    document.documentElement.style.setProperty("--left-w", `${prefs.leftW}px`);
    document.documentElement.style.setProperty("--right-w", `${prefs.rightW}px`);
    if (prefs.accentHex) {
      const m = prefs.accentHex.match(/^#([0-9a-f]{6})$/i);
      if (m) {
        const n = parseInt(m[1], 16);
        const rgb = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
        document.documentElement.style.setProperty("--accent", prefs.accentHex);
        document.documentElement.style.setProperty("--accent-rgb", rgb);
      }
    }
    document.querySelectorAll(".ws-tab").forEach((t) => t.classList.toggle("active", t.dataset.ws === prefs.workspace));
    applyAvatar();
  }

  // --- #4 Avatar Picker ---
  function applyAvatar() {
    const img = $("holoImg");
    const body = document.querySelector(".holo-body");
    if (!img || !body) return;
    document.querySelector(".holo-orb-alt")?.remove();
    if (prefs.avatar === "sentinel") {
      img.src = "/groot-holo.jpg"; img.style.display = "";
    } else if (prefs.avatar === "custom" && prefs.customAvatar) {
      img.src = prefs.customAvatar; img.style.display = "";
    } else {
      img.style.display = "none";
      const alt = document.createElement("div");
      alt.className = `holo-orb-alt ${prefs.avatar === "minimal" ? "minimal" : ""}`;
      body.insertBefore(alt, body.querySelector(".pedestal-ring"));
    }
  }

  // --- #18 Ambient Background Canvas (Particles / Matrix Rain) ---
  const bgCanvas = document.createElement("canvas");
  bgCanvas.id = "ambientCanvas";
  document.body.prepend(bgCanvas);
  const bctx = bgCanvas.getContext("2d");
  const dots = Array.from({ length: 48 }, () => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - 0.5) * 0.0005, vy: -0.0003 - Math.random() * 0.0005, s: 1 + Math.random() * 1.8 }));
  const cols = Array(60).fill(0);
  function resizeBg() { bgCanvas.width = window.innerWidth; bgCanvas.height = window.innerHeight; }
  resizeBg(); window.addEventListener("resize", resizeBg);
  function drawAmbient() {
    const rgb = getComputedStyle(document.body).getPropertyValue("--accent-rgb").trim() || "56, 189, 248";
    const w = bgCanvas.width, h = bgCanvas.height;
    if (prefs.bg === "particles") {
      bctx.clearRect(0, 0, w, h);
      bctx.fillStyle = `rgba(${rgb}, 0.45)`;
      for (const d of dots) {
        d.x = (d.x + d.vx + 1) % 1; d.y = (d.y + d.vy + 1) % 1;
        bctx.beginPath(); bctx.arc(d.x * w, d.y * h, d.s, 0, Math.PI * 2); bctx.fill();
      }
    } else if (prefs.bg === "matrix") {
      bctx.fillStyle = "rgba(5, 10, 20, 0.14)";
      bctx.fillRect(0, 0, w, h);
      bctx.fillStyle = `rgba(${rgb}, 0.55)`;
      bctx.font = "12px monospace";
      const step = w / cols.length;
      for (let i = 0; i < cols.length; i++) {
        bctx.fillText(Math.random() > 0.5 ? "1" : "0", i * step, cols[i] * 14);
        if (cols[i] * 14 > h && Math.random() > 0.96) cols[i] = 0;
        cols[i]++;
      }
    }
    requestAnimationFrame(drawAmbient);
  }
  requestAnimationFrame(drawAmbient);

  // --- #1 Audio Spectrum Ring + #21 Live Pomodoro Countdown Arc ---
  const holoFrame = $("orbClickArea");
  if (holoFrame) {
    const fx = document.createElement("canvas");
    fx.id = "holoFxCanvas";
    holoFrame.appendChild(fx);
    const fctx = fx.getContext("2d");
    function drawHoloFx(ts) {
      const r = holoFrame.getBoundingClientRect();
      if (fx.width !== Math.round(r.width) || fx.height !== Math.round(r.height)) {
        fx.width = Math.max(100, Math.round(r.width)); fx.height = Math.max(100, Math.round(r.height));
      }
      fctx.clearRect(0, 0, fx.width, fx.height);
      const cx = fx.width / 2, cy = fx.height * 0.44;
      const rgb = getComputedStyle(document.body).getPropertyValue("--accent-rgb").trim() || "56, 189, 248";
      const active = holoFrame.classList.contains("speaking") || holoFrame.classList.contains("listening");
      const rad = Math.min(fx.width, fx.height) * 0.36;
      const bars = 40;
      for (let i = 0; i < bars; i++) {
        const a = (Math.PI * 2 * i) / bars + ts * 0.0005;
        const amp = active ? 8 + Math.abs(Math.sin(ts * 0.012 + i * 0.7)) * 16 : 2 + Math.abs(Math.sin(ts * 0.002 + i * 0.4)) * 3;
        fctx.strokeStyle = `rgba(${rgb}, ${active ? 0.65 : 0.2})`;
        fctx.lineWidth = 2;
        fctx.beginPath();
        fctx.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        fctx.lineTo(cx + Math.cos(a) * (rad + amp), cy + Math.sin(a) * (rad + amp));
        fctx.stroke();
      }
      // #21 Pomodoro Arc
      if (window.__grootActiveTimerEnd && window.__grootActiveTimerDur) {
        const rem = Math.max(0, (window.__grootActiveTimerEnd - Date.now()) / 1000);
        if (rem > 0) {
          const frac = Math.min(1, rem / window.__grootActiveTimerDur);
          fctx.strokeStyle = `rgba(245, 158, 11, 0.85)`;
          fctx.lineWidth = 3.5;
          fctx.beginPath();
          fctx.arc(cx, cy, rad + 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
          fctx.stroke();
        }
      }
      requestAnimationFrame(drawHoloFx);
    }
    requestAnimationFrame(drawHoloFx);

    // --- #3 Interactive 3D Parallax Tilt ---
    holoFrame.addEventListener("mousemove", (e) => {
      const r = holoFrame.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      holoFrame.style.transform = `perspective(900px) rotateY(${(dx * 5).toFixed(2)}deg) rotateX(${(-dy * 4).toFixed(2)}deg)`;
    });
    holoFrame.addEventListener("mouseleave", () => { holoFrame.style.transform = ""; });

    // --- #22 Live Captions Bar ---
    const cap = document.createElement("div");
    cap.id = "captionsBar"; cap.className = "captions-bar hidden";
    holoFrame.appendChild(cap);
    window.showCaption = function (text) {
      if (!text) { cap.classList.add("hidden"); return; }
      cap.textContent = String(text).slice(0, 120);
      cap.classList.remove("hidden");
    };
  }

  // --- #23 Mini-Waveform in Top Header + #19 Notification Bell + #17 Mini-HUD button ---
  const brand = document.querySelector(".brand-name");
  if (brand) {
    const mw = document.createElement("span");
    mw.className = "mini-wave";
    mw.innerHTML = "<span></span><span></span><span></span><span></span>";
    brand.appendChild(mw);
  }
  const topRight = document.querySelector(".top-right");
  if (topRight) {
    const miniBtn = document.createElement("button");
    miniBtn.className = "gear-btn"; miniBtn.title = "Toggle Compact Mini-HUD"; miniBtn.textContent = "▣";
    miniBtn.addEventListener("click", () => document.body.classList.toggle("mini-hud"));
    topRight.insertBefore(miniBtn, $("drawerToggle"));

    const bellWrap = document.createElement("div");
    bellWrap.className = "bell-wrap";
    bellWrap.innerHTML = `<button class="gear-btn" id="bellBtn" title="Notifications">🔔</button><span class="bell-badge hidden" id="bellBadge">0</span>`;
    topRight.insertBefore(bellWrap, $("drawerToggle"));

    const pop = document.createElement("div");
    pop.id = "notifPop"; pop.className = "notif-pop hidden";
    pop.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:0.78rem">Notifications</strong><button class="mini-btn" id="clearNotifs">Clear</button></div><div id="notifItems" class="empty-note">No alerts yet.</div>`;
    document.body.appendChild(pop);

    $("bellBtn").addEventListener("click", () => pop.classList.toggle("hidden"));
    $("clearNotifs").addEventListener("click", () => {
      notifications.length = 0;
      $("bellBadge").classList.add("hidden");
      $("notifItems").innerHTML = `<div class="empty-note">Cleared.</div>`;
    });
  }
  window.pushNotification = function (text) {
    notifications.unshift({ text, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    if (notifications.length > 20) notifications.length = 20;
    const badge = $("bellBadge");
    if (badge) { badge.textContent = String(notifications.length); badge.classList.remove("hidden"); }
    const box = $("notifItems");
    if (box) box.innerHTML = notifications.map((n) => `<div class="list-item"><small>${n.text}</small><small>${n.time}</small></div>`).join("");
  };

  // --- #7 Workspace Tabs in Sub-bar ---
  const subLeft = document.querySelector(".sub-left");
  if (subLeft) {
    subLeft.innerHTML = `<div class="ws-tabs">
      <button class="ws-tab" data-ws="desktop">01 / DESKTOP</button>
      <button class="ws-tab" data-ws="coding">02 / CODING</button>
      <button class="ws-tab" data-ws="focus">03 / FOCUS</button>
    </div>`;
    subLeft.querySelectorAll(".ws-tab").forEach((b) => {
      b.addEventListener("click", () => {
        prefs.workspace = b.dataset.ws; savePrefs(); applyPrefs(); window.triggerThemeRipple();
      });
    });
  }

  // --- #5 Drag-and-Drop Reorderable Panels ---
  let draggedPanel = null;
  document.querySelectorAll(".panel[data-panel]").forEach((panel) => {
    panel.setAttribute("draggable", "true");
    panel.addEventListener("dragstart", (e) => {
      if (e.target.closest("input, textarea, select, button")) { e.preventDefault(); return; }
      draggedPanel = panel; panel.classList.add("dragging");
    });
    panel.addEventListener("dragend", () => {
      panel.classList.remove("dragging");
      document.querySelectorAll(".col").forEach((c) => c.classList.remove("drag-over"));
    });
  });
  document.querySelectorAll(".col-left, .col-right").forEach((col) => {
    col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-over"); });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", (e) => {
      e.preventDefault(); col.classList.remove("drag-over");
      if (draggedPanel && draggedPanel !== e.target) col.appendChild(draggedPanel);
    });
  });

  // --- #26 Terminal History (↑/↓) & Tab Autocomplete ---
  const TERM_CMDS = ["help", "status", "sysinfo", "processes", "battery", "ip", "uptime", "date", "whoami", "clear"];
  const termInput = $("termInput");
  if (termInput) {
    termInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") {
        if (!termHistory.length) return;
        e.preventDefault();
        termIdx = Math.min(termHistory.length - 1, termIdx + 1);
        termInput.value = termHistory[termIdx];
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        termIdx = Math.max(-1, termIdx - 1);
        termInput.value = termIdx === -1 ? "" : termHistory[termIdx];
      } else if (e.key === "Tab") {
        e.preventDefault();
        const match = TERM_CMDS.find((c) => c.startsWith(termInput.value.toLowerCase()));
        if (match) termInput.value = match;
      }
    });
    $("termForm")?.addEventListener("submit", () => {
      const v = termInput.value.trim();
      if (v) { termHistory.unshift(v); termIdx = -1; }
    }, true);
  }

  // --- #13 Chat Search Bar ---
  const chatPanel = $("chatDropZone");
  if (chatPanel && $("messages")) {
    const srow = document.createElement("div");
    srow.className = "chat-search-row";
    srow.innerHTML = `<input id="chatSearchInput" type="text" placeholder="Filter messages..." />`;
    chatPanel.insertBefore(srow, $("messages"));
    $("chatSearchInput").addEventListener("input", (e) => {
      const q = e.target.value.toLowerCase().trim();
      document.querySelectorAll("#messages .msg").forEach((m) => {
        m.style.display = !q || m.textContent.toLowerCase().includes(q) ? "" : "none";
      });
    });
  }

  // --- #28 Live HTML/Code Preview Modal ---
  const prevModal = document.createElement("div");
  prevModal.id = "previewModal"; prevModal.className = "modal-backdrop hidden";
  prevModal.innerHTML = `<div class="modal-card" style="max-width:720px"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Live Canvas Preview</h2><button class="mini-btn" id="closePrev">✕</button></div><iframe id="prevFrame" class="preview-frame" sandbox="allow-scripts"></iframe></div>`;
  document.body.appendChild(prevModal);
  $("closePrev").addEventListener("click", () => prevModal.classList.add("hidden"));
  window.openHtmlPreview = function (html) {
    $("prevFrame").srcdoc = html;
    prevModal.classList.remove("hidden");
  };

  // --- Add #11 Preview btn to Code Snippet toolbar ---
  const codeBtns = document.querySelector(".code-btns");
  if (codeBtns) {
    const pb = document.createElement("button");
    pb.className = "mini-btn"; pb.textContent = "Preview";
    pb.addEventListener("click", () => window.openHtmlPreview($("codeInput")?.value || ""));
    codeBtns.appendChild(pb);
  }

  // --- Inject Advanced UI/UX Controls into Settings Drawer ---
  const settingsPane = $("tab-settings");
  if (settingsPane) {
    const block = document.createElement("div");
    block.innerHTML = `
      <div class="section-title">UI / UX Appearance (v2.5)</div>
      <div class="row-2">
        <label class="field"><span>Background FX</span>
          <select id="uiBg"><option value="particles">Particles</option><option value="matrix">Matrix Rain</option><option value="grid">Subtle Grid</option><option value="pure">Pure Dark</option></select>
        </label>
        <label class="field"><span>Glass Blur</span>
          <select id="uiGlass"><option value="balanced">Balanced</option><option value="ultra">Ultra-Glass</option><option value="solid">Solid Dark</option></select>
        </label>
      </div>
      <div class="row-2">
        <label class="field"><span>Avatar Style</span>
          <select id="uiAvatar"><option value="sentinel">Cyber Sentinel</option><option value="orb">Neural Orb</option><option value="minimal">Minimal Ring</option><option value="custom">Custom Image</option></select>
        </label>
        <label class="field"><span>UI Density</span>
          <select id="uiDensity"><option value="comfortable">Comfortable</option><option value="compact">Compact</option><option value="large">Large</option></select>
        </label>
      </div>
      <div class="row-2">
        <label class="field"><span>Custom Accent Color</span><input id="uiAccent" type="color" value="#38bdf8" style="height:34px;padding:2px" /></label>
        <label class="field"><span>Upload Custom Avatar</span><input id="uiAvatarFile" type="file" accept="image/*" /></label>
      </div>
      <label class="check-row"><input id="uiFocusDim" type="checkbox" /> Dim side panels while speaking/listening</label>
      <button type="button" class="hud-btn full-w" id="startTourBtn">✨ Start Quick Tour</button>
    `;
    settingsPane.insertBefore(block, $("saveSettingsBtn"));

    $("uiBg").value = prefs.bg; $("uiGlass").value = prefs.glass;
    $("uiAvatar").value = prefs.avatar; $("uiDensity").value = prefs.density;
    $("uiFocusDim").checked = Boolean(prefs.focusDim);
    if (prefs.accentHex) $("uiAccent").value = prefs.accentHex;

    $("uiBg").addEventListener("change", (e) => { prefs.bg = e.target.value; savePrefs(); applyPrefs(); });
    $("uiGlass").addEventListener("change", (e) => { prefs.glass = e.target.value; savePrefs(); applyPrefs(); });
    $("uiAvatar").addEventListener("change", (e) => { prefs.avatar = e.target.value; savePrefs(); applyPrefs(); });
    $("uiDensity").addEventListener("change", (e) => { prefs.density = e.target.value; savePrefs(); applyPrefs(); });
    $("uiAccent").addEventListener("input", (e) => { prefs.accentHex = e.target.value; savePrefs(); applyPrefs(); });
    $("uiFocusDim").addEventListener("change", (e) => { prefs.focusDim = e.target.checked; savePrefs(); applyPrefs(); });
    $("uiAvatarFile").addEventListener("change", (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => { prefs.customAvatar = r.result; prefs.avatar = "custom"; $("uiAvatar").value = "custom"; savePrefs(); applyPrefs(); };
      r.readAsDataURL(f);
    });
    $("startTourBtn").addEventListener("click", () => { $("drawer").classList.add("hidden"); startTour(); });
  }

  // --- #20 3-Step Interactive Onboarding Tour ---
  const TOUR = [
    { t: "1/3 · Talk to GROOT", p: "Click the glowing hologram (or press Alt+M) anytime to speak. It breathes, nods, and pulses live while answering!" },
    { t: "2/3 · Command Palette & Workspaces", p: "Press Ctrl+K to jump anywhere instantly, or switch between 01/DESKTOP, 02/CODING, and 03/FOCUS in the top-left sub-bar." },
    { t: "3/3 · Settings Gear (⚙)", p: "Open ⚙ in the top-right to change your Indian neural voice, pick themes, add API keys, switch avatar style, or manage routines & memory." },
  ];
  function startTour() {
    document.querySelector(".tour-card")?.remove();
    let step = 0;
    const card = document.createElement("div");
    card.className = "tour-card";
    const render = () => {
      const item = TOUR[step];
      card.innerHTML = `<h3>${item.t}</h3><p>${item.p}</p><div style="display:flex;justify-content:flex-end;gap:6px"><button class="mini-btn" id="tourSkip">Close</button><button class="send-btn" id="tourNext">${step === TOUR.length - 1 ? "Done" : "Next ›"}</button></div>`;
      card.querySelector("#tourSkip").onclick = () => { card.remove(); prefs.tourDone = true; savePrefs(); };
      card.querySelector("#tourNext").onclick = () => { if (++step >= TOUR.length) { card.remove(); prefs.tourDone = true; savePrefs(); } else render(); };
    };
    render();
    document.body.appendChild(card);
  }

  // --- #16 & #27 Health Color Thresholds + Pulse ---
  setInterval(() => {
    const cpu = parseInt($("vCpu")?.textContent) || 0;
    const ram = parseInt($("vRam")?.textContent) || 0;
    const disk = parseInt($("vDisk")?.textContent) || 0;
    const setCls = (id, val) => {
      const el = $(id); if (!el) return;
      el.classList.toggle("warn", val >= 70 && val < 90);
      el.classList.toggle("crit", val >= 90);
    };
    setCls("bCpu", cpu); setCls("bRam", ram); setCls("bDisk", disk);
    const ov = document.querySelector('[data-panel="overview"]');
    if (ov) ov.classList.toggle("health-alert", cpu >= 90 || ram >= 88);
  }, 2500);

  // --- Hook into global pin helper ---
  window.togglePinMsg = (el) => { el.closest(".msg")?.classList.toggle("pinned"); };

  applyPrefs();
  if (!prefs.tourDone) setTimeout(startTour, 1200);
})();
