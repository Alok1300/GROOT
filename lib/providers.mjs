// GROOT v2.0 Smart Multi-Provider Router (Gemini, Groq, OpenRouter, OpenAI)
// Auto-selects the fastest/strongest model based on prompt complexity!
import { redact } from "./safety.mjs";

const PROVIDER_BASES = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", keyEnv: "GROQ_API_KEY", defaultModel: "llama-3.3-70b-versatile" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", keyEnv: "OPENROUTER_API_KEY", defaultModel: "meta-llama/llama-3.3-70b-instruct:free" },
  openai: { url: "https://api.openai.com/v1/chat/completions", keyEnv: "OPENAI_API_KEY", defaultModel: "gpt-4o-mini" },
};

export function getConfiguredProviders() {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    groq: Boolean(process.env.GROQ_API_KEY),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
  };
}

// Smart Auto Model Router: picks the fastest capable Gemini model for the prompt
export function routeGeminiModel(userMessage, requestedModel) {
  if (requestedModel && requestedModel !== "auto") return requestedModel;
  const text = String(userMessage || "").trim();
  const lower = text.toLowerCase();

  // Heavy coding / architecture / deep reasoning -> Pro
  if (
    text.length > 350 ||
    /\b(architect|debug|refactor|algorithm|sql|regex|write a (full|complete)|compare|analyze deeply|step[- ]by[- ]step plan)\b/i.test(lower)
  ) {
    return "gemini-pro-latest";
  }

  // Short casual chat / translation / greetings -> ultra-fast flash-lite (<800ms!)
  if (
    text.length < 70 &&
    !/\b(search|weather|news|remind|timer|open|close|lock|battery|file|doc|expense|habit|routine|brightness|volume|clipboard|process|startup|pilot|url|http)\b/i.test(lower)
  ) {
    return "gemini-3.5-flash-lite";
  }

  // General + tool calling -> balanced fast & smart
  return "gemini-flash-latest";
}

// OpenAI-compatible streaming helper for Groq / OpenRouter / OpenAI
export async function chatWithOpenAICompat(provider, userMessage, store, systemPrompt, onChunk) {
  const spec = PROVIDER_BASES[provider];
  if (!spec) throw new Error(`Unknown provider: ${provider}`);
  const apiKey = process.env[spec.keyEnv];
  if (!apiKey) throw new Error(`${spec.keyEnv} is not set. Add it in Settings / Setup Wizard.`);

  const model = store.settings?.[`${provider}Model`] || spec.defaultModel;
  const messages = [{ role: "system", content: systemPrompt }];
  for (const m of store.history.slice(-12)) {
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: redact(m.text) });
  }
  messages.push({ role: "user", content: redact(userMessage) });

  const res = await fetch(spec.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.6 }),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`${provider} HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "", fullText = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const raw = line.slice(6).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        const delta = JSON.parse(raw).choices?.[0]?.delta?.content || "";
        if (delta) {
          fullText += delta;
          if (onChunk) onChunk(delta);
        }
      } catch {}
    }
  }
  return { text: fullText.trim() || "Done.", model: `${provider}/${model}`, toolsUsed: [] };
}
