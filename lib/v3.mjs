// GROOT v3.0 Engine — Debate, Skill Generator, Encrypted Backup, Usage Tracker, Flashcards, Trip Planner, RSS, GitHub, Auto-Update, Diagrams, Zero-Trust Preview
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { redact } from "./safety.mjs";
import { quickGenerate } from "./gemini.mjs";
import { saveStore, todayKey, uid } from "./storage.mjs";

const execFileAsync = promisify(execFile);
const SKILLS_DIR = path.resolve(process.cwd(), "skills");

// --- #7 Token / Usage Tracker ---
export function trackUsage(store, model, inputChars, outputChars) {
  const day = todayKey();
  store.usage = store.usage || {};
  store.usage[day] = store.usage[day] || { requests: 0, estInputTokens: 0, estOutputTokens: 0, models: {} };
  const u = store.usage[day];
  const inTok = Math.max(1, Math.round(Number(inputChars || 0) / 4));
  const outTok = Math.max(1, Math.round(Number(outputChars || 0) / 4));
  u.requests += 1;
  u.estInputTokens += inTok;
  u.estOutputTokens += outTok;
  const m = String(model || "unknown");
  u.models[m] = (u.models[m] || 0) + 1;
  saveStore(store);
}

export function getUsageSummary(store) {
  const day = todayKey();
  const today = store.usage?.[day] || { requests: 0, estInputTokens: 0, estOutputTokens: 0, models: {} };
  const totalRequests = Object.values(store.usage || {}).reduce((s, d) => s + (d.requests || 0), 0);
  const totalTokens = today.estInputTokens + today.estOutputTokens;
  return {
    day,
    requestsToday: today.requests,
    estTokensToday: totalTokens,
    totalRequests,
    models: today.models,
    estCostNote: "Free tier / BYOK — check provider dashboard for exact billing.",
  };
}

// --- #37 Twin Persona Mode (Dual AI Debate: Architect vs Critic -> Verdict) ---
export async function runDualDebate(topic, store) {
  const q = String(topic || "").trim();
  if (!q) throw new Error("Topic is required for debate.");
  const [pro, con] = await Promise.all([
    quickGenerate(`You are AGENT A (The Architect / Optimist). Give a sharp 3-bullet argument IN FAVOR of:\n"${q}"`, store),
    quickGenerate(`You are AGENT B (The Critic / Skeptic). Give a sharp 3-bullet critique or risk analysis AGAINST:\n"${q}"`, store),
  ]);
  const verdict = await quickGenerate(
    `You are the JUDGE. Summarize the best balanced final recommendation in 3 short sentences.\nTopic: ${q}\nAgent A:\n${pro.text}\nAgent B:\n${con.text}`,
    store
  );
  trackUsage(store, "debate-3x", q.length * 3, pro.text.length + con.text.length + verdict.text.length);
  return { topic: q, architect: pro.text, critic: con.text, verdict: verdict.text };
}

// --- #38 Self-Improving Skill Generator (syntax-checked with node --check!) ---
export async function generateSkillFile(description, store) {
  const desc = String(description || "").trim();
  if (!desc) throw new Error("Describe what the skill should do.");
  const slug = desc.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28) || `skill-${uid()}`;
  const prompt = [
    "Write a single tiny, safe zero-dependency ES module (.mjs) plugin for GROOT.",
    "STRICT RULES: No child_process, no fs write/delete, no eval, no secrets.",
    "Export EXACTLY: export const name = '...'; export const description = '...'; export const trigger = /regex/i; export async function run(input) { return 'string'; }",
    `Skill goal: ${desc}`,
    "Return ONLY raw JavaScript code with NO markdown fences.",
  ].join("\n");
  const out = await quickGenerate(prompt, store);
  const code = out.text.replace(/^```[\w]*\n?/gm, "").replace(/```$/gm, "").trim();

  // Safety guard: reject dangerous imports
  if (/\b(child_process|unlinkSync|rmSync|writeFileSync|process\.exit|eval\(|new Function)\b/.test(code)) {
    throw new Error("Generated skill blocked by safety firewall (unsafe API detected).");
  }

  if (!fs.existsSync(SKILLS_DIR)) fs.mkdirSync(SKILLS_DIR, { recursive: true });
  const fileName = `${slug}.mjs`;
  const fullPath = path.join(SKILLS_DIR, fileName);
  fs.writeFileSync(fullPath, code + "\n", "utf8");

  // Verify syntax with node --check
  try {
    await execFileAsync(process.execPath, ["--check", fullPath], { windowsHide: true });
  } catch (err) {
    fs.unlinkSync(fullPath);
    throw new Error(`Generated skill had a syntax error and was removed: ${err.message}`);
  }
  return { fileName, path: fullPath, code };
}

// --- #29 AES-256-GCM Encrypted Backup & Restore ---
export function encryptBackup(dataObj, password) {
  const pw = String(password || "");
  if (pw.length < 4) throw new Error("Password must be at least 4 characters.");
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pw, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plain = JSON.stringify(dataObj);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    grootEncryptedBackup: true,
    version: "3.0.0",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: enc.toString("base64"),
  };
}

export function decryptBackup(bundle, password) {
  if (!bundle?.grootEncryptedBackup) throw new Error("Not a valid encrypted GROOT backup file.");
  const salt = Buffer.from(bundle.salt, "base64");
  const iv = Buffer.from(bundle.iv, "base64");
  const tag = Buffer.from(bundle.tag, "base64");
  const enc = Buffer.from(bundle.data, "base64");
  const key = crypto.scryptSync(String(password || ""), salt, 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  return JSON.parse(plain);
}

// --- #30 Auto-Updater Check (GitHub API) ---
export async function checkForUpdates(repo = "Alok1300/GROOT") {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/commits/main`, {
      headers: { "User-Agent": "GROOT-Updater/3.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { ok: false, message: `GitHub returned HTTP ${res.status}` };
    const data = await res.json();
    return {
      ok: true,
      repo,
      latestSha: (data.sha || "").slice(0, 7),
      latestMessage: data.commit?.message || "",
      date: data.commit?.author?.date || "",
      url: data.html_url || `https://github.com/${repo}`,
    };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// --- #26 GitHub Repo Stats ---
export async function getGithubRepoInfo(repo = "Alok1300/GROOT") {
  try {
    const [repoRes, prRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}`, { headers: { "User-Agent": "GROOT/3.0" }, signal: AbortSignal.timeout(6000) }),
      fetch(`https://api.github.com/repos/${repo}/pulls?state=open`, { headers: { "User-Agent": "GROOT/3.0" }, signal: AbortSignal.timeout(6000) }),
    ]);
    if (!repoRes.ok) return { ok: false, message: `GitHub HTTP ${repoRes.status}` };
    const info = await repoRes.json();
    const prs = prRes.ok ? await prRes.json() : [];
    return {
      ok: true,
      name: info.full_name,
      stars: info.stargazers_count,
      forks: info.forks_count,
      openIssues: info.open_issues_count,
      openPRs: Array.isArray(prs) ? prs.length : 0,
      updatedAt: info.updated_at,
      url: info.html_url,
    };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// --- #27 Live RSS / Tech Feed Reader ---
export async function fetchTechFeeds(topic = "artificial intelligence") {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
  const xml = await res.text();
  const items = [];
  for (const m of [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/gi)].slice(0, 8)) {
    items.push({
      title: m[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim(),
      link: m[2].trim(),
    });
  }
  return items;
}

// --- #33 Study Flashcards Generator ---
export async function generateFlashcards(topic, store) {
  const prompt = `Create 5 crisp study flashcards for the topic: "${topic}".
Return strictly valid JSON array: [{"q":"Question","a":"Concise Answer"}] with NO markdown fences.`;
  const out = await quickGenerate(prompt, store);
  const cleaned = out.text.replace(/^```[\w]*\n?/gm, "").replace(/```$/gm, "").trim();
  try {
    const cards = JSON.parse(cleaned);
    return Array.isArray(cards) ? cards.slice(0, 8) : [];
  } catch {
    return [{ q: `Key idea of ${topic}?`, a: out.text.slice(0, 300) }];
  }
}

// --- #35 Travel & Trip Planner ---
export async function generateTripPlan(destination, days, budget, store) {
  const prompt = `Create a practical ${days || 3}-day travel itinerary for "${destination}" with a budget of "${budget || "moderate"}". Include Day-by-day highlights, food picks, and a 5-item packing checklist. Keep it concise.`;
  const out = await quickGenerate(prompt, store);
  store.notes.unshift({
    id: uid(),
    title: `Trip: ${destination} (${days || 3}d)`,
    text: out.text,
    tags: ["travel"],
    createdAt: new Date().toISOString(),
  });
  saveStore(store);
  return { plan: out.text, savedToNotes: true };
}

// --- #44 Live Visual Flowchart / Diagram (safe SVG) ---
export async function generateSvgDiagram(topic, store) {
  const prompt = `Create a clean, compact, dark-mode SVG flowchart diagram explaining: "${topic}".
Use viewBox="0 0 600 260", dark background #081224, cyan borders #38bdf8, white text #eaf4ff, rounded boxes and arrows.
Return ONLY raw <svg>...</svg> markup with NO markdown fences and NO <script> tags.`;
  const out = await quickGenerate(prompt, store);
  const svg = out.text.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/on\w+="[^"]*"/gi, "");
  const match = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) throw new Error("Could not generate diagram SVG.");
  return match[0];
}

// --- #45 Zero-Trust Action Simulation / Diff Preview ---
export function simulateActionPreview(pending) {
  if (!pending) return null;
  const risk = pending.action === "power_action" ? "HIGH" : pending.action === "clean_temp_files" ? "MEDIUM" : "LOW";
  const impacts = {
    open_website: `Will open external browser URL: ${pending.args?.url}`,
    close_app: `Will force-terminate process: ${pending.args?.exe} (unsaved work may be lost)`,
    clean_temp_files: "Will delete unused temporary files inside OS temp folder",
    power_action: `Will execute system power transition: ${String(pending.args?.action || "").toUpperCase()}`,
  };
  return {
    id: pending.id,
    action: pending.action,
    risk,
    impact: impacts[pending.action] || pending.summary,
    reversible: pending.action === "open_website",
    summary: pending.summary,
  };
}

// --- #12 Safe Allowlisted Read-Only Shell Helper ---
export async function runSafeShellPreview(cmdText) {
  const raw = String(cmdText || "").trim();
  const safeAllow = /^(dir|ls|whoami|hostname|date|ver|node -v|git status|git log -n 5|ipconfig)$/i;
  if (!safeAllow.test(raw)) {
    return { allowed: false, message: `Blocked by Zero-Trust Shell Firewall. Read-only allowed: dir, whoami, hostname, date, ver, node -v, git status, git log -n 5, ipconfig.` };
  }
  const { stdout, stderr } = await execFileAsync("cmd.exe", ["/c", raw], { windowsHide: true, timeout: 6000 });
  return { allowed: true, output: redact((stdout || stderr || "").trim().slice(0, 2000)) };
}
