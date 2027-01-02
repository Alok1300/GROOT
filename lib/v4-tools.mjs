// GROOT v4.0 Dev, Study & Security tools (zero external dependencies)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import dns from "node:dns/promises";
import { execFileSync } from "node:child_process";
import { saveStore, uid, todayKey } from "./storage.mjs";
import { redact } from "./safety.mjs";
import { quickGenerate } from "./gemini.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const API_TIMEOUT_MS = 8000;
const API_MAX_BODY_CHARS = 8000;
const MAX_DIFF_CHARS = 12000;

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "as", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "shall", "should",
  "can", "could", "may", "might", "must", "that", "this", "these", "those", "it",
  "its", "we", "our", "you", "your", "they", "their", "he", "she", "his", "her",
  "who", "what", "when", "where", "why", "how", "all", "any", "both", "each",
  "more", "most", "other", "some", "such", "no", "nor", "not", "only", "own",
  "same", "so", "than", "too", "very", "just", "about", "into", "over", "after",
  "experience", "years", "year", "work", "working", "team", "role", "ability",
  "skills", "skill", "strong", "good", "great", "plus", "preferred", "required",
  "requirements", "responsibilities", "including", "using", "across", "within",
]);

function parseJsonLoose(text, fallback = null) {
  if (!text) return fallback;
  const raw = String(text).trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function extractKeywords(text, limit = 30) {
  const counts = new Map();
  const words = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.\-\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

  for (const w of words) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word]) => word);
}

// ---------------------------------------------------------------------------
// 1. Spaced-Repetition Flashcards (SM-2 / FSRS-lite)
// ---------------------------------------------------------------------------

export function addSrsCard(store, q, a, deck = "General") {
  const question = String(q || "").trim();
  const answer = String(a || "").trim();
  if (!question || !answer) {
    throw new Error("Both question (q) and answer (a) are required.");
  }
  if (!Array.isArray(store.flashcards)) {
    store.flashcards = [];
  }
  const now = new Date().toISOString();
  const card = {
    id: uid(),
    deck: String(deck || "General").trim() || "General",
    q: question,
    a: answer,
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    dueAt: now,
    createdAt: now,
    lastReviewedAt: null,
  };
  store.flashcards.unshift(card);
  saveStore(store);
  return card;
}

export function reviewSrsCard(store, cardId, rating) {
  const normalized = String(rating || "").toLowerCase().trim();
  if (!["again", "good", "easy"].includes(normalized)) {
    throw new Error("rating must be one of: 'again', 'good', 'easy'.");
  }
  if (!Array.isArray(store.flashcards)) {
    throw new Error("No flashcards found in store.");
  }
  const card = store.flashcards.find((c) => c.id === cardId);
  if (!card) {
    throw new Error(`Flashcard not found: ${cardId}`);
  }

  let ease = Number(card.ease) || 2.5;
  let reps = Number(card.reps) || 0;
  let lapses = Number(card.lapses) || 0;
  let intervalDays = Number(card.intervalDays) || 0;
  let nextDueMs = Date.now();

  if (normalized === "again") {
    reps = 0;
    lapses += 1;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    intervalDays = 0;
    nextDueMs = Date.now() + 10 * 60 * 1000; // Re-queue in 10 minutes
  } else if (normalized === "good") {
    reps += 1;
    if (reps === 1) intervalDays = 1;
    else if (reps === 2) intervalDays = 3;
    else intervalDays = Math.max(1, Math.round(intervalDays * ease));
    nextDueMs = Date.now() + intervalDays * DAY_MS;
  } else {
    // easy
    reps += 1;
    ease = Math.min(3.0, Number((ease + 0.15).toFixed(2)));
    if (reps === 1) intervalDays = 4;
    else intervalDays = Math.max(4, Math.round(Math.max(intervalDays, 2) * ease * 1.3));
    nextDueMs = Date.now() + intervalDays * DAY_MS;
  }

  card.ease = ease;
  card.reps = reps;
  card.lapses = lapses;
  card.intervalDays = intervalDays;
  card.lastReviewedAt = new Date().toISOString();
  card.dueAt = new Date(nextDueMs).toISOString();

  saveStore(store);
  return card;
}

export function getDueSrsCards(store) {
  const cards = Array.isArray(store.flashcards) ? store.flashcards : [];
  const now = Date.now();
  return cards
    .filter((c) => !c.dueAt || new Date(c.dueAt).getTime() <= now)
    .sort((a, b) => new Date(a.dueAt || 0).getTime() - new Date(b.dueAt || 0).getTime());
}

// ---------------------------------------------------------------------------
// 2. Resume Tailor & ATS Scorer
// ---------------------------------------------------------------------------

export async function scoreResumeATS(resumeText, jobDesc, store) {
  const cleanResume = redact(String(resumeText || "").trim());
  const cleanJob = redact(String(jobDesc || "").trim());
  if (!cleanResume || !cleanJob) {
    throw new Error("Both resumeText and jobDesc are required.");
  }

  const jobKeywords = extractKeywords(cleanJob, 25);
  const resumeLower = cleanResume.toLowerCase();
  const matchedKeywords = [];
  const missingKeywords = [];
  for (const kw of jobKeywords) {
    if (resumeLower.includes(kw)) matchedKeywords.push(kw);
    else missingKeywords.push(kw);
  }
  const localScore = jobKeywords.length
    ? Math.round((matchedKeywords.length / jobKeywords.length) * 100)
    : 0;

  const prompt = [
    "Act as an ATS (Applicant Tracking System) resume reviewer.",
    "Return ONLY valid JSON with keys:",
    `{"matchScore": number (0-100), "missingKeywords": string[], "suggestions": string[]}`,
    "Keep suggestions concise (3-5 bullet strings).",
    "",
    `JOB DESCRIPTION:\n${cleanJob.slice(0, 3000)}`,
    "",
    `RESUME:\n${cleanResume.slice(0, 4000)}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  const parsed = parseJsonLoose(text, null);

  return {
    matchScore:
      typeof parsed?.matchScore === "number"
        ? Math.max(0, Math.min(100, Math.round(parsed.matchScore)))
        : localScore,
    matchedKeywords,
    missingKeywords: Array.isArray(parsed?.missingKeywords) && parsed.missingKeywords.length
      ? parsed.missingKeywords.slice(0, 20)
      : missingKeywords.slice(0, 20),
    suggestions: Array.isArray(parsed?.suggestions) && parsed.suggestions.length
      ? parsed.suggestions.slice(0, 8)
      : [text || "Add more measurable achievements matching the job description keywords."],
    model,
  };
}

// ---------------------------------------------------------------------------
// 3. Live Interview Simulator
// ---------------------------------------------------------------------------

export async function generateInterviewQuestion(role, type = "technical", store) {
  const cleanRole = redact(String(role || "Software Engineer").trim());
  const cleanType = redact(String(type || "technical").trim().toLowerCase());
  const prompt = [
    `Generate ONE realistic ${cleanType} interview question for a ${cleanRole} candidate.`,
    "Return ONLY the question text without preamble, numbering, or extra commentary.",
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return {
    role: cleanRole,
    type: cleanType,
    question: text.trim(),
    model,
  };
}

export async function evaluateInterviewAnswer(question, answer, store) {
  const cleanQ = redact(String(question || "").trim());
  const cleanA = redact(String(answer || "").trim());
  if (!cleanQ || !cleanA) {
    throw new Error("Both question and answer are required.");
  }
  const prompt = [
    "Evaluate this interview answer like a senior hiring manager.",
    "Return ONLY valid JSON with keys:",
    `{"score": number (1-10), "strengths": string[], "improvements": string[], "sampleAnswer": string}`,
    "",
    `QUESTION: ${cleanQ}`,
    `ANSWER: ${cleanA.slice(0, 3000)}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  const parsed = parseJsonLoose(text, null);

  if (parsed && typeof parsed === "object") {
    return {
      score: Math.max(1, Math.min(10, Number(parsed.score) || 5)),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements : [],
      sampleAnswer: String(parsed.sampleAnswer || ""),
      model,
    };
  }
  return {
    score: null,
    strengths: [],
    improvements: [],
    feedback: text.trim(),
    model,
  };
}

// ---------------------------------------------------------------------------
// 4. Regex / Cron / SQL Builder
// ---------------------------------------------------------------------------

export async function buildDevPattern(kind, description, store) {
  const cleanKind = String(kind || "").toLowerCase().trim();
  if (!["regex", "cron", "sql"].includes(cleanKind)) {
    throw new Error("kind must be one of: 'regex', 'cron', 'sql'.");
  }
  const cleanDesc = redact(String(description || "").trim());
  if (!cleanDesc) {
    throw new Error("description is required.");
  }

  const prompt = [
    `Build a clean, safe ${cleanKind.toUpperCase()} pattern/query for this requirement:`,
    cleanDesc,
    "Return ONLY valid JSON with keys:",
    `{"kind": "${cleanKind}", "pattern": string, "explanation": string, "examples": string[]}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  const parsed = parseJsonLoose(text, null);

  return {
    kind: cleanKind,
    pattern: String(parsed?.pattern || text || "").trim(),
    explanation: String(parsed?.explanation || "").trim(),
    examples: Array.isArray(parsed?.examples) ? parsed.examples : [],
    model,
  };
}

// ---------------------------------------------------------------------------
// 5. Git Diff & PR Reviewer
// ---------------------------------------------------------------------------

export async function reviewLocalGitDiff(repoPath, store) {
  const target = path.resolve(String(repoPath || process.cwd()));
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`Directory not found: ${target}`);
  }

  const execOpts = {
    cwd: target,
    encoding: "utf8",
    timeout: 8000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  };

  let stat = "";
  let diff = "";
  let stagedOnly = false;
  try {
    stat = execFileSync("git", ["diff", "--no-color", "--stat"], execOpts).trim();
    diff = execFileSync("git", ["diff", "--no-color"], execOpts);
    if (!diff.trim()) {
      stat = execFileSync("git", ["diff", "--cached", "--no-color", "--stat"], execOpts).trim();
      diff = execFileSync("git", ["diff", "--cached", "--no-color"], execOpts);
      stagedOnly = true;
    }
  } catch (err) {
    throw new Error(`git diff failed in ${target}: ${err.message}`);
  }

  if (!diff.trim()) {
    return {
      ok: true,
      repoPath: target,
      stagedOnly,
      stat: "",
      review: "No unstaged or staged changes found to review.",
      truncated: false,
      model: null,
    };
  }

  const redacted = redact(diff);
  const truncated = redacted.length > MAX_DIFF_CHARS;
  const snippet = truncated ? redacted.slice(0, MAX_DIFF_CHARS) + "\n...[diff truncated]" : redacted;

  const prompt = [
    "You are a senior code & security reviewer. Review this git diff concisely.",
    "Report: 1) Bugs or logic risks, 2) Security issues, 3) Quick improvement suggestions.",
    "Use crisp bullet points.",
    "",
    stat ? `STATS:\n${redact(stat)}\n` : "",
    `DIFF:\n${snippet}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return {
    ok: true,
    repoPath: target,
    stagedOnly,
    stat: redact(stat),
    review: text.trim(),
    truncated,
    model,
  };
}

// ---------------------------------------------------------------------------
// 6. Safe API Playground Proxy (SSRF-protected)
// ---------------------------------------------------------------------------

function isPrivateIpv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIp(address) {
  const clean = String(address || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  const ipVer = net.isIP(clean);
  if (ipVer === 4) return isPrivateIpv4(clean);
  if (ipVer === 6) {
    if (clean === "::1" || clean === "::") return true;
    if (clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) return true;
    if (clean.startsWith("::ffff:")) {
      const mapped = clean.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateIpv4(mapped);
    }
    return false;
  }
  return true;
}

function isBlockedHostname(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal"
  ) {
    return true;
  }
  if (net.isIP(h)) return isBlockedIp(h);
  return false;
}

async function assertSafeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("Invalid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked protocol: ${parsed.protocol}. Only http/https allowed.`);
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error(`Blocked private/local host: ${parsed.hostname}`);
  }
  if (!net.isIP(parsed.hostname.replace(/^\[|\]$/g, ""))) {
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (!records.length) {
      throw new Error(`Could not resolve host: ${parsed.hostname}`);
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error(`Blocked resolved private IP (${rec.address}) for ${parsed.hostname}`);
      }
    }
  }
  return parsed;
}

export async function runApiPlaygroundRequest(method, url, headers = {}, body = undefined) {
  const verb = String(method || "GET").toUpperCase().trim();
  const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
  if (!allowedMethods.has(verb)) {
    throw new Error(`Unsupported HTTP method: ${verb}`);
  }

  const parsed = await assertSafeUrl(url);
  const safeHeaders = {};
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      const lk = k.toLowerCase().trim();
      if (["host", "connection", "content-length", "transfer-encoding"].includes(lk)) continue;
      if (v !== undefined && v !== null) safeHeaders[k] = String(v);
    }
  }

  const init = {
    method: verb,
    headers: safeHeaders,
    redirect: "error",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  };

  if (body !== undefined && body !== null && verb !== "GET" && verb !== "HEAD") {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    if (!Object.keys(safeHeaders).some((k) => k.toLowerCase() === "content-type") && typeof body === "object") {
      init.headers["Content-Type"] = "application/json";
    }
  }

  const startedAt = Date.now();
  const res = await fetch(parsed.toString(), init);
  const rawText = verb === "HEAD" ? "" : await res.text();
  const elapsedMs = Date.now() - startedAt;
  const truncated = rawText.length > API_MAX_BODY_CHARS;
  const responseHeaders = {};
  res.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    url: parsed.toString(),
    elapsedMs,
    headers: responseHeaders,
    body: truncated ? rawText.slice(0, API_MAX_BODY_CHARS) : rawText,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// 7. Download Safety Guard
// ---------------------------------------------------------------------------

const EXEC_EXTS = new Set([".exe", ".msi", ".msp", ".scr", ".pif", ".com", ".hta", ".cpl", ".dll", ".sys"]);
const SCRIPT_EXTS = new Set([".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".sh", ".reg"]);
const DECOY_EXTS = new Set([".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png", ".gif", ".txt", ".mp3", ".mp4", ".zip"]);

export function scanRecentDownloads() {
  const folder = path.join(os.homedir(), "Downloads");
  if (!fs.existsSync(folder)) {
    return { ok: false, folder, scannedCount: 0, riskyCount: 0, files: [], error: "Downloads folder not found." };
  }

  const entries = fs.readdirSync(folder, { withFileTypes: true });
  const stats = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(folder, entry.name);
    try {
      const st = fs.statSync(fullPath);
      stats.push({ name: entry.name, fullPath, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // Skip unreadable files
    }
  }

  const recent = stats.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 20);
  const files = recent.map((f) => {
    const lower = f.name.toLowerCase();
    const parts = lower.split(".");
    const lastExt = parts.length > 1 ? `.${parts[parts.length - 1]}` : "";
    const prevExt = parts.length > 2 ? `.${parts[parts.length - 2]}` : "";
    const reasons = [];
    let risk = "low";

    if (parts.length > 2 && DECOY_EXTS.has(prevExt) && (EXEC_EXTS.has(lastExt) || SCRIPT_EXTS.has(lastExt))) {
      risk = "high";
      reasons.push(`Double extension (${prevExt}${lastExt})`);
    } else if (EXEC_EXTS.has(lastExt)) {
      risk = "medium";
      reasons.push(`Executable/installer (${lastExt})`);
    } else if (SCRIPT_EXTS.has(lastExt)) {
      risk = "medium";
      reasons.push(`Runnable script (${lastExt})`);
    }

    return {
      name: f.name,
      size: f.size,
      modifiedAt: new Date(f.mtimeMs).toISOString(),
      extension: lastExt || "(none)",
      risk,
      reasons,
    };
  });

  return {
    ok: true,
    folder,
    scannedCount: files.length,
    riskyCount: files.filter((f) => f.risk !== "low").length,
    files,
  };
}

// ---------------------------------------------------------------------------
// 8. Network Device Monitor
// ---------------------------------------------------------------------------

export function listLanDevices() {
  const output = execFileSync("arp", ["-a"], {
    encoding: "utf8",
    timeout: 8000,
    windowsHide: true,
  });

  const devices = [];
  let currentInterface = "";
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const ifaceMatch = line.match(/^Interface:\s+(\d{1,3}(?:\.\d{1,3}){3})/i);
    if (ifaceMatch) {
      currentInterface = ifaceMatch[1];
      continue;
    }
    const rowMatch = line.match(/^(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5}|[0-9a-f]{2}(?::[0-9a-f]{2}){5})\s+(\S+)/i);
    if (rowMatch) {
      devices.push({
        ip: rowMatch[1],
        mac: rowMatch[2].toLowerCase().replace(/:/g, "-"),
        type: rowMatch[3].toLowerCase(),
        interface: currentInterface || null,
      });
    }
  }

  return {
    ok: true,
    count: devices.length,
    devices,
  };
}

// ---------------------------------------------------------------------------
// 9. Auto-Documentation Generator
// ---------------------------------------------------------------------------

const IGNORE_NAMES = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage", ".DS_Store"]);

export async function generateRepoReadme(folderPath, store) {
  const target = path.resolve(String(folderPath || process.cwd()));
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`Directory not found: ${target}`);
  }

  const dirents = fs.readdirSync(target, { withFileTypes: true });
  const entries = dirents
    .filter((d) => !IGNORE_NAMES.has(d.name) && !d.name.startsWith(".env"))
    .slice(0, 80)
    .map((d) => (d.isDirectory() ? `${d.name}/` : d.name))
    .sort((a, b) => {
      const aDir = a.endsWith("/");
      const bDir = b.endsWith("/");
      if (aDir !== bDir) return aDir ? -1 : 1;
      return a.localeCompare(b);
    });

  let pkgInfo = "";
  const pkgPath = path.join(target, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      pkgInfo = redact(
        JSON.stringify(
          {
            name: pkg.name,
            version: pkg.version,
            description: pkg.description,
            scripts: pkg.scripts,
            type: pkg.type,
          },
          null,
          2
        )
      );
    } catch {
      pkgInfo = "";
    }
  }

  const prompt = [
    "Draft a clean, concise README.md snippet for this repository.",
    "Include: Title, short Overview, Project Structure (tree list), Setup/Usage, and Scripts (if available).",
    "Do not invent features that aren't implied by the files.",
    "",
    `FOLDER NAME: ${path.basename(target)}`,
    `TOP-LEVEL ENTRIES:\n${entries.join("\n")}`,
    pkgInfo ? `\nPACKAGE.JSON SUMMARY:\n${pkgInfo}` : "",
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return {
    ok: true,
    folderPath: target,
    entries,
    readme: text.trim(),
    model,
  };
}

// ---------------------------------------------------------------------------
// 10. Reading Queue & Sunday Digest
// ---------------------------------------------------------------------------

export function addToReadingQueue(store, title, url = "", notes = "") {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) {
    throw new Error("title is required.");
  }
  if (!Array.isArray(store.readingQueue)) {
    store.readingQueue = [];
  }
  const item = {
    id: uid(),
    title: cleanTitle,
    url: String(url || "").trim(),
    notes: String(notes || "").trim(),
    date: todayKey(),
    read: false,
    addedAt: new Date().toISOString(),
  };
  store.readingQueue.unshift(item);
  saveStore(store);
  return item;
}

export async function summarizeReadingQueue(store) {
  const queue = Array.isArray(store.readingQueue) ? store.readingQueue : [];
  const items = queue.filter((item) => !item.read).slice(0, 20);
  if (!items.length) {
    return {
      count: 0,
      items: [],
      digest: "Your reading queue is empty. Add articles or notes to generate a Sunday Digest.",
      model: null,
    };
  }

  const listing = items
    .map((it, i) => `${i + 1}. ${it.title}${it.url ? ` (${it.url})` : ""}${it.notes ? ` — ${it.notes}` : ""}`)
    .join("\n");

  const prompt = [
    "Create a crisp Sunday Digest summarizing this reading queue.",
    "Group related themes, highlight the top 2-3 items to read first, and end with one quick takeaway.",
    "",
    redact(listing),
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return {
    count: items.length,
    items,
    digest: text.trim(),
    model,
  };
}

// ---------------------------------------------------------------------------
// 11. Morning Radio Script
// ---------------------------------------------------------------------------

export async function buildMorningRadioScript(store) {
  const userName = store?.settings?.userName || "Boss";
  const city = store?.settings?.city || "your city";
  const today = todayKey();
  const dateLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const reminders = (Array.isArray(store?.reminders) ? store.reminders : [])
    .filter((r) => !r.done)
    .slice(0, 5)
    .map((r) => `- ${r.text}${r.when ? ` (${r.when})` : ""}`);

  const habits = (Array.isArray(store?.habits) ? store.habits : [])
    .slice(0, 5)
    .map((h) => `- ${h.name} (streak: ${h.streak || 0})`);

  const dueCards = getDueSrsCards(store).length;
  const readingCount = (Array.isArray(store?.readingQueue) ? store.readingQueue : []).filter((x) => !x.read).length;

  const prompt = [
    "Write a fun, upbeat 60-second morning radio-host script (~130-160 words) for a personal assistant named GROOT.",
    `Listener: ${userName}`,
    `Date: ${dateLabel}`,
    `City (add a brief friendly weather-check cue, don't fabricate exact temperatures): ${city}`,
    reminders.length ? `Reminders:\n${reminders.join("\n")}` : "Reminders: None pending today.",
    habits.length ? `Goals / Habits:\n${habits.join("\n")}` : "Goals / Habits: Keep building momentum.",
    `Study queue: ${dueCards} flashcard(s) due, ${readingCount} unread reading item(s).`,
    "Include a punchy opening jingle line, brief rundown, and motivating sign-off.",
  ].join("\n");

  const { text, model } = await quickGenerate(redact(prompt), store);
  return {
    date: today,
    script: text.trim(),
    model,
  };
}

// ---------------------------------------------------------------------------
// 12. Prompt-to-App HTML Canvas Generator
// ---------------------------------------------------------------------------

function sanitizeGeneratedHtml(rawHtml) {
  let html = String(rawHtml || "").trim();
  const fenced = html.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) html = fenced[1].trim();

  let removedExternalScripts = 0;

  // Strip external <script src="..."> tags (http, https, protocol-relative)
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:|\/\/)[^"'>\s]*["']?[^>]*>[\s\S]*?<\/script>/gi, () => {
    removedExternalScripts += 1;
    return "<!-- external script removed -->";
  });

  // Strip self-closing external script tags if any
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:|\/\/)[^"'>\s]*["']?[^>]*\/?>/gi, () => {
    removedExternalScripts += 1;
    return "<!-- external script removed -->";
  });

  // Strip javascript: URLs in href/src/action attributes
  html = html.replace(/\b(href|src|action)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, '$1=$2#$2');

  // Strip external stylesheet links and @import rules
  html = html.replace(/<link\b[^>]*\bhref\s*=\s*["']?(?:https?:|\/\/)[^"'>\s]*["']?[^>]*>/gi, "");
  html = html.replace(/@import\s+(?:url\()?["']?(?:https?:|\/\/)[^)"';]+["']?\)?\s*;?/gi, "");

  return { html, removedExternalScripts };
}

export async function generateMiniAppHtml(description, store) {
  const cleanDesc = redact(String(description || "").trim());
  if (!cleanDesc) {
    throw new Error("description is required.");
  }

  const prompt = [
    "Create a compact, clean, single-file HTML/CSS/JS mini-app for:",
    cleanDesc,
    "Rules:",
    "- Pure HTML5 + inline <style> + inline <script> only.",
    "- ZERO external scripts, CDNs, fonts, or network calls.",
    "- Keep it concise and self-contained.",
    "- Return ONLY the raw HTML starting with <!DOCTYPE html>.",
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  const { html, removedExternalScripts } = sanitizeGeneratedHtml(text);

  return {
    ok: true,
    description: cleanDesc,
    html,
    removedExternalScripts,
    model,
  };
}
