// GROOT v4.0 Minimal UI — Zero-dependency client wired to GROOT server APIs
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const storeKey = (k) => `groot_v4_${k}`;

  const loadLocal = (k, fallback) => {
    try {
      const raw = localStorage.getItem(storeKey(k));
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const saveLocal = (k, val) => {
    try {
      localStorage.setItem(storeKey(k), JSON.stringify(val));
    } catch {}
  };

  const escapeHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function renderMd(raw) {
    let h = escapeHtml(raw);
    h = h.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_, c) => `<pre><code>${c.trim()}</code></pre>`);
    h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
    h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    h = h.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return h.replace(/\n/g, "<br/>");
  }

  // --- App State ---
  let appState = {
    settings: {
      userName: "Boss",
      city: "Delhi",
      offlineMode: false,
      ttsProvider: "browser",
      voiceName: "",
      wakePhrase: "hey groot",
    },
    expenses: [],
    history: [],
    ollama: { running: false, models: [] },
    keyConfigured: false,
  };

  let stealthMode = false;
  let chatTurns = [];
  let pinnedItems = loadLocal("pinned", []);
  let attachedFiles = [];
  let recognition = null;
  let isRecording = false;
  let activeAudio = null;
  let slashIndex = 0;
  let selectedMood = 3;
  let lastDlPlan = null;

  const VIEW_TITLES = {
    chat: "Chat",
    goals: "Goals & Life",
    study: "Study & Dev",
    security: "Security & PC",
    settings: "Settings",
  };

  const SLASH_COMMANDS = [
    { cmd: "/brief", desc: "Morning brief & priorities", run: () => sendMessage("Give me a crisp Morning Brief") },
    { cmd: "/timer", desc: "Start a focus timer (e.g. /timer 25)", run: (arg) => startQuickTimer(arg) },
    { cmd: "/weather", desc: "Current weather report", run: (arg) => sendMessage(`What is the weather in ${arg || appState.settings.city || "Delhi"}?`) },
    { cmd: "/screen", desc: "Analyze my current screen", run: (arg) => analyzeScreen(arg) },
    { cmd: "/stealth", desc: "Toggle Incognito / Stealth mode", run: () => toggleStealth() },
    { cmd: "/goals", desc: "Open Goals & Life tracker", run: () => switchView("goals") },
    { cmd: "/review", desc: "Open Git Diff Reviewer", run: () => { switchView("study"); $("diffInput")?.focus(); } },
    { cmd: "/flashcard", desc: "Generate FSRS flashcards", run: (arg) => openFlashcardQuick(arg) },
  ];

  const GEMINI_VOICES = [
    { name: "Kore", label: "Kore — Calm & Clear" },
    { name: "Aoede", label: "Aoede — Warm & Smooth" },
    { name: "Charon", label: "Charon — Deep & Rich" },
    { name: "Fenrir", label: "Fenrir — Bold & Crisp" },
    { name: "Puck", label: "Puck — Friendly" },
    { name: "Leda", label: "Leda — Soft & Natural" },
    { name: "Orus", label: "Orus — Confident" },
    { name: "Zephyr", label: "Zephyr — Bright" },
  ];

  // --- Toast & Status Dot ---
  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function setStatus(mode) {
    const dot = $("statusDot");
    dot.classList.remove("online", "listening", "thinking", "speaking");
    if (mode) dot.classList.add(mode);
  }

  // --- Theme Engine (Dark | Light | Paper | System) ---
  function applyTheme(choice) {
    const resolved =
      choice === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : choice || "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    saveLocal("theme", choice || "dark");
    document.querySelectorAll("#themeSeg button").forEach((b) => {
      b.classList.toggle("active", b.dataset.themeChoice === (choice || "dark"));
    });
  }

  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (loadLocal("theme", "dark") === "system") applyTheme("system");
  });

  // --- Navigation & Rail ---
  function switchView(name) {
    if (!VIEW_TITLES[name]) name = "chat";
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    $(`view-${name}`)?.classList.add("active");
    document.querySelectorAll(".rail-btn[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    document.querySelectorAll(".m-tab[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $("viewTitle").textContent = VIEW_TITLES[name];
    if (name === "settings") populateVoices();
  }

  $("railToggle").addEventListener("click", () => {
    $("rail").classList.toggle("expanded");
  });

  document.querySelectorAll("[data-view]").forEach((el) => {
    el.addEventListener("click", () => switchView(el.dataset.view));
  });
  document.querySelectorAll("[data-view-jump]").forEach((el) => {
    el.addEventListener("click", () => switchView(el.dataset.viewJump));
  });

  // --- API Helpers ---
  async function apiGet(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  async function apiPost(url, body = {}) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  }

  async function saveSettings(patch) {
    try {
      const res = await apiPost("/api/settings", patch);
      if (res.settings) appState.settings = { ...appState.settings, ...res.settings };
      if (res.state) syncState(res.state);
      return true;
    } catch (e) {
      toast(`Settings error: ${e.message}`);
      return false;
    }
  }

  function syncState(s) {
    appState = { ...appState, ...s };
    const name = appState.settings?.userName || "Boss";
    $("welcomeTitle").textContent = `Good day, ${name}`;

    // Mode segmented
    const offline = Boolean(appState.settings?.offlineMode);
    document.querySelectorAll("#modeSeg button").forEach((b) => {
      b.classList.toggle("active", (b.dataset.mode === "offline") === offline);
    });

    // TTS segmented
    const tts = appState.settings?.ttsProvider || "browser";
    document.querySelectorAll("#ttsSeg button").forEach((b) => {
      b.classList.toggle("active", b.dataset.tts === tts);
    });

    if ($("wakePhraseInput") && document.activeElement !== $("wakePhraseInput")) {
      $("wakePhraseInput").value = appState.settings?.wakePhrase || "hey groot";
    }

    $("keyStatusText").textContent = appState.keyConfigured
      ? "Gemini API key configured. Update optional providers anytime."
      : "No cloud key detected — add Gemini / Groq / OpenAI or use OFFLINE mode.";

    $("ollamaStatusLine").textContent = appState.ollama?.running
      ? `Ollama online · Models: ${(appState.ollama.models || []).join(", ") || "none loaded"}`
      : "Ollama not detected on localhost:11434.";

    renderExpenses();
    populateVoices();
    setStatus("online");
  }

  // --- Chat Rendering ---
  function toggleStealth(force) {
    stealthMode = typeof force === "boolean" ? force : !stealthMode;
    $("stealthToggle").classList.toggle("active", stealthMode);
    $("stealthToggle").setAttribute("aria-pressed", String(stealthMode));
    $("stealthBadge").classList.toggle("hidden", !stealthMode);
    toast(stealthMode ? "Stealth mode ON (stealth: true)" : "Stealth mode OFF");
  }

  $("stealthToggle").addEventListener("click", () => toggleStealth());
  $("newChatBtn").addEventListener("click", () => {
    chatTurns = [];
    attachedFiles = [];
    renderFileChips();
    renderChat();
    $("promptInput").focus();
  });

  function renderPinned() {
    const strip = $("pinnedStrip");
    const list = $("pinnedList");
    if (!pinnedItems.length) {
      strip.classList.add("hidden");
      return;
    }
    strip.classList.remove("hidden");
    list.innerHTML = pinnedItems
      .map(
        (p, i) =>
          `<div class="pinned-item"><span>${escapeHtml(p.slice(0, 140))}${p.length > 140 ? "…" : ""}</span><button class="del-btn" data-unpin="${i}" title="Unpin">✕</button></div>`
      )
      .join("");
    list.querySelectorAll("[data-unpin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pinnedItems.splice(Number(btn.dataset.unpin), 1);
        saveLocal("pinned", pinnedItems);
        renderPinned();
      });
    });
  }

  function renderChat(streamingText = null) {
    const welcome = $("welcome");
    const box = $("messages");
    if (!chatTurns.length && streamingText === null) {
      welcome.classList.remove("hidden");
      box.innerHTML = "";
      renderPinned();
      return;
    }
    welcome.classList.add("hidden");

    const html = chatTurns
      .map((t, i) => {
        if (t.role === "user") {
          return `<div class="msg user"><div class="msg-body">${escapeHtml(t.text)}</div></div>`;
        }
        return `
          <div class="msg assistant" data-idx="${i}">
            <div class="msg-body">${renderMd(t.text)}</div>
            <div class="msg-meta">${escapeHtml(t.meta || "GROOT")}${t.stealth ? " · stealth" : ""}</div>
            <div class="msg-actions">
              <button class="msg-act" data-act="copy" data-idx="${i}">Copy</button>
              <button class="msg-act" data-act="speak" data-idx="${i}">Speak</button>
              <button class="msg-act" data-act="pin" data-idx="${i}">Pin</button>
              <button class="msg-act" data-act="retry" data-idx="${i}">Retry</button>
            </div>
          </div>`;
      })
      .join("");

    const streamHtml =
      streamingText !== null
        ? `<div class="msg assistant"><div class="msg-body">${renderMd(streamingText || "…")}</div></div>`
        : "";

    box.innerHTML = html + streamHtml;

    box.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        const turn = chatTurns[idx];
        if (!turn) return;
        const act = btn.dataset.act;
        if (act === "copy") {
          navigator.clipboard?.writeText(turn.text).then(() => toast("Copied"));
        } else if (act === "speak") {
          speakText(turn.text);
        } else if (act === "pin") {
          if (!pinnedItems.includes(turn.text)) {
            pinnedItems.unshift(turn.text);
            pinnedItems = pinnedItems.slice(0, 10);
            saveLocal("pinned", pinnedItems);
            renderPinned();
            toast("Pinned");
          }
        } else if (act === "retry") {
          const prevUser = chatTurns
            .slice(0, idx)
            .reverse()
            .find((x) => x.role === "user");
          if (prevUser) sendMessage(prevUser.text);
        }
      });
    });

    renderPinned();
    const sc = $("chatScroll");
    sc.scrollTop = sc.scrollHeight;
  }

  // --- Send message via /api/chat/stream (SSE) ---
  async function sendMessage(rawText) {
    let text = String(rawText ?? $("promptInput").value).trim();
    if (!text && !attachedFiles.length) return;

    // Handle slash commands directly
    if (text.startsWith("/")) {
      const space = text.indexOf(" ");
      const cmdName = (space === -1 ? text : text.slice(0, space)).toLowerCase();
      const arg = space === -1 ? "" : text.slice(space + 1).trim();
      const match = SLASH_COMMANDS.find((c) => c.cmd === cmdName);
      if (match) {
        $("promptInput").value = "";
        autoGrowPrompt();
        hideSlash();
        return match.run(arg);
      }
    }

    // Inline attached file context
    if (attachedFiles.length) {
      const ctx = attachedFiles
        .map((f) => `\n[Attached file: ${f.name}]\n${f.snippet}`)
        .join("\n");
      text = `${text || "Analyze the attached file(s)."}${ctx}`;
      attachedFiles = [];
      renderFileChips();
    }

    $("promptInput").value = "";
    autoGrowPrompt();
    hideSlash();

    chatTurns.push({ role: "user", text, stealth: stealthMode });
    setStatus("thinking");
    renderChat("");

    let acc = "";
    let meta = "GROOT";
    try {
      const resp = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, stealth: stealthMode }),
      });
      if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);

      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() || "";

        for (const block of parts) {
          let evt = "message";
          let dataLine = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) evt = line.slice(6).trim();
            if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine);
          if (evt === "chunk" && payload.text) {
            acc += payload.text;
            renderChat(acc);
          } else if (evt === "done") {
            if (payload.reply && !acc) acc = payload.reply;
            meta = payload.model || meta;
            if (payload.state && !stealthMode) syncState(payload.state);
          } else if (evt === "error") {
            throw new Error(payload.error || "Stream error");
          }
        }
      }

      chatTurns.push({ role: "assistant", text: acc || "Done.", meta, stealth: stealthMode });
      setStatus("online");
      renderChat();
    } catch (e) {
      chatTurns.push({ role: "assistant", text: `Error: ${e.message}`, meta: "error", stealth: stealthMode });
      setStatus("online");
      renderChat();
    }
  }

  async function startQuickTimer(arg) {
    const mins = parseInt(arg, 10) || 25;
    try {
      const res = await apiPost("/api/timers", { minutes: mins, label: `${mins}m Focus` });
      chatTurns.push({ role: "user", text: `/timer ${mins}` });
      chatTurns.push({ role: "assistant", text: res.reply || `Started ${mins}-minute timer.`, meta: "timer" });
      renderChat();
      toast(`Timer started (${mins}m)`);
    } catch (e) {
      toast(e.message);
    }
  }

  async function analyzeScreen(question) {
    const q = question || "Describe what is on my screen concisely.";
    chatTurns.push({ role: "user", text: `/screen ${q}` });
    setStatus("thinking");
    renderChat("Capturing screen...");
    try {
      const res = await apiPost("/api/vision", { mode: "screen", question: q });
      chatTurns.push({ role: "assistant", text: res.reply || "No response.", meta: res.model || "vision" });
      renderChat();
    } catch (e) {
      chatTurns.push({ role: "assistant", text: `Screen error: ${e.message}`, meta: "error" });
      renderChat();
    } finally {
      setStatus("online");
    }
  }

  async function openFlashcardQuick(topic) {
    switchView("study");
    if (topic) {
      $("fcTopic").value = topic;
      $("fcGenBtn").click();
    } else {
      $("fcTopic").focus();
    }
  }

  // --- Prompt Input, Slash Popover, Drag & Drop ---
  function autoGrowPrompt() {
    const el = $("promptInput");
    el.style.height = "auto";
    el.style.height = Math.min(160, el.scrollHeight) + "px";
  }

  function showSlash(filter) {
    const q = filter.toLowerCase();
    const list = SLASH_COMMANDS.filter((c) => c.cmd.includes(q) || c.desc.toLowerCase().includes(q));
    const pop = $("slashPopover");
    if (!list.length) return hideSlash();
    slashIndex = Math.min(slashIndex, list.length - 1);
    pop.innerHTML = list
      .map(
        (c, i) =>
          `<button class="slash-item ${i === slashIndex ? "active" : ""}" data-cmd="${c.cmd}">
            <span class="slash-cmd">${c.cmd}</span>
            <span class="slash-desc">${escapeHtml(c.desc)}</span>
          </button>`
      )
      .join("");
    pop.classList.remove("hidden");
    pop.querySelectorAll(".slash-item").forEach((b) => {
      b.addEventListener("click", () => {
        $("promptInput").value = `${b.dataset.cmd} `;
        hideSlash();
        $("promptInput").focus();
      });
    });
  }

  function hideSlash() {
    $("slashPopover").classList.add("hidden");
  }

  $("promptInput").addEventListener("input", () => {
    autoGrowPrompt();
    const v = $("promptInput").value;
    if (v.startsWith("/") && !v.includes("\n")) showSlash(v.split(" ")[0]);
    else hideSlash();
  });

  $("promptInput").addEventListener("keydown", (e) => {
    const popOpen = !$("slashPopover").classList.contains("hidden");
    if (popOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const items = [...document.querySelectorAll(".slash-item")];
      if (!items.length) return;
      slashIndex = (slashIndex + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === slashIndex));
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (popOpen) {
        const active = document.querySelector(".slash-item.active");
        if (active && $("promptInput").value.trim() === active.dataset.cmd) {
          sendMessage(active.dataset.cmd);
          return;
        }
        if (active) {
          $("promptInput").value = `${active.dataset.cmd} `;
          hideSlash();
          return;
        }
      }
      sendMessage();
    }
  });

  $("sendBtn").addEventListener("click", () => sendMessage());

  document.querySelectorAll(".starter-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => sendMessage(chip.dataset.prompt));
  });

  // File attach + drag-and-drop chips
  function renderFileChips() {
    const box = $("fileChips");
    if (!attachedFiles.length) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = attachedFiles
      .map(
        (f, i) =>
          `<span class="file-chip">${escapeHtml(f.name)} <button data-rm-file="${i}" aria-label="Remove">✕</button></span>`
      )
      .join("");
    box.querySelectorAll("[data-rm-file]").forEach((b) => {
      b.addEventListener("click", () => {
        attachedFiles.splice(Number(b.dataset.rmFile), 1);
        renderFileChips();
      });
    });
  }

  async function ingestFiles(fileList) {
    for (const file of [...fileList].slice(0, 5)) {
      let snippet = `(${file.type || "binary"}, ${Math.round(file.size / 1024)} KB)`;
      if (/^text\/|json|javascript|markdown|csv|xml/.test(file.type) || /\.(txt|md|js|mjs|ts|py|json|csv|log|html|css)$/i.test(file.name)) {
        snippet = (await file.text()).slice(0, 4000);
      }
      attachedFiles.push({ name: file.name, snippet });
    }
    renderFileChips();
  }

  $("fileInput").addEventListener("change", (e) => {
    if (e.target.files?.length) ingestFiles(e.target.files);
    e.target.value = "";
  });

  const composerEl = $("composer");
  ["dragenter", "dragover"].forEach((ev) =>
    composerEl.addEventListener(ev, (e) => {
      e.preventDefault();
      composerEl.classList.add("dragover");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    composerEl.addEventListener(ev, (e) => {
      e.preventDefault();
      composerEl.classList.remove("dragover");
    })
  );
  composerEl.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) ingestFiles(e.dataTransfer.files);
  });

  // --- Voice Mic + Caption Strip + TTS ---
  function showCaption(text) {
    if (!text) {
      $("captionStrip").classList.add("hidden");
      return;
    }
    $("captionText").textContent = text;
    $("captionStrip").classList.remove("hidden");
  }

  function stopSpeaking() {
    window.speechSynthesis?.cancel();
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
    showCaption("");
    setStatus("online");
  }

  $("stopSpeakBtn").addEventListener("click", () => {
    if (isRecording && recognition) recognition.stop();
    stopSpeaking();
  });

  function pcmToWavUrl(b64, rate = 24000) {
    const bin = atob(b64);
    const len = bin.length;
    const buf = new ArrayBuffer(44 + len);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + len, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, "data"); v.setUint32(40, len, true);
    for (let i = 0; i < len; i++) v.setUint8(44 + i, bin.charCodeAt(i));
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }

  async function speakText(raw) {
    stopSpeaking();
    const clean = String(raw || "")
      .replace(/```[\s\S]*?```/g, " code snippet ")
      .replace(/[*_#`>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 600);
    if (!clean) return;

    if (appState.settings?.ttsProvider === "gemini" && !appState.settings?.offlineMode && appState.keyConfigured) {
      try {
        const chosen = GEMINI_VOICES.some((v) => v.name === appState.settings.voiceName) ? appState.settings.voiceName : "Kore";
        const r = await apiPost("/api/tts", { text: clean, voiceName: chosen });
        if (r.data) {
          const url = pcmToWavUrl(r.data);
          activeAudio = new Audio(url);
          setStatus("speaking");
          showCaption(clean.slice(0, 110));
          activeAudio.onended = () => { stopSpeaking(); URL.revokeObjectURL(url); };
          await activeAudio.play();
          return;
        }
      } catch {}
    }

    if (!("speechSynthesis" in window)) return;
    const voices = window.speechSynthesis.getVoices?.() || [];
    let v = appState.settings?.voiceName ? voices.find((x) => x.name === appState.settings.voiceName) : null;
    if (!v) v = voices.find((x) => /natural|neural|online/i.test(x.name)) || voices.find((x) => x.lang.startsWith("en")) || voices[0];
    const u = new SpeechSynthesisUtterance(clean);
    if (v) u.voice = v;
    u.onstart = () => { setStatus("speaking"); showCaption(clean.slice(0, 110)); };
    u.onend = () => stopSpeaking();
    u.onerror = () => stopSpeaking();
    window.speechSynthesis.speak(u);
  }

  function toggleMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast("Speech recognition not supported in this browser.");
    if (isRecording && recognition) {
      recognition.stop();
      return;
    }
    recognition = new SR();
    recognition.lang = appState.settings?.language || "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onstart = () => {
      isRecording = true;
      $("micBtn").classList.add("recording");
      setStatus("listening");
      showCaption("Listening...");
    };
    recognition.onresult = (e) => {
      const transcript = [...e.results].map((r) => r[0].transcript).join("");
      $("promptInput").value = transcript;
      showCaption(transcript || "Listening...");
      if (e.results[e.results.length - 1].isFinal && transcript.trim()) {
        sendMessage(transcript.trim());
      }
    };
    recognition.onend = () => {
      isRecording = false;
      $("micBtn").classList.remove("recording");
      showCaption("");
      setStatus("online");
    };
    recognition.onerror = () => {
      isRecording = false;
      $("micBtn").classList.remove("recording");
      showCaption("");
      setStatus("online");
    };
    recognition.start();
  }

  $("micBtn").addEventListener("click", toggleMic);

  // --- Helper: Quick AI request via /api/chat ---
  async function askAI(prompt) {
    const res = await apiPost("/api/chat", { message: prompt });
    return res.reply || "";
  }

  // =========================================================================
  // VIEW 2: GOALS & LIFE
  // =========================================================================
  let goals = loadLocal("goals", []);
  let subs = loadLocal("subs", []);
  let decisions = loadLocal("decisions", []);
  let crm = loadLocal("crm", []);
  let workouts = loadLocal("workouts", []);
  let moods = loadLocal("moods", []);
  let monthlyIncome = loadLocal("income", 0);

  function renderGoals() {
    const active = goals.filter((g) => !g.done).length;
    $("goalCountBadge").textContent = `${active} active`;
    $("goalList").innerHTML = goals.length
      ? goals
          .map(
            (g, i) =>
              `<div class="list-item ${g.done ? "done" : ""}">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1">
                  <input type="checkbox" ${g.done ? "checked" : ""} data-goal-tog="${i}" />
                  <span>${escapeHtml(g.text)}</span>
                </label>
                ${g.due ? `<span class="item-meta">${escapeHtml(g.due)}</span>` : ""}
                <button class="del-btn" data-goal-del="${i}">✕</button>
              </div>`
          )
          .join("")
      : `<div class="empty-note">No goals yet. Add one above.</div>`;
    $("goalList").querySelectorAll("[data-goal-tog]").forEach((el) =>
      el.addEventListener("change", () => { goals[el.dataset.goalTog].done = el.checked; saveLocal("goals", goals); renderGoals(); })
    );
    $("goalList").querySelectorAll("[data-goal-del]").forEach((el) =>
      el.addEventListener("click", () => { goals.splice(Number(el.dataset.goalDel), 1); saveLocal("goals", goals); renderGoals(); })
    );
  }

  $("goalAddBtn").addEventListener("click", () => {
    const text = $("goalInput").value.trim();
    if (!text) return;
    goals.unshift({ text, due: $("goalDue").value || "", done: false });
    saveLocal("goals", goals);
    $("goalInput").value = "";
    renderGoals();
  });

  $("goalBreakdownBtn").addEventListener("click", async () => {
    const target = $("goalInput").value.trim() || goals.find((g) => !g.done)?.text;
    if (!target) return toast("Enter or add a goal first.");
    const out = $("goalAiOut");
    out.textContent = "Breaking down into milestones...";
    out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Break down this goal into 5 concrete, actionable steps with estimated effort:\n"${target}"`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  function renderSubs() {
    const monthly = subs.reduce((sum, s) => sum + (s.cycle === "yr" ? s.cost / 12 : s.cost), 0);
    $("subTotalBadge").textContent = `$${monthly.toFixed(2)} / mo`;
    $("subList").innerHTML = subs.length
      ? subs
          .map(
            (s, i) =>
              `<div class="list-item"><span>${escapeHtml(s.name)}</span><span class="item-meta">$${s.cost.toFixed(2)}/${s.cycle}</span><button class="del-btn" data-sub-del="${i}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">Track recurring services here.</div>`;
    $("subList").querySelectorAll("[data-sub-del]").forEach((el) =>
      el.addEventListener("click", () => { subs.splice(Number(el.dataset.subDel), 1); saveLocal("subs", subs); renderSubs(); })
    );
  }
  $("subAddBtn").addEventListener("click", () => {
    const name = $("subName").value.trim();
    const cost = parseFloat($("subCost").value) || 0;
    if (!name || !cost) return;
    subs.unshift({ name, cost, cycle: $("subCycle").value });
    saveLocal("subs", subs);
    $("subName").value = ""; $("subCost").value = "";
    renderSubs();
  });

  function renderExpenses() {
    const exps = appState.expenses || [];
    const spent = exps.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const saved = monthlyIncome - spent;
    $("budgetIncome").textContent = `₹${monthlyIncome.toLocaleString()}`;
    $("budgetSpent").textContent = `₹${spent.toLocaleString()}`;
    $("budgetSaved").textContent = `₹${saved.toLocaleString()}`;
    $("budgetIncomeInput").value = monthlyIncome || "";
    $("expList").innerHTML = exps.slice(0, 8).length
      ? exps
          .slice(0, 8)
          .map(
            (e) =>
              `<div class="list-item"><span>${escapeHtml(e.note || e.description || e.category || "Expense")}</span><span class="item-meta">₹${Number(e.amount || 0).toLocaleString()}</span><button class="del-btn" data-exp-del="${e.id}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">No logged expenses yet.</div>`;
    $("expList").querySelectorAll("[data-exp-del]").forEach((el) =>
      el.addEventListener("click", async () => {
        const res = await apiPost("/api/expenses", { action: "delete", id: el.dataset.expDel });
        if (res.state) syncState(res.state);
      })
    );
  }
  $("budgetSaveBtn").addEventListener("click", () => {
    monthlyIncome = parseFloat($("budgetIncomeInput").value) || 0;
    saveLocal("income", monthlyIncome);
    renderExpenses();
  });
  $("expAddBtn").addEventListener("click", async () => {
    const note = $("expDesc").value.trim();
    const amount = parseFloat($("expAmt").value) || 0;
    if (!note || !amount) return;
    try {
      const res = await apiPost("/api/expenses", { amount, category: "general", note });
      if (res.state) syncState(res.state);
      $("expDesc").value = ""; $("expAmt").value = "";
    } catch (e) { toast(e.message); }
  });

  function renderDecisions() {
    $("decList").innerHTML = decisions.length
      ? decisions
          .map(
            (d, i) =>
              `<div class="list-item"><div><div>${escapeHtml(d.title)}</div><div class="item-meta">${escapeHtml(d.date)} · ${escapeHtml(d.body.slice(0, 80))}</div></div><button class="del-btn" data-dec-del="${i}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">Log major decisions to review later.</div>`;
    $("decList").querySelectorAll("[data-dec-del]").forEach((el) =>
      el.addEventListener("click", () => { decisions.splice(Number(el.dataset.decDel), 1); saveLocal("decisions", decisions); renderDecisions(); })
    );
  }
  $("decSaveBtn").addEventListener("click", () => {
    const title = $("decTitle").value.trim();
    const body = $("decBody").value.trim();
    if (!title) return;
    decisions.unshift({ title, body, date: new Date().toLocaleDateString() });
    saveLocal("decisions", decisions);
    $("decTitle").value = ""; $("decBody").value = "";
    renderDecisions();
  });
  $("decAnalyzeBtn").addEventListener("click", async () => {
    const title = $("decTitle").value.trim();
    const body = $("decBody").value.trim();
    if (!title) return toast("Enter a decision title first.");
    const out = $("decOut");
    out.textContent = "Weighing tradeoffs...";
    out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Analyze this decision concisely with Pros, Cons, Risks, and Recommendation:\nTitle: ${title}\nContext: ${body}`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  function renderCrm() {
    const total = crm.reduce((s, c) => s + Number(c.value || 0), 0);
    $("crmTotalBadge").textContent = `₹${total.toLocaleString()} pipeline`;
    $("crmList").innerHTML = crm.length
      ? crm
          .map(
            (c, i) =>
              `<div class="list-item"><span>${escapeHtml(c.client)}</span><span class="item-meta">${escapeHtml(c.stage)} · ₹${Number(c.value).toLocaleString()}</span><button class="del-btn" data-crm-del="${i}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">Add freelance leads or active clients.</div>`;
    $("crmList").querySelectorAll("[data-crm-del]").forEach((el) =>
      el.addEventListener("click", () => { crm.splice(Number(el.dataset.crmDel), 1); saveLocal("crm", crm); renderCrm(); })
    );
  }
  $("crmAddBtn").addEventListener("click", () => {
    const client = $("crmClient").value.trim();
    if (!client) return;
    crm.unshift({ client, value: parseFloat($("crmVal").value) || 0, stage: $("crmStage").value });
    saveLocal("crm", crm);
    $("crmClient").value = ""; $("crmVal").value = "";
    renderCrm();
  });

  function renderWorkouts() {
    $("woList").innerHTML = workouts.length
      ? workouts
          .slice(0, 10)
          .map(
            (w, i) =>
              `<div class="list-item"><span>${escapeHtml(w.name)}</span><span class="item-meta">${escapeHtml(w.sets)} · ${escapeHtml(w.weight)} · ${escapeHtml(w.date)}</span><button class="del-btn" data-wo-del="${i}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">No sets logged yet.</div>`;
    $("woList").querySelectorAll("[data-wo-del]").forEach((el) =>
      el.addEventListener("click", () => { workouts.splice(Number(el.dataset.woDel), 1); saveLocal("workouts", workouts); renderWorkouts(); })
    );
  }
  $("woAddBtn").addEventListener("click", () => {
    const name = $("woName").value.trim();
    if (!name) return;
    workouts.unshift({ name, sets: $("woSets").value.trim() || "3×10", weight: $("woWeight").value.trim() || "BW", date: new Date().toLocaleDateString() });
    saveLocal("workouts", workouts);
    $("woName").value = ""; $("woSets").value = ""; $("woWeight").value = "";
    renderWorkouts();
  });

  document.querySelectorAll("#moodBar .mood-btn").forEach((b) => {
    b.addEventListener("click", () => {
      selectedMood = Number(b.dataset.mood);
      document.querySelectorAll("#moodBar .mood-btn").forEach((x) => x.classList.toggle("active", x === b));
    });
  });
  function renderMoods() {
    $("moodList").innerHTML = moods.length
      ? moods
          .slice(0, 8)
          .map(
            (m, i) =>
              `<div class="list-item"><span>${"●".repeat(m.score)}${"○".repeat(5 - m.score)} ${escapeHtml(m.note)}</span><span class="item-meta">${escapeHtml(m.date)}</span><button class="del-btn" data-mood-del="${i}">✕</button></div>`
          )
          .join("")
      : `<div class="empty-note">Track daily energy &amp; mood.</div>`;
    $("moodList").querySelectorAll("[data-mood-del]").forEach((el) =>
      el.addEventListener("click", () => { moods.splice(Number(el.dataset.moodDel), 1); saveLocal("moods", moods); renderMoods(); })
    );
  }
  $("moodAddBtn").addEventListener("click", () => {
    const note = $("moodNote").value.trim() || "Checked in";
    moods.unshift({ score: selectedMood, note, date: new Date().toLocaleDateString() });
    saveLocal("moods", moods);
    $("moodNote").value = "";
    renderMoods();
  });

  // =========================================================================
  // VIEW 3: STUDY & DEV
  // =========================================================================
  let fsrsDeck = loadLocal("fsrsDeck", []);
  let activeCardIdx = -1;

  function updateFsrsBadge() {
    const due = fsrsDeck.filter((c) => (c.dueAt || 0) <= Date.now()).length;
    $("fsrsDueBadge").textContent = `${due} due`;
  }

  function showCard(idx) {
    activeCardIdx = idx;
    const stage = $("fsrsStage");
    if (idx < 0 || !fsrsDeck[idx]) {
      stage.innerHTML = `<div class="empty-note">All caught up! Generate more cards or come back later.</div>`;
      updateFsrsBadge();
      return;
    }
    const c = fsrsDeck[idx];
    stage.innerHTML = `
      <div class="fsrs-q">${escapeHtml(c.q)}</div>
      <div class="fsrs-a hidden" id="fsrsAns">${escapeHtml(c.a)}</div>
      <div class="fsrs-actions">
        <button class="btn" id="fsrsRevealBtn">Show Answer</button>
        <button class="btn danger hidden" data-grade="again">Again (1m)</button>
        <button class="btn hidden" data-grade="good">Good (${Math.max(1, Math.round((c.intervalDays || 1) * 2))}d)</button>
        <button class="btn primary hidden" data-grade="easy">Easy (${Math.max(4, Math.round((c.intervalDays || 1) * 3.5))}d)</button>
      </div>`;
    $("fsrsRevealBtn").addEventListener("click", () => {
      $("fsrsAns").classList.remove("hidden");
      $("fsrsRevealBtn").classList.add("hidden");
      stage.querySelectorAll("[data-grade]").forEach((b) => b.classList.remove("hidden"));
    });
    stage.querySelectorAll("[data-grade]").forEach((b) => {
      b.addEventListener("click", () => {
        const g = b.dataset.grade;
        const card = fsrsDeck[activeCardIdx];
        if (g === "again") {
          card.intervalDays = 0;
          card.dueAt = Date.now() + 60_000;
        } else if (g === "good") {
          card.intervalDays = Math.max(1, Math.round((card.intervalDays || 0.5) * 2));
          card.dueAt = Date.now() + card.intervalDays * 86_400_000;
        } else {
          card.intervalDays = Math.max(4, Math.round((card.intervalDays || 1) * 3.5));
          card.dueAt = Date.now() + card.intervalDays * 86_400_000;
        }
        saveLocal("fsrsDeck", fsrsDeck);
        updateFsrsBadge();
        pickNextCard();
      });
    });
    updateFsrsBadge();
  }

  function pickNextCard() {
    const dueIdx = fsrsDeck.findIndex((c) => (c.dueAt || 0) <= Date.now());
    showCard(dueIdx);
  }

  $("fcGenBtn").addEventListener("click", async () => {
    const topic = $("fcTopic").value.trim();
    if (!topic) return toast("Enter a topic.");
    $("fsrsStage").innerHTML = `<div class="empty-note">Generating flashcards...</div>`;
    try {
      const res = await apiPost("/api/flashcards", { topic });
      const added = (res.cards || []).map((c) => ({ q: c.q, a: c.a, intervalDays: 0, dueAt: Date.now() }));
      fsrsDeck = [...added, ...fsrsDeck];
      saveLocal("fsrsDeck", fsrsDeck);
      toast(`Added ${added.length} cards`);
      pickNextCard();
    } catch (e) {
      $("fsrsStage").innerHTML = `<div class="empty-note">Error: ${escapeHtml(e.message)}</div>`;
    }
  });
  $("fcNextBtn").addEventListener("click", pickNextCard);

  $("atsBtn").addEventListener("click", async () => {
    const resume = $("atsResume").value.trim();
    const jd = $("atsJd").value.trim();
    if (!resume || !jd) return toast("Paste both resume and job description.");
    const out = $("atsOut"); out.textContent = "Scoring ATS match..."; out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Score this resume against the JD (0-100 ATS score), list missing keywords, and give 3 quick fixes.\n\nRESUME:\n${resume.slice(0, 3500)}\n\nJD:\n${jd.slice(0, 2500)}`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("intAskBtn").addEventListener("click", async () => {
    const role = $("intRole").value.trim() || "Software Engineer";
    const level = $("intLevel").value;
    const out = $("intOut"); out.textContent = "Generating question..."; out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Ask ONE sharp ${level}-level interview question for a ${role}. No answer yet.`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });
  $("intEvalBtn").addEventListener("click", async () => {
    const ans = $("intAnswer").value.trim();
    const q = $("intOut").textContent.trim();
    if (!ans) return toast("Write your answer first.");
    const out = $("intOut"); out.textContent = "Evaluating..."; out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Evaluate this interview answer concisely (Score /10, strengths, improvements).\nQuestion: ${q}\nAnswer: ${ans}`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("builderBtn").addEventListener("click", async () => {
    const kind = $("builderKind").value;
    const prompt = $("builderPrompt").value.trim();
    if (!prompt) return;
    const out = $("builderOut"); out.textContent = `Building ${kind.toUpperCase()}...`; out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Generate a clean, accurate ${kind.toUpperCase()} for: "${prompt}". Show the expression/query first, then a 1-2 line explanation.`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("diffBtn").addEventListener("click", async () => {
    const diff = $("diffInput").value.trim();
    if (!diff) return;
    const out = $("diffOut"); out.textContent = "Reviewing diff..."; out.classList.remove("hidden");
    try {
      out.textContent = await askAI(`Review this git diff for bugs, security risks, edge cases, and readability improvements. Be concise:\n\n${diff.slice(0, 5000)}`);
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("apiSendBtn").addEventListener("click", async () => {
    const method = $("apiMethod").value;
    const url = $("apiUrl").value.trim();
    const rawBody = $("apiBody").value.trim();
    const out = $("apiOut"); out.textContent = "Sending..."; out.classList.remove("hidden");
    const t0 = performance.now();
    try {
      const opts = { method, headers: {} };
      if (rawBody && method !== "GET" && method !== "DELETE") {
        opts.headers["Content-Type"] = "application/json";
        opts.body = rawBody;
      }
      const res = await fetch(url, opts);
      const ms = Math.round(performance.now() - t0);
      const text = await res.text();
      out.textContent = `HTTP ${res.status} · ${ms} ms\n\n${text.slice(0, 4000)}`;
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  function runCanvas() {
    $("canvasFrame").srcdoc = $("canvasCode").value;
  }
  $("canvasRunBtn").addEventListener("click", runCanvas);
  $("canvasGenBtn").addEventListener("click", async () => {
    const p = $("canvasPrompt").value.trim();
    if (!p) return toast("Enter a mini-app prompt.");
    toast("Generating mini-app...");
    try {
      const reply = await askAI(`Return ONLY a complete self-contained HTML document (inline CSS + JS, dark background #0f1115, text #ededef, accent #22c55e, NO markdown fences) for: ${p}`);
      const cleaned = reply.replace(/^```[\w]*\n?/gm, "").replace(/```$/gm, "").trim();
      $("canvasCode").value = cleaned;
      runCanvas();
    } catch (e) { toast(e.message); }
  });

  // =========================================================================
  // VIEW 4: SECURITY & PC
  // =========================================================================
  $("phishBtn").addEventListener("click", () => {
    const raw = $("phishUrl").value.trim();
    const out = $("phishOut"); out.classList.remove("hidden");
    if (!raw) return (out.textContent = "Enter a URL to inspect.");
    const flags = [];
    try {
      const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
      if (u.protocol !== "https:") flags.push("Not HTTPS (unencrypted)");
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) flags.push("Raw IP address host");
      if (u.hostname.split(".").length > 4) flags.push("Excessive subdomains");
      if (/xn--/i.test(u.hostname)) flags.push("Punycode/IDN homograph risk");
      if (/@/.test(raw)) flags.push("Contains '@' authority trick");
      if (/(login|verify|secure|update|bank|wallet|password)/i.test(u.hostname + u.pathname) && u.hostname.includes("-"))
        flags.push("Hyphenated credential-themed domain");
      if (/(zip|mov|tk|ml|ga|cf|gq)$/i.test(u.hostname)) flags.push("High-risk TLD");
      out.textContent = flags.length
        ? `Risk: ELEVATED (${flags.length} signals)\nHost: ${u.hostname}\n- ${flags.join("\n- ")}`
        : `Risk: LOW (no heuristic red flags)\nHost: ${u.hostname}`;
    } catch {
      out.textContent = "Invalid URL format.";
    }
  });

  $("vaultBtn").addEventListener("click", () => {
    const text = $("vaultInput").value;
    const out = $("vaultOut"); out.classList.remove("hidden");
    const patterns = [
      ["Google/Gemini Key", /AIza[0-9A-Za-z\-_]{35}/g],
      ["OpenAI/Groq Key", /\b(sk|gsk)_[A-Za-z0-9\-_]{20,}/g],
      ["GitHub Token", /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
      ["AWS Access Key", /\bAKIA[0-9A-Z]{16}\b/g],
      ["JWT Token", /\beyJ[A-Za-z0-9\-_]+\.eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g],
      ["Private Key Block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
    ];
    const hits = [];
    for (const [label, re] of patterns) {
      const m = text.match(re);
      if (m) hits.push(`${label}: ${m.length} match(es)`);
    }
    out.textContent = hits.length
      ? `⚠️ Secrets detected (scanned 100% locally):\n- ${hits.join("\n- ")}`
      : "✓ Clean — no common secret patterns detected.";
  });

  $("dlPreviewBtn").addEventListener("click", async () => {
    const out = $("dlOut"); out.textContent = "Generating dry-run preview..."; out.classList.remove("hidden");
    try {
      const reply = await askAI("Propose a safe folder organization plan for a typical Windows Downloads folder (Docs, Images, Archives, Installers, Code, Media). Preview only, do not move files.");
      lastDlPlan = reply;
      out.textContent = `DRY-RUN PREVIEW:\n${reply}`;
      $("dlExecBtn").disabled = false;
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("dlExecBtn").addEventListener("click", async () => {
    if (!lastDlPlan) return;
    if (!confirm("Execute Smart Downloads organization plan? Files will be sorted by category folder.")) return;
    const out = $("dlOut");
    out.textContent += "\n\nSending organize command to GROOT...";
    try {
      const reply = await askAI("Organize my Downloads folder by file type safely (confirming any destructive step first).");
      out.textContent = reply;
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("guardBtn").addEventListener("click", () => {
    const val = $("guardInput").value.trim().toLowerCase();
    const out = $("guardOut"); out.classList.remove("hidden");
    if (!val) return (out.textContent = "Enter a filename or URL.");
    const warnings = [];
    if (/\.(pdf|doc|jpg|png|txt)\.(exe|scr|bat|cmd|ps1|vbs|js)$/i.test(val)) warnings.push("CRITICAL: Double-extension masquerading executable");
    if (/\.(exe|msi|scr|bat|cmd|ps1|vbs|dll)$/i.test(val)) warnings.push("Executable/script file — verify publisher signature before running");
    if (/(crack|keygen|patch|loader|free-nitro)/i.test(val)) warnings.push("High malware risk keyword detected");
    out.textContent = warnings.length
      ? `⚠️ Caution:\n- ${warnings.join("\n- ")}`
      : "✓ No obvious file-extension or naming red flags. Still scan unknown downloads.";
  });

  $("lanScanBtn").addEventListener("click", async () => {
    const out = $("lanOut"); out.textContent = "Running arp -a check..."; out.classList.remove("hidden");
    try {
      const res = await apiPost("/api/terminal", { cmd: "ip" });
      const sh = await apiPost("/api/shell", { cmd: "ipconfig" });
      out.textContent = `Local IPv4: ${res.output || "unknown"}\n\n${sh.output || sh.message || ""}\n\n(Note: arp -a is restricted by Zero-Trust Shell Firewall; run \`arp -a\` in a local terminal if full ARP table is needed.)`;
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  $("ollamaBenchBtn").addEventListener("click", async () => {
    const out = $("ollamaOut"); out.textContent = "Benchmarking local Ollama..."; out.classList.remove("hidden");
    const t0 = performance.now();
    try {
      const st = await apiGet("/api/state");
      const msState = Math.round(performance.now() - t0);
      if (!st.ollama?.running) {
        out.textContent = `Ollama is offline (checked in ${msState} ms).\nStart Ollama locally to benchmark token throughput.`;
        return;
      }
      out.textContent = `Ollama online · Models: ${(st.ollama.models || []).join(", ") || "none"}\nStatus check latency: ${msState} ms`;
    } catch (e) { out.textContent = `Error: ${e.message}`; }
  });

  // =========================================================================
  // VIEW 5: SETTINGS
  // =========================================================================
  document.querySelectorAll("#themeSeg button").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
  });

  document.querySelectorAll("#modeSeg button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const offlineMode = btn.dataset.mode === "offline";
      if (await saveSettings({ offlineMode })) toast(offlineMode ? "OFFLINE mode enabled" : "AUTO mode enabled");
    });
  });

  document.querySelectorAll("#ttsSeg button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ttsProvider = btn.dataset.tts;
      if (await saveSettings({ ttsProvider })) {
        populateVoices();
        toast(`Voice engine: ${ttsProvider}`);
      }
    });
  });

  function populateVoices() {
    const sel = $("voiceSelect");
    if (!sel) return;
    const provider = appState.settings?.ttsProvider || "browser";
    const current = appState.settings?.voiceName || "";
    if (provider === "gemini") {
      sel.innerHTML = GEMINI_VOICES.map(
        (v) => `<option value="${v.name}" ${v.name === current ? "selected" : ""}>${v.label}</option>`
      ).join("");
      return;
    }
    const voices = (window.speechSynthesis?.getVoices?.() || [])
      .slice()
      .sort((a, b) => (/natural|neural|online/i.test(a.name) ? 0 : 1) - (/natural|neural|online/i.test(b.name) ? 0 : 1) || a.name.localeCompare(b.name));
    sel.innerHTML = [
      `<option value="">Auto (Best Natural Voice)</option>`,
      ...voices.map(
        (v) => `<option value="${escapeHtml(v.name)}" ${v.name === current ? "selected" : ""}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`
      ),
    ].join("");
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.onvoiceschanged = populateVoices;
  }

  $("voiceSelect").addEventListener("change", async () => {
    const voiceName = $("voiceSelect").value;
    if (await saveSettings({ voiceName })) toast("Voice saved");
  });

  $("voiceTestBtn").addEventListener("click", () => {
    speakText(`Hello ${appState.settings?.userName || "Boss"}, GROOT minimal voice check complete.`);
  });

  $("wakeSaveBtn").addEventListener("click", async () => {
    const wakePhrase = $("wakePhraseInput").value.trim() || "hey groot";
    if (await saveSettings({ wakePhrase })) toast(`Wake phrase: "${wakePhrase}"`);
  });

  // API Setup Modal
  const closeApiModal = () => $("apiModal").classList.add("hidden");
  $("openApiModalBtn").addEventListener("click", () => {
    $("setupName").value = appState.settings?.userName || "";
    $("setupCity").value = appState.settings?.city || "";
    $("apiModal").classList.remove("hidden");
  });
  $("closeApiModal").addEventListener("click", closeApiModal);
  $("cancelApiModal").addEventListener("click", closeApiModal);
  $("saveApiSetupBtn").addEventListener("click", async () => {
    const body = {
      userName: $("setupName").value.trim() || "Boss",
      city: $("setupCity").value.trim() || "Delhi",
    };
    const g = $("setupGemini").value.trim(); if (g) body.geminiApiKey = g;
    const gr = $("setupGroq").value.trim(); if (gr) body.groqApiKey = gr;
    const or = $("setupOpenrouter").value.trim(); if (or) body.openrouterApiKey = or;
    const oa = $("setupOpenai").value.trim(); if (oa) body.openaiApiKey = oa;
    try {
      const res = await apiPost("/api/setup", body);
      if (res.state) syncState(res.state);
      $("setupGemini").value = ""; $("setupGroq").value = ""; $("setupOpenrouter").value = ""; $("setupOpenai").value = "";
      closeApiModal();
      toast("API setup saved");
    } catch (e) { toast(e.message); }
  });

  $("powerOffBtn").addEventListener("click", async () => {
    if (!confirm("Power off GROOT local server now?")) return;
    try {
      await apiPost("/api/shutdown", {});
      toast("GROOT is shutting down.");
      setStatus("");
    } catch (e) { toast(e.message); }
  });

  // --- Global Keyboard Shortcuts (Ctrl+K, Alt+M, Esc) ---
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      switchView("chat");
      $("promptInput").focus();
      showSlash("/");
    } else if (e.altKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      toggleMic();
    } else if (e.key === "Escape") {
      hideSlash();
      closeApiModal();
    }
  });

  // --- Boot ---
  applyTheme(loadLocal("theme", "dark"));
  renderGoals();
  renderSubs();
  renderDecisions();
  renderCrm();
  renderWorkouts();
  renderMoods();
  renderPinned();
  updateFsrsBadge();
  runCanvas();

  apiGet("/api/state")
    .then(syncState)
    .catch(() => {
      setStatus("");
      toast("Could not reach GROOT server.");
    });
})();
