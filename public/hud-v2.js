// GROOT Hologram HUD v2.0 — Arc-Reactor SVG Rings, Telemetry Badges, Mode Switcher & Boot Sequence
(function () {
  const $ = (id) => document.getElementById(id);

  // 1) Quick 0.8s sci-fi boot splash (skippable on click)
  const splash = document.createElement("div");
  splash.className = "boot-splash";
  splash.innerHTML = `<div class="boot-ring"></div><div class="boot-title">GROOT</div><div class="boot-sub">NEURAL CORE v3.2.0 · INITIALIZING</div>`;
  document.body.appendChild(splash);
  const dismiss = () => { splash.classList.add("fade-out"); setTimeout(() => splash.remove(), 480); };
  splash.addEventListener("click", dismiss);
  setTimeout(dismiss, 850);

  // 2) Inject sleek mode switcher (HUD | Minimal | Hands-Free) into header
  const topRight = document.querySelector(".top-right");
  if (topRight) {
    const sw = document.createElement("div");
    sw.className = "hud-mode-switch";
    sw.innerHTML = `
      <a href="/" class="active" title="Hologram HUD">HUD</a>
      <a href="/minimal" title="Minimal Clean UI">Minimal</a>
      <a href="/handsfree" title="Hands-Free Car Mode">Voice</a>
    `;
    topRight.insertBefore(sw, topRight.firstChild);
  }

  // 3) Inject rotating Arc-Reactor SVG rings behind the hologram
  const holoBody = document.querySelector(".holo-body");
  if (holoBody) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 400 400");
    svg.setAttribute("class", "reactor-svg");
    svg.innerHTML = `
      <g class="rot-slow">
        <circle cx="200" cy="200" r="184" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="6 10" opacity="0.55" style="color:var(--accent)"/>
        <circle cx="200" cy="200" r="168" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="60 40 20 40" opacity="0.6" style="color:var(--accent)"/>
      </g>
      <g class="rot-rev">
        <circle cx="200" cy="200" r="144" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="90 50" opacity="0.5" style="color:var(--accent-2)"/>
        <circle cx="200" cy="200" r="128" fill="none" stroke="currentColor" stroke-width="0.8" stroke-dasharray="3 7" opacity="0.65" style="color:var(--accent)"/>
      </g>
      <g class="rot-fast">
        <circle cx="200" cy="200" r="106" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="28 62" opacity="0.7" style="color:var(--accent)"/>
      </g>
    `;
    holoBody.prepend(svg);
  }

  // 4) Floating Telemetry Tags inside the Neural Interface Frame
  const holoFrame = $("orbClickArea");
  if (holoFrame) {
    const tags = document.createElement("div");
    tags.className = "holo-hud-tags";
    tags.innerHTML = `
      <div class="holo-tag-col">
        <div class="holo-tag">SYS: NOMINAL</div>
        <div class="holo-tag" id="hudTagCore">CORE: v3.2.0</div>
        <div class="holo-tag" id="hudTagLink">LINK: LOCALHOST</div>
      </div>
      <div class="holo-tag-col right">
        <div class="holo-tag" id="hudTagClock">00:00:00 IST</div>
        <div class="holo-tag" id="hudTagVoice">VOICE: en-IN</div>
        <div class="holo-tag" id="hudTagWs">SYNC: READY</div>
      </div>
    `;
    holoFrame.appendChild(tags);

    setInterval(() => {
      const el = $("hudTagClock");
      if (el) el.textContent = new Date().toLocaleTimeString([], { hour12: false }) + " IST";
      const ws = $("hudTagWs");
      if (ws) ws.textContent = window.__grootWsOnline ? "SYNC: WS LIVE" : "SYNC: HTTP";
    }, 1000);
  }
})();
