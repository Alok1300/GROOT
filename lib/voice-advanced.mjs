// GROOT v3.1 Advanced Voice Diagnostics (#15 Live Duplex, #16 Offline Whisper STT, #17 Voice ID)
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function getAdvancedVoiceStatus() {
  let hasWhisperCli = false;
  try {
    await execFileAsync("where", ["whisper"], { windowsHide: true, timeout: 2500 });
    hasWhisperCli = true;
  } catch {}

  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  return {
    liveDuplex: {
      ready: hasGeminiKey,
      protocol: "Gemini Live API (WebRTC / WebSocket)",
      note: hasGeminiKey ? "API key ready for live duplex voice." : "Add GEMINI_API_KEY first.",
    },
    offlineWhisper: {
      installed: hasWhisperCli,
      installHint: "Optional: pip install openai-whisper (or faster-whisper) for 100% offline STT.",
    },
    voiceId: {
      ready: false,
      note: "Optional speaker verification requires local Python voiceprint model (e.g., Resemblyzer / SpeechBrain).",
    },
  };
}
