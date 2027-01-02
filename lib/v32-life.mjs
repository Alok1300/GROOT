// Zero-dependency v32 life, knowledge, finance, study, speaking, travel, wellbeing & LAN helpers for GROOT
import os from "node:os";
import { saveStore, uid, todayKey } from "./storage.mjs";
import { redact } from "./safety.mjs";
import { quickGenerate } from "./gemini.mjs";

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "have", "will", "your",
  "about", "into", "more", "some", "them", "then", "than", "when", "what", "were",
  "been", "also", "just", "like", "very", "here", "there", "they", "their", "would",
  "could", "should", "which", "while", "where", "after", "before", "because", "other",
  "make", "made", "need", "want", "know", "time", "good", "notes", "note", "memory",
]);

function extractTerms(text, extras = []) {
  const counts = new Map();
  const add = (term) => {
    const clean = String(term || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (clean.length < 4 || STOP_WORDS.has(clean)) return;
    counts.set(clean, (counts.get(clean) || 0) + 1);
  };
  for (const extra of extras) add(extra);
  for (const word of String(text || "").split(/\s+/)) add(word);
  return new Set(counts.keys());
}

// 1. Auto-link notes and memories into a shared-topic wiki graph
export function autoLinkWiki(store) {
  const notes = Array.isArray(store?.notes) ? store.notes : [];
  const memories = Array.isArray(store?.memories) ? store.memories : [];

  const nodes = [];
  const termSets = [];

  for (const n of notes) {
    const id = n.id || uid();
    const label = String(n.title || n.text || "Untitled note").trim().slice(0, 60);
    const extras = Array.isArray(n.tags) ? n.tags : [];
    nodes.push({ id: `note:${id}`, rawId: id, type: "note", label });
    termSets.push(extractTerms(`${n.title || ""} ${n.text || ""}`, extras));
  }

  for (const m of memories) {
    const id = m.id || uid();
    const label = String(m.text || "Memory").trim().slice(0, 60);
    const extras = m.category ? [m.category] : [];
    nodes.push({ id: `memory:${id}`, rawId: id, type: "memory", label, category: m.category || "General" });
    termSets.push(extractTerms(m.text || "", extras));
  }

  const links = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const shared = [];
      for (const term of termSets[i]) {
        if (termSets[j].has(term)) shared.push(term);
      }
      if (shared.length > 0) {
        links.push({
          source: nodes[i].id,
          target: nodes[j].id,
          sharedTerms: shared.slice(0, 6),
          weight: shared.length,
        });
      }
    }
  }

  links.sort((a, b) => b.weight - a.weight);
  return { nodes, links };
}

// 2. Archive completed reminders older than daysOld
export function archiveStaleItems(store, daysOld = 30) {
  const days = Math.max(0, Number(daysOld) || 30);
  const cutoffMs = Date.now() - days * 86400000;
  const cutoffDate = new Date(cutoffMs).toISOString();

  if (!Array.isArray(store.reminders)) store.reminders = [];
  if (!Array.isArray(store.archivedReminders)) store.archivedReminders = [];

  const keep = [];
  let archivedCount = 0;

  for (const item of store.reminders) {
    const refTime = Date.parse(item.dueAt || item.createdAt || "");
    const isStaleDone = Boolean(item.done) && Number.isFinite(refTime) && refTime < cutoffMs;
    if (isStaleDone) {
      store.archivedReminders.push({
        ...item,
        archivedAt: new Date().toISOString(),
      });
      archivedCount++;
    } else {
      keep.push(item);
    }
  }

  store.reminders = keep;
  saveStore(store);

  return {
    archived: archivedCount,
    remaining: store.reminders.length,
    totalArchived: store.archivedReminders.length,
    daysOld: days,
    cutoffDate,
  };
}

// 3. Parse simple 2-column CSV into { labels, values }
function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCsvChartData(csvText) {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const labels = [];
  const values = [];

  for (let i = 0; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;
    const label = cols[0];
    const numStr = cols[1].replace(/[$,₹€£\s]/g, "");
    const value = Number(numStr);
    if (!Number.isFinite(value)) {
      if (i === 0) continue; // skip header row
      continue;
    }
    labels.push(label);
    values.push(value);
  }

  return { labels, values };
}

// 4. Personal finance dashboard from expenses + subscriptions
export function getFinanceDashboard(store, monthlyIncome = 50000) {
  const income = Math.max(0, Number(monthlyIncome) || 0);
  const expenses = Array.isArray(store?.expenses) ? store.expenses : [];
  const subscriptions = Array.isArray(store?.subscriptions) ? store.subscriptions : [];

  const categories = new Map();
  let expensesTotal = 0;
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    if (amt <= 0) continue;
    expensesTotal += amt;
    const cat = String(e.category || "General").trim() || "General";
    categories.set(cat, (categories.get(cat) || 0) + amt);
  }

  let subscriptionsMonthly = 0;
  for (const s of subscriptions) {
    if (s.active === false) continue;
    const rawAmt = Number(s.amount ?? s.price ?? s.cost) || 0;
    if (rawAmt <= 0) continue;
    const cycle = String(s.cycle || s.billingCycle || "monthly").toLowerCase();
    let monthly = rawAmt;
    if (cycle.includes("year") || cycle.includes("annual")) monthly = rawAmt / 12;
    else if (cycle.includes("week")) monthly = rawAmt * 4.33;
    else if (cycle.includes("quarter")) monthly = rawAmt / 3;
    subscriptionsMonthly += monthly;
    const cat = String(s.category || "Subscriptions").trim() || "Subscriptions";
    categories.set(cat, (categories.get(cat) || 0) + monthly);
  }

  const totalSpent = Number((expensesTotal + subscriptionsMonthly).toFixed(2));
  const remainingCashFlow = Number((income - totalSpent).toFixed(2));
  const savingsRate = income > 0 ? Number((((income - totalSpent) / income) * 100).toFixed(1)) : 0;

  const categoryBreakdown = Array.from(categories.entries())
    .map(([category, amount]) => ({
      category,
      amount: Number(amount.toFixed(2)),
      percent: totalSpent > 0 ? Number(((amount / totalSpent) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    monthlyIncome: income,
    expensesTotal: Number(expensesTotal.toFixed(2)),
    subscriptionsMonthly: Number(subscriptionsMonthly.toFixed(2)),
    totalSpent,
    remainingCashFlow,
    savingsRate,
    categoryBreakdown,
  };
}

// 5. Generate day-by-day countdown study timetable via Gemini
export async function buildExamTimetable(syllabusText, daysLeft, store) {
  const cleanSyllabus = redact(String(syllabusText || "").trim());
  if (!cleanSyllabus) throw new Error("Please provide syllabus text.");
  const days = Math.max(1, Math.min(180, Math.round(Number(daysLeft) || 7)));

  const prompt = [
    `Create a crisp day-by-day countdown study timetable for ${days} day(s) before an exam.`,
    `Include focused study blocks, spaced revision, and final mock/review days.`,
    `Format cleanly as Day 1 ... Day ${days} with short bullet points. No fluff.`,
    `\nSyllabus:\n${cleanSyllabus}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return { daysLeft: days, timetable: text, model };
}

// 6. Analyze speaking clarity and filler word density
const FILLER_PHRASES = ["you know", "basically", "actually", "like", "um", "uh"];

export function analyzeSpeakingClarity(transcript) {
  const text = String(transcript || "").trim();
  if (!text) {
    return {
      wordCount: 0,
      sentenceCount: 0,
      avgSentenceLength: 0,
      fillerCount: 0,
      fillerCounts: {},
      fillerRate: 0,
      clarityScore: 100,
    };
  }

  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const avgSentenceLength = Number((wordCount / sentenceCount).toFixed(1));

  const lower = text.toLowerCase();
  const fillerCounts = {};
  let fillerCount = 0;
  for (const filler of FILLER_PHRASES) {
    const escaped = filler.replace(/\s+/g, "\\s+");
    const re = new RegExp(`\\b${escaped}\\b`, "gi");
    const matches = lower.match(re);
    const count = matches ? matches.length : 0;
    fillerCounts[filler] = count;
    fillerCount += count;
  }

  const fillerRate = wordCount > 0 ? Number(((fillerCount / wordCount) * 100).toFixed(1)) : 0;
  const fillerPenalty = fillerRate * 4;
  const lengthPenalty = avgSentenceLength > 25 ? Math.min(20, (avgSentenceLength - 25) * 1.2) : 0;
  const clarityScore = Math.max(0, Math.min(100, Math.round(100 - fillerPenalty - lengthPenalty)));

  return {
    wordCount,
    sentenceCount,
    avgSentenceLength,
    fillerCount,
    fillerCounts,
    fillerRate,
    clarityScore,
  };
}

// 7. Turn a meal plan into a grouped, checkable grocery list via Gemini
export async function buildGroceryList(mealPlanText, store) {
  const cleanPlan = redact(String(mealPlanText || "").trim());
  if (!cleanPlan) throw new Error("Please provide a meal plan.");

  const prompt = [
    "Convert the following meal plan into a grouped, checkable grocery list.",
    "Group by aisle (Produce, Proteins, Dairy, Pantry/Dry Goods, Spices/Extras).",
    "Use markdown checkboxes (- [ ] item with estimated quantity). Keep it concise and practical.",
    `\nMeal Plan:\n${cleanPlan}`,
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return { groceryList: text, model };
}

// 8. Offline travel phrasebook & tips
const TRAVEL_GUIDE = [
  {
    match: ["japan", "tokyo", "kyoto", "osaka"],
    language: "Japanese",
    phrases: [
      { phrase: "Hello", local: "Konnichiwa (こんにちは)", pronunciation: "kohn-nee-chee-wah" },
      { phrase: "Thank you", local: "Arigatou gozaimasu", pronunciation: "ah-ree-gah-toh goh-zah-ee-mahs" },
      { phrase: "Excuse me / Sorry", local: "Sumimasen", pronunciation: "soo-mee-mah-sen" },
      { phrase: "Where is the station?", local: "Eki wa doko desu ka?", pronunciation: "eh-kee wah doh-koh des-kah" },
      { phrase: "How much is this?", local: "Ikura desu ka?", pronunciation: "ee-koo-rah des-kah" },
    ],
    tips: [
      "Carry some yen cash for smaller shops and shrines.",
      "Do not tip; great service is included.",
      "Keep quiet on trains and use IC cards (Suica/Pasmo) for transit.",
    ],
  },
  {
    match: ["france", "paris", "lyon", "nice"],
    language: "French",
    phrases: [
      { phrase: "Hello", local: "Bonjour", pronunciation: "bohn-zhoor" },
      { phrase: "Thank you", local: "Merci beaucoup", pronunciation: "mehr-see boh-koo" },
      { phrase: "Please", local: "S'il vous plaît", pronunciation: "seel voo pleh" },
      { phrase: "Excuse me", local: "Excusez-moi", pronunciation: "ex-koo-zay mwah" },
      { phrase: "The bill, please", local: "L'addition, s'il vous plaît", pronunciation: "lah-dee-syohn seel voo pleh" },
    ],
    tips: [
      "Always greet shopkeepers with 'Bonjour' before asking a question.",
      "Validate metro tickets and keep them until you exit.",
      "Service is included in restaurant bills; small rounding up is optional.",
    ],
  },
  {
    match: ["thailand", "bangkok", "phuket", "chiang mai"],
    language: "Thai",
    phrases: [
      { phrase: "Hello", local: "Sawasdee krab/kha", pronunciation: "sah-wah-dee krahb/kah" },
      { phrase: "Thank you", local: "Khob khun krab/kha", pronunciation: "kohb koon krahb/kah" },
      { phrase: "How much?", local: "Tao rai?", pronunciation: "tao-rai" },
      { phrase: "Not spicy", local: "Mai phet", pronunciation: "my pet" },
      { phrase: "Where is the bathroom?", local: "Hong nam yoo tee nai?", pronunciation: "hong nahm yoo tee nye" },
    ],
    tips: [
      "Use BTS Skytrain or MRT to beat Bangkok traffic.",
      "Dress modestly (covered shoulders/knees) when visiting temples.",
      "Carry small bills for street food and markets.",
    ],
  },
  {
    match: ["italy", "rome", "milan", "venice", "florence"],
    language: "Italian",
    phrases: [
      { phrase: "Hello", local: "Ciao / Buongiorno", pronunciation: "chow / bwon-jor-no" },
      { phrase: "Thank you", local: "Grazie", pronunciation: "grah-tsee-eh" },
      { phrase: "Please", local: "Per favore", pronunciation: "pair fah-voh-reh" },
      { phrase: "Excuse me", local: "Mi scusi", pronunciation: "mee skoo-zee" },
      { phrase: "The bill, please", local: "Il conto, per favore", pronunciation: "eel kohn-toh pair fah-voh-reh" },
    ],
    tips: [
      "Validate regional train tickets at the platform machine before boarding.",
      "Standing at the espresso bar is usually cheaper than table service.",
      "Keep an eye on belongings in crowded tourist areas.",
    ],
  },
  {
    match: ["spain", "madrid", "barcelona", "seville"],
    language: "Spanish",
    phrases: [
      { phrase: "Hello", local: "Hola", pronunciation: "oh-lah" },
      { phrase: "Thank you", local: "Muchas gracias", pronunciation: "moo-chahs grah-syahs" },
      { phrase: "Please", local: "Por favor", pronunciation: "por fah-vor" },
      { phrase: "Where is...?", local: "¿Dónde está...?", pronunciation: "dohn-deh ehs-tah" },
      { phrase: "The bill, please", local: "La cuenta, por favor", pronunciation: "lah kwen-tah por fah-vor" },
    ],
    tips: [
      "Dinner is typically later (8:30–10:30 PM).",
      "Keep bags zipped in busy metro lines and plazas.",
      "Book popular landmarks (like Sagrada Família) in advance.",
    ],
  },
  {
    match: ["germany", "berlin", "munich", "frankfurt"],
    language: "German",
    phrases: [
      { phrase: "Hello", local: "Hallo / Guten Tag", pronunciation: "hah-loh / goo-ten tahg" },
      { phrase: "Thank you", local: "Danke schön", pronunciation: "dahn-keh shurn" },
      { phrase: "Please", local: "Bitte", pronunciation: "bit-teh" },
      { phrase: "Excuse me", local: "Entschuldigung", pronunciation: "ent-shool-dee-goong" },
      { phrase: "Do you speak English?", local: "Sprechen Sie Englisch?", pronunciation: "shpreh-khen zee eng-lish" },
    ],
    tips: [
      "Most shops are closed on Sundays.",
      "Keep some cash on hand; smaller cafes may not take cards.",
      "Carry reusable bags for grocery shopping.",
    ],
  },
  {
    match: ["india", "delhi", "mumbai", "bangalore", "jaipur", "goa"],
    language: "Hindi",
    phrases: [
      { phrase: "Hello", local: "Namaste", pronunciation: "nah-mah-stay" },
      { phrase: "Thank you", local: "Dhanyavaad / Shukriya", pronunciation: "dhan-yah-vaad / shoo-kree-yah" },
      { phrase: "How much?", local: "Kitna hua?", pronunciation: "kit-nah hoo-ah" },
      { phrase: "Please", local: "Kripya", pronunciation: "krip-yah" },
      { phrase: "Help", local: "Madad kijiye", pronunciation: "mah-dad kee-jee-yay" },
    ],
    tips: [
      "Use UPI or small cash notes for autos and street vendors.",
      "Drink bottled or filtered water when traveling.",
      "Metro trains are the fastest way to avoid peak city traffic.",
    ],
  },
];

const GENERAL_TRAVEL_PHRASES = {
  language: "General English",
  phrases: [
    { phrase: "Hello / Excuse me", local: "Hello / Excuse me", pronunciation: "clear & polite greeting" },
    { phrase: "Where is the nearest station?", local: "Where is the nearest transit station?", pronunciation: "ask at info desk" },
    { phrase: "I need help", local: "Could you please help me?", pronunciation: "direct & polite" },
    { phrase: "How much does this cost?", local: "How much is this, please?", pronunciation: "confirm price before paying" },
    { phrase: "Emergency / Hospital", local: "Where is the nearest hospital or pharmacy?", pronunciation: "keep local emergency number saved" },
  ],
  tips: [
    "Download offline maps and save copies of ID/passport offline.",
    "Keep a small amount of local currency for transit and tips.",
    "Save your accommodation address in the local language.",
  ],
};

export function getTravelPhrases(destination) {
  const query = String(destination || "").trim().toLowerCase();
  const hit = query
    ? TRAVEL_GUIDE.find((g) => g.match.some((m) => query.includes(m) || m.includes(query)))
    : null;

  if (hit) {
    return {
      destination: destination || hit.match[0],
      language: hit.language,
      matched: true,
      phrases: hit.phrases,
      tips: hit.tips,
    };
  }

  return {
    destination: destination || "General",
    matched: false,
    ...GENERAL_TRAVEL_PHRASES,
  };
}

// 9. Generate a lively 2-voice (HOST A / HOST B) podcast briefing script
export async function generatePodcastScript(topic, store) {
  const cleanTopic = redact(String(topic || "").trim());
  if (!cleanTopic) throw new Error("Please provide a topic.");

  const prompt = [
    `Write a lively, crisp 2-voice audio briefing script about: "${cleanTopic}".`,
    "Use only 'HOST A:' and 'HOST B:' speaker labels.",
    "Keep it engaging, clear, informative, and around 12–16 short exchanges (about 2 minutes spoken).",
    "End with a quick actionable takeaway.",
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return { topic: cleanTopic, script: text, model };
}

// 10. Weekly wellbeing report from appUsage + pomodoroSessions + moods
export function getWellbeingReport(store) {
  const today = new Date(`${todayKey()}T00:00:00Z`);
  const validDays = new Set();
  for (let i = 0; i < 7; i++) {
    const d = new Date(today.getTime() - i * 86400000);
    validDays.add(d.toISOString().slice(0, 10));
  }

  const appUsage = store?.appUsage && typeof store.appUsage === "object" ? store.appUsage : {};
  const appTotals = new Map();
  let totalScreenSeconds = 0;
  for (const [day, apps] of Object.entries(appUsage)) {
    if (!validDays.has(day) || !apps || typeof apps !== "object") continue;
    for (const [app, secs] of Object.entries(apps)) {
      const s = Number(secs) || 0;
      if (s <= 0) continue;
      totalScreenSeconds += s;
      appTotals.set(app, (appTotals.get(app) || 0) + s);
    }
  }
  const screenMinutes = Math.round(totalScreenSeconds / 60);
  const topApps = Array.from(appTotals.entries())
    .map(([app, secs]) => ({ app, minutes: Math.round(secs / 60) }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5);

  const pomodoros = Array.isArray(store?.pomodoroSessions) ? store.pomodoroSessions : [];
  let focusSessions = 0;
  let focusMinutes = 0;
  for (const p of pomodoros) {
    const day = String(p.completedAt || p.date || "").slice(0, 10);
    if (!day || !validDays.has(day)) continue;
    focusSessions++;
    focusMinutes += Number(p.minutes) || 25;
  }

  const moods = Array.isArray(store?.moods) ? store.moods : [];
  const moodCounts = {};
  let moodEntries = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  for (const m of moods) {
    const day = String(m.createdAt || m.date || "").slice(0, 10);
    if (!day || !validDays.has(day)) continue;
    moodEntries++;
    const label = String(m.mood || m.label || "logged").toLowerCase();
    moodCounts[label] = (moodCounts[label] || 0) + 1;
    const score = Number(m.score ?? m.rating);
    if (Number.isFinite(score) && score > 0) {
      ratingSum += score;
      ratingCount++;
    }
  }
  const avgMoodRating = ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null;

  let wellbeingScore = 70;
  wellbeingScore += Math.min(20, focusSessions * 3);
  if (screenMinutes > 2100) wellbeingScore -= 15; // > 5h/day avg
  else if (screenMinutes > 1260) wellbeingScore -= 8; // > 3h/day avg
  if (moodEntries > 0) wellbeingScore += 5;
  wellbeingScore = Math.max(0, Math.min(100, Math.round(wellbeingScore)));

  const tips = [];
  if (focusSessions < 3) tips.push("Schedule 2–3 short Pomodoro blocks to build momentum.");
  if (screenMinutes > 1680) tips.push("Weekly screen time is high — try a 15-min offline break daily.");
  if (moodEntries === 0) tips.push("Log a quick daily mood check-in to spot energy patterns.");
  if (!tips.length) tips.push("Solid balance this week — keep protecting your focus blocks.");

  const summary = `Past 7 days: ${focusSessions} focus session(s) (${focusMinutes} min), ${screenMinutes} min tracked screen time, ${moodEntries} mood check-in(s). Wellbeing score: ${wellbeingScore}/100.`;

  return {
    periodDays: 7,
    screenMinutes,
    topApps,
    focusSessions,
    focusMinutes,
    moodEntries,
    moodCounts,
    avgMoodRating,
    wellbeingScore,
    summary,
    tips,
  };
}

// 11. Local LAN IPv4 addresses and share URL
export function getP2PLanInfo() {
  const port = 8765;
  const hostname = os.hostname();
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (info.family === "IPv4" && !info.internal) {
        addresses.push({ interface: name, address: info.address });
      }
    }
  }

  const primaryIp = addresses[0]?.address || "127.0.0.1";
  const shareUrl = `http://${primaryIp}:${port}/minimal`;
  const urls = addresses.map((a) => `http://${a.address}:${port}/minimal`);

  return {
    hostname,
    port,
    primaryIp,
    shareUrl,
    addresses,
    urls: urls.length ? urls : [shareUrl],
  };
}

// 12. Neutral fact-check & bias perspective via Gemini
export async function compareNewsFactCheck(headline, store) {
  const cleanHeadline = redact(String(headline || "").trim());
  if (!cleanHeadline) throw new Error("Please provide a headline or claim.");

  const prompt = [
    `Provide a balanced, neutral fact-check analysis of this headline/claim: "${cleanHeadline}".`,
    "Structure concisely with:",
    "1. Core Claim(s)",
    "2. Potential Framing or Bias Signals",
    "3. Counter-perspectives / Missing Context",
    "4. What to Verify (specific primary sources or data to check)",
    "Stay strictly objective and avoid asserting unverified live facts.",
  ].join("\n");

  const { text, model } = await quickGenerate(prompt, store);
  return { headline: cleanHeadline, analysis: text, model };
}
