// Google Gemini REST client: function calling, streaming, multimodal vision, TTS, drafting, brain dump, memory consolidation
import { redact } from "./safety.mjs";
import { TOOL_DECLARATIONS, runTool } from "./tools.mjs";
import { routeGeminiModel } from "./providers.mjs";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const PERSONA_PROMPTS = {
  groot:
    "You are loyal, intelligent, warm, and crisp. Rarely slip in a playful 'I am Groot' when greeting or celebrating, never blocking clarity.",
  focus:
    "You are ultra-concise, direct, and zero-filler. Use short sentences or tight bullets.",
  coder:
    "You are a pragmatic senior software engineer. Prefer exact commands, clean code blocks, and direct technical explanations.",
  jarvis:
    "You have a calm, polite, dry-witted British sensibility — understated humor, loyal, sharp, never flustered.",
};

const LANGUAGE_PROMPTS = {
  "en-IN": "Reply in clear English.",
  "en-US": "Reply in clear English.",
  "hi-IN": "Reply in Hindi (Devanagari script unless the user writes English).",
  hinglish: "Reply in natural Hinglish (Hindi written in English/Latin letters mixed naturally with English).",
  "es-ES": "Reply in Spanish.",
  "fr-FR": "Reply in French.",
  "pt-BR": "Reply in Brazilian Portuguese.",
};

export function getApiKey() {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
}

export function getSystemPrompt(store) {
  const userName = store.settings?.userName || "Boss";
  const city = store.settings?.city || "Delhi";
  const persona = PERSONA_PROMPTS[store.settings?.persona] || PERSONA_PROMPTS.groot;
  const lang = LANGUAGE_PROMPTS[store.settings?.language] || LANGUAGE_PROMPTS["en-IN"];
  const memoryLines = store.memories.slice(0, 18).map((m) => `- [${m.category || "General"}] ${m.text}`).join("\n");
  const reminderLines = store.reminders
    .filter((r) => !r.done)
    .slice(0, 10)
    .map((r) => `- ${r.text} (${r.when})`)
    .join("\n");
  const habitLines = store.habits.slice(0, 8).map((h) => `- ${h.name} (streak: ${h.streak})`).join("\n");

  return [
    `You are GROOT — ${userName}'s personal AI assistant running locally on their device (reconstructed from OpenUltron).`,
    persona,
    lang,
    `User's default city for weather: ${city}.`,
    `Use tools for live facts (weather, news, time, web search, URL summarization, local docs RAG, system status, files, battery, startup apps, processes), PC actions (open/close app, volume, lock, screenshot, temp cleanup, YouTube search), timers, reminders, routines, habits, expenses, notes, math calculations, clipboard, and memory.`,
    `Safety rule: close_app, power_action, clean_temp_files, and unknown open_website automatically require user confirmation before running. Never ask for or store passwords, API keys, OTPs, or card numbers.`,
    memoryLines ? `\nSaved memories about ${userName}:\n${memoryLines}` : "",
    reminderLines ? `\nActive reminders:\n${reminderLines}` : "",
    habitLines ? `\nTracked habits:\n${habitLines}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function callGemini(model, payload, apiKey) {
  const url = `${BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function callWithFallback(payload, store) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured. Open Settings / Setup Wizard to add your own key.");
  }
  const primaryModel = store.settings?.model || process.env.GROOT_MODEL || "gemini-flash-latest";
  const spareModel = process.env.GROOT_SPARE_MODEL || "gemini-3.5-flash-lite";
  try {
    const data = await callGemini(primaryModel, payload, apiKey);
    return { data, model: primaryModel };
  } catch (err) {
    const busy = [404, 429, 500, 502, 503, 504].includes(err.status);
    if (busy && primaryModel !== spareModel) {
      const data = await callGemini(spareModel, payload, apiKey);
      return { data, model: spareModel };
    }
    throw err;
  }
}

async function streamGeminiText(model, payload, apiKey, onChunk) {
  const url = `${BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let fullText = "";
  const fnCalls = [];
  const allParts = [];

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
        const chunk = JSON.parse(raw);
        const parts = chunk.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          allParts.push(p);
          if (p.functionCall) {
            fnCalls.push(p);
          } else if (p.text) {
            fullText += p.text;
            if (onChunk) onChunk(p.text);
          }
        }
      } catch {}
    }
  }
  return { fullText: fullText.trim(), fnCalls, allParts };
}

export async function chatWithGroot(userMessage, store, options = {}) {
  const { imageBase64, imageMime, onChunk } = options;
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing. Open the Setup Wizard or Settings to add your own Google AI key.");
  }

  const recent = store.history.slice(-14).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: redact(m.text) }],
  }));

  const userParts = [{ text: redact(userMessage) }];
  if (imageBase64) {
    userParts.push({
      inlineData: {
        mimeType: imageMime || "image/jpeg",
        data: imageBase64.replace(/^data:[^;]+;base64,/, ""),
      },
    });
  }
  recent.push({ role: "user", parts: userParts });

  const contents = [...recent];
  const systemInstruction = { parts: [{ text: getSystemPrompt(store) }] };
  const tools = [{ functionDeclarations: TOOL_DECLARATIONS }];
  const toolsUsed = [];
  let activeModel = routeGeminiModel(userMessage, store.settings?.model || process.env.GROOT_MODEL || "auto");
  const spareModel = process.env.GROOT_SPARE_MODEL || "gemini-3.5-flash-lite";
  let finalText = "";

  for (let turn = 0; turn < 6; turn++) {
    const payload = {
      systemInstruction,
      contents,
      tools,
      generationConfig: {
        temperature: 0.55,
        maxOutputTokens: 2048,
      },
    };

    // Use TRUE token-by-token SSE streaming!
    let result;
    try {
      result = await streamGeminiText(activeModel, payload, apiKey, onChunk);
    } catch (err) {
      const busy = [404, 429, 500, 502, 503, 504].includes(err.status);
      if (busy && activeModel !== spareModel) {
        activeModel = spareModel;
        result = await streamGeminiText(activeModel, payload, apiKey, onChunk);
      } else {
        throw err;
      }
    }

    if (result.fnCalls.length === 0) {
      finalText = result.fullText;
      break;
    }

    contents.push({ role: "model", parts: result.fnCalls });
    const responseParts = [];
    for (const p of result.fnCalls) {
      const { name, args } = p.functionCall;
      const toolRes = await runTool(name, args || {}, store);
      toolsUsed.push({
        name,
        args: args || {},
        ok: toolRes.ok,
        confirmRequired: Boolean(toolRes.confirmRequired),
      });
      responseParts.push({
        functionResponse: {
          name,
          response: { result: redact(toolRes.message) },
        },
      });
    }
    contents.push({ role: "user", parts: responseParts });
  }

  if (!finalText) {
    finalText = "I am Groot! Done.";
    if (onChunk) onChunk(finalText);
  }

  return { text: finalText, model: activeModel, toolsUsed };
}

export async function analyzeImageWithGemini(base64Data, mimeType, question, store) {
  const clean = String(base64Data || "").replace(/^data:[^;]+;base64,/, "");
  if (!clean) throw new Error("No image data provided.");
  const payload = {
    systemInstruction: { parts: [{ text: getSystemPrompt(store) }] },
    contents: [
      {
        role: "user",
        parts: [
          { text: redact(question || "Describe clearly what you see in this image and answer any visible questions.") },
          { inlineData: { mimeType: mimeType || "image/jpeg", data: clean } },
        ],
      },
    ],
    generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
  };
  const { data, model } = await callWithFallback(payload, store);
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  return { text: text || "I couldn't read anything clearly from that image.", model };
}

// Natural voice synthesis via Gemini TTS (gemini-2.5-flash-preview-tts)
export async function synthesizeSpeechWithGemini(text, voiceName = "Kore") {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY required for Gemini TTS.");
  const ttsModel = process.env.GROOT_TTS_MODEL || "gemini-2.5-flash-preview-tts";
  const url = `${BASE}/${encodeURIComponent(ttsModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const payload = {
    contents: [{ parts: [{ text: String(text || "").slice(0, 600) }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini TTS HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!inline?.data) throw new Error("No audio returned by Gemini TTS.");
  return { data: inline.data, mimeType: inline.mimeType || "audio/L16;rate=24000" };
}

// Utility LLM helper for Brain Dump, Email/Message Writer, URL Summary, Memory Consolidation
// Uses the fast lite model first so drafting & summaries respond in ~1s instead of stalling.
export async function quickGenerate(prompt, store) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing.");
  const payload = {
    contents: [{ role: "user", parts: [{ text: redact(prompt) }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 800 },
  };
  const fastModel = "gemini-3.5-flash-lite";
  const fallbackModel = store.settings?.model || process.env.GROOT_MODEL || "gemini-flash-latest";
  try {
    const data = await callGemini(fastModel, payload, apiKey);
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    return { text, model: fastModel };
  } catch (err) {
    const data = await callGemini(fallbackModel, payload, apiKey);
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    return { text, model: fallbackModel };
  }
}
