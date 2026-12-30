// GROOT v2.0 Code Sandbox & Live Extras (Safe JS runner, Network ping, Market ticker, End-of-Day Wrap-Up)
import vm from "node:vm";
import { todayKey } from "./storage.mjs";

// #5 Safe JS Code Runner (node:vm restricted — no require, fs, process, fetch!)
export function runSafeJs(code) {
  const src = String(code || "").trim();
  if (!src || src.length > 4000) throw new Error("Code must be between 1 and 4000 characters.");
  const logs = [];
  const sandbox = {
    console: {
      log: (...args) => logs.push(args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ")),
      error: (...args) => logs.push("[err] " + args.map(String).join(" ")),
    },
    Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, parseInt, parseFloat, isNaN,
  };
  vm.createContext(sandbox);
  const result = vm.runInContext(src, sandbox, { timeout: 600 });
  return {
    logs,
    result: result === undefined ? "" : typeof result === "object" ? JSON.stringify(result, null, 2) : String(result),
  };
}

// #9 Live Network Latency Check (cached 15s)
let cachedNet = { ms: 0, online: true, ts: 0 };
export async function getNetStatus() {
  if (Date.now() - cachedNet.ts < 15000) return cachedNet;
  const start = Date.now();
  try {
    await fetch("https://www.google.com/generate_204", { method: "HEAD", signal: AbortSignal.timeout(2500) });
    cachedNet = { ms: Date.now() - start, online: true, ts: Date.now() };
  } catch {
    cachedNet = { ms: -1, online: false, ts: Date.now() };
  }
  return cachedNet;
}

// #31 Live Market / FX Ticker (cached 5 min — zero API keys!)
let cachedTicker = { usdInr: null, btcUsd: null, ts: 0 };
export async function getMarketTicker() {
  if (Date.now() - cachedTicker.ts < 300000 && cachedTicker.usdInr) return cachedTicker;
  try {
    const [fxRes, btcRes] = await Promise.all([
      fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(4000) }),
      fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd", { signal: AbortSignal.timeout(4000) }),
    ]);
    const fx = fxRes.ok ? await fxRes.json() : null;
    const btc = btcRes.ok ? await btcRes.json() : null;
    cachedTicker = {
      usdInr: fx?.rates?.INR ? Number(fx.rates.INR).toFixed(2) : null,
      btcUsd: btc?.bitcoin?.usd ? Number(btc.bitcoin.usd).toLocaleString("en-US") : null,
      ts: Date.now(),
    };
  } catch {}
  return cachedTicker;
}

// #33 Daily End-of-Day Wrap-Up
export function buildDailyWrapUp(store) {
  const today = todayKey();
  const doneHabits = (store.habits || []).filter((h) => h.lastDoneDate === today);
  const totalHabits = (store.habits || []).length;
  const todayExp = (store.expenses || []).filter((e) => e.date === today);
  const spent = todayExp.reduce((s, e) => s + Number(e.amount || 0), 0);
  const focusMin = (store.pomodoroSessions || [])
    .filter((p) => (p.completedAt || "").startsWith(today))
    .reduce((s, p) => s + Number(p.minutes || 0), 0);
  const openRem = (store.reminders || []).filter((r) => !r.done);

  return [
    `🌙 Daily Wrap-Up (${today})`,
    `• Habits completed: ${doneHabits.length}/${totalHabits}${doneHabits.length ? " (" + doneHabits.map((h) => h.name).join(", ") + ")" : ""}`,
    `• Focus / Pomodoro time: ${focusMin} minute(s)`,
    `• Expenses logged today: ${spent.toFixed(0)} (${todayExp.length} item(s))`,
    `• Pending reminders for tomorrow: ${openRem.length}${openRem.length ? " — " + openRem.slice(0, 3).map((r) => r.text).join("; ") : ""}`,
  ].join("\n");
}
