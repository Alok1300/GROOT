// GROOT v3.0 Studio UI Module — Debate, Skill Generator, Flashcards, Trip Planner, SVG Diagrams, RSS, GitHub, Auto-Update, Encrypted Backup, Panic Button
(function () {
  const $ = (id) => document.getElementById(id);

  // Add Privacy Panic Button (#32) CSS cleanly
  const style = document.createElement("style");
  style.textContent = `
    body.privacy-panic .messages,
    body.privacy-panic .term-out,
    body.privacy-panic .logs-list,
    body.privacy-panic .code-area { filter: blur(14px); pointer-events: none; user-select: none; }
    .flashcard {
      padding: 10px 12px; border-radius: 9px; cursor: pointer;
      background: rgba(var(--accent-rgb), 0.08); border: 1px solid rgba(var(--accent-rgb), 0.3);
      font-size: 0.78rem; transition: 0.16s ease;
    }
    .flashcard:hover { background: rgba(var(--accent-rgb), 0.16); }
    .flashcard .fc-a { display: none; color: #86efac; margin-top: 5px; font-size: 0.74rem; }
    .flashcard.flipped .fc-a { display: block; }
    .diagram-box svg { width: 100%; height: auto; border-radius: 10px; border: 1px solid var(--border); background: #081224; }
  `;
  document.head.appendChild(style);

  // --- #32 Privacy Panic Button (Ctrl + Shift + H) ---
  let panicOn = false;
  window.togglePrivacyPanic = function () {
    panicOn = !panicOn;
    document.body.classList.toggle("privacy-panic", panicOn);
    if (panicOn) window.speechSynthesis?.cancel();
  };
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") {
      e.preventDefault();
      window.togglePrivacyPanic();
    }
  });

  // Add compact Panic shield button in top-right header
  const topRight = document.querySelector(".top-right");
  if (topRight) {
    const pBtn = document.createElement("button");
    pBtn.className = "gear-btn";
    pBtn.title = "Privacy Panic Blur (Ctrl+Shift+H)";
    pBtn.textContent = "👁";
    pBtn.addEventListener("click", window.togglePrivacyPanic);
    topRight.insertBefore(pBtn, $("drawerToggle"));
  }

  // --- Inject "v3.0" Studio Tab inside the Settings Drawer ---
  const tabs = document.querySelector("#drawer .tabs");
  const drawerBody = document.querySelector("#drawer .drawer-body");
  if (tabs && drawerBody) {
    tabs.style.gridTemplateColumns = "repeat(7, 1fr)";
    const tabBtn = document.createElement("button");
    tabBtn.className = "tab";
    tabBtn.dataset.tab = "v3";
    tabBtn.textContent = "v3.0";
    tabs.appendChild(tabBtn);

    const pane = document.createElement("div");
    pane.id = "tab-v3";
    pane.className = "tab-pane";
    pane.innerHTML = `
      <div class="section-title">Usage &amp; Tokens (#7)</div>
      <div class="settings-status" id="v3UsageBox">Loading usage...</div>

      <div class="section-title">Twin AI Debate (#37)</div>
      <div class="inline-form">
        <input id="v3DebateTopic" type="text" placeholder="e.g. Should I learn Rust or Go?" />
        <button class="mini-btn" id="v3DebateBtn">Debate</button>
      </div>
      <div id="v3DebateOut" class="output-box hidden"></div>

      <div class="section-title">Self-Improving Skill Generator (#38)</div>
      <div class="inline-form">
        <input id="v3SkillDesc" type="text" placeholder="e.g. Random motivational quote" />
        <button class="mini-btn" id="v3SkillBtn">Create</button>
      </div>
      <div id="v3SkillOut" class="output-box hidden"></div>

      <div class="section-title">Study Flashcards (#33)</div>
      <div class="inline-form">
        <input id="v3CardTopic" type="text" placeholder="Topic (e.g. HTTP Status Codes)" />
        <button class="mini-btn" id="v3CardBtn">Make</button>
      </div>
      <div id="v3CardOut" style="display:flex;flex-direction:column;gap:5px"></div>

      <div class="section-title">SVG Flowchart / Diagram (#44)</div>
      <div class="inline-form">
        <input id="v3DiagTopic" type="text" placeholder="e.g. How DNS works" />
        <button class="mini-btn" id="v3DiagBtn">Draw</button>
      </div>
      <div id="v3DiagOut" class="diagram-box hidden"></div>

      <div class="section-title">Trip Planner (#35)</div>
      <div class="inline-form">
        <input id="v3TripDest" type="text" placeholder="City" />
        <input id="v3TripDays" type="number" value="3" style="width:52px" />
        <input id="v3TripBudget" type="text" placeholder="Budget" style="width:76px" />
        <button class="mini-btn" id="v3TripBtn">Plan</button>
      </div>
      <div id="v3TripOut" class="output-box hidden"></div>

      <div class="section-title">Tech / AI Feed (#27) &amp; GitHub (#26 / #30)</div>
      <div class="inline-form">
        <button class="hud-btn full-w" id="v3FeedBtn">Load AI News</button>
        <button class="hud-btn full-w" id="v3GhBtn">GitHub &amp; Update</button>
      </div>
      <div id="v3InfoOut" class="output-box hidden"></div>

      <div class="section-title">Encrypted Backup AES-256 (#29)</div>
      <div class="inline-form">
        <input id="v3EncPass" type="password" placeholder="Backup password (4+ chars)" />
        <button class="mini-btn" id="v3EncBtn">Export</button>
      </div>
    `;
    drawerBody.appendChild(pane);

    tabBtn.addEventListener("click", () => {
      document.querySelectorAll("#drawer .tab").forEach((x) => x.classList.remove("active"));
      document.querySelectorAll("#drawer .tab-pane").forEach((x) => x.classList.remove("active"));
      tabBtn.classList.add("active");
      pane.classList.add("active");
      refreshUsage();
    });

    async function refreshUsage() {
      try {
        const s = await (await fetch("/api/state")).json();
        const u = s.usage || {};
        $("v3UsageBox").textContent = `Today: ${u.requestsToday || 0} req · ~${u.estTokensToday || 0} est. tokens · All-time: ${u.totalRequests || 0} req`;
      } catch {}
    }

    $("v3DebateBtn").addEventListener("click", async () => {
      const topic = $("v3DebateTopic").value.trim(); if (!topic) return;
      const out = $("v3DebateOut"); out.textContent = "Running Dual AI Debate..."; out.classList.remove("hidden");
      try {
        const d = await (await fetch("/api/debate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic }) })).json();
        out.textContent = `ARCHITECT:\n${d.architect}\n\nCRITIC:\n${d.critic}\n\nVERDICT:\n${d.verdict}`;
      } catch (e) { out.textContent = `Error: ${e.message}`; }
    });

    $("v3SkillBtn").addEventListener("click", async () => {
      const description = $("v3SkillDesc").value.trim(); if (!description) return;
      const out = $("v3SkillOut"); out.textContent = "Generating & syntax-checking plugin..."; out.classList.remove("hidden");
      try {
        const d = await (await fetch("/api/skills/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description }) })).json();
        out.textContent = d.ok ? `Created & loaded skills/${d.fileName}! Total skills: ${d.totalSkills}` : (d.error || "Failed");
      } catch (e) { out.textContent = `Error: ${e.message}`; }
    });

    $("v3CardBtn").addEventListener("click", async () => {
      const topic = $("v3CardTopic").value.trim(); if (!topic) return;
      const out = $("v3CardOut"); out.innerHTML = `<div class="empty-note">Generating cards...</div>`;
      try {
        const d = await (await fetch("/api/flashcards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic }) })).json();
        out.innerHTML = (d.cards || []).map((c) => `<div class="flashcard" onclick="this.classList.toggle('flipped')"><strong>Q: ${String(c.q).replace(/</g,"&lt;")}</strong><div class="fc-a">A: ${String(c.a).replace(/</g,"&lt;")}</div></div>`).join("");
      } catch (e) { out.textContent = `Error: ${e.message}`; }
    });

    $("v3DiagBtn").addEventListener("click", async () => {
      const topic = $("v3DiagTopic").value.trim(); if (!topic) return;
      const out = $("v3DiagOut"); out.textContent = "Drawing SVG diagram..."; out.classList.remove("hidden");
      try {
        const d = await (await fetch("/api/diagram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic }) })).json();
        out.innerHTML = d.svg || d.error || "No diagram";
      } catch (e) { out.textContent = `Error: ${e.message}`; }
    });

    $("v3TripBtn").addEventListener("click", async () => {
      const destination = $("v3TripDest").value.trim(); if (!destination) return;
      const out = $("v3TripOut"); out.textContent = "Planning trip..."; out.classList.remove("hidden");
      try {
        const d = await (await fetch("/api/trip-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ destination, days: Number($("v3TripDays").value) || 3, budget: $("v3TripBudget").value.trim() || "moderate" }) })).json();
        out.textContent = `${d.plan}\n\n(Saved to Notes!)`;
      } catch (e) { out.textContent = `Error: ${e.message}`; }
    });

    $("v3FeedBtn").addEventListener("click", async () => {
      const out = $("v3InfoOut"); out.textContent = "Fetching live AI news..."; out.classList.remove("hidden");
      const d = await (await fetch("/api/feeds?topic=artificial%20intelligence")).json();
      out.textContent = (d.items || []).map((i, idx) => `${idx + 1}. ${i.title}`).join("\n") || "No items.";
    });

    $("v3GhBtn").addEventListener("click", async () => {
      const out = $("v3InfoOut"); out.textContent = "Checking GitHub..."; out.classList.remove("hidden");
      const [gh, upd] = await Promise.all([
        fetch("/api/github/status").then((r) => r.json()),
        fetch("/api/update-check").then((r) => r.json()),
      ]);
      out.textContent = `Repo: ${gh.name || "Alok1300/GROOT"}\nStars: ${gh.stars ?? "?"} | Forks: ${gh.forks ?? "?"} | PRs: ${gh.openPRs ?? "?"}\nLatest main: ${upd.latestSha || "?"} — ${upd.latestMessage || upd.message || ""}`;
    });

    $("v3EncBtn").addEventListener("click", async () => {
      const password = $("v3EncPass").value;
      if (password.length < 4) return alert("Enter a password (4+ chars).");
      const d = await (await fetch("/api/backup/encrypted", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) })).json();
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "groot-encrypted-backup.json"; a.click();
    });
  }

  // --- #34 Hourly Health / Water Reminder (subtle, opt-in) ---
  setInterval(async () => {
    try {
      const s = await (await fetch("/api/state")).json();
      if (s.settings?.healthReminders) {
        window.pushNotification?.("💧 Time for a quick water break and shoulder stretch!");
      }
    } catch {}
  }, 60 * 60 * 1000);
})();
