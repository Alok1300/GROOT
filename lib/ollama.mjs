// Local Ollama client for 100% offline AI chat and automatic fallback
import { redact } from "./safety.mjs";

export function getOllamaHost() {
  return (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
}

export async function getOllamaStatus() {
  const host = getOllamaHost();
  try {
    const res = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return { running: false, host, models: [] };
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    return { running: true, host, models };
  } catch {
    return { running: false, host, models: [] };
  }
}

const PERSONA_MAP = {
  groot: "Warm, loyal, concise, sharp assistant. Occasionally say 'I am Groot' lightly.",
  focus: "Ultra-concise, zero filler, action-first replies.",
  coder: "Technical, precise software engineer style with clean code blocks.",
  jarvis: "Polite, dry-witted British butler sensibility, calm and understated.",
};

const LANG_MAP = {
  "en-IN": "English",
  "en-US": "English",
  "hi-IN": "Hindi (Devanagari script or easy Hinglish if user mixes)",
  hinglish: "Hinglish (casual mix of Hindi and English in Latin script)",
  "es-ES": "Spanish",
  "fr-FR": "French",
  "pt-BR": "Brazilian Portuguese",
};

function buildSystemPrompt(store) {
  const userName = store.settings?.userName || "Boss";
  const persona = PERSONA_MAP[store.settings?.persona] || PERSONA_MAP.groot;
  const lang = LANG_MAP[store.settings?.language] || "English";
  const memoryLines = store.memories.slice(0, 12).map((m) => `- ${m.text}`).join("\n");
  const reminderLines = store.reminders
    .filter((r) => !r.done)
    .slice(0, 8)
    .map((r) => `- ${r.text} (${r.when})`)
    .join("\n");

  return [
    `You are GROOT — ${userName}'s personal AI assistant running 100% OFFLINE via Ollama.`,
    `Style: ${persona}`,
    `Reply language: ${lang}.`,
    `Never invent live web facts (weather, live news, URLs) while offline.`,
    memoryLines ? `\nSaved memories:\n${memoryLines}` : "",
    reminderLines ? `\nActive reminders:\n${reminderLines}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function chatWithOllama(userMessage, store) {
  const host = getOllamaHost();
  const status = await getOllamaStatus();
  if (!status.running) {
    throw new Error("Ollama is not running on http://127.0.0.1:11434. Start Ollama to use offline AI.");
  }
  if (!status.models.length) {
    throw new Error("No Ollama models downloaded yet. Run: ollama pull llama3.2:3b");
  }

  const desired = store.settings?.ollamaModel || process.env.OLLAMA_MODEL || "llama3.2:3b";
  const model = status.models.includes(desired)
    ? desired
    : status.models.find((m) => m.startsWith(desired.split(":")[0])) || status.models[0];

  const messages = [{ role: "system", content: buildSystemPrompt(store) }];
  for (const m of store.history.slice(-10)) {
    messages.push({
      role: m.role === "assistant" ? "assistant" : "user",
      content: redact(m.text),
    });
  }
  messages.push({ role: "user", content: redact(userMessage) });

  const res = await fetch(`${host}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      keep_alive: "10m",
      options: { temperature: 0.6, num_predict: 384 },
    }),
    signal: AbortSignal.timeout(180000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = (data.message?.content || "").trim() || "I am Groot. (Offline model returned an empty reply.)";
  return {
    text,
    model: `ollama/${model}`,
    toolsUsed: [],
  };
}
