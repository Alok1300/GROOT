// Reconstructed from OpenUltron's src/ultron/server/ultron_safety.py
// Redacts secrets (API keys, tokens, passwords, OTPs, credit card numbers)
// before data is sent to cloud models or written to the audit log.

const HIDDEN = "[hidden]";

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}/g,
  /\bnvapi-[A-Za-z0-9_-]{20,}/g,
  /\brm-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bAQ\.[A-Za-z0-9_-]{20,}/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/g,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

const LABELLED_SECRET =
  /\b(password|passcode|passwd|pwd|pin|cvv|cvc|secret|api[ _-]?key|access[ _-]?token|auth[ _-]?token)(\s*(?:is|:|=|-)\s*)([^\s&]+)/gi;

const OTP_PATTERN =
  /\b(otp|one[- ]time|verification|security|login|sign[- ]?in|auth\w*|confirmation)\b([^.\n\d]{0,40}?)\b(\d{4,8})\b/gi;

const CARD_PATTERN = /\b(?:\d[ -]?){12,18}\d\b/g;

function luhnCheck(digits) {
  let total = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    total += d;
    alt = !alt;
  }
  return total % 10 === 0;
}

export function redact(value) {
  if (value == null) return value;
  let text = typeof value === "string" ? value : JSON.stringify(value);

  // Hide configured secret env values directly
  for (const key of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) {
    const secret = process.env[key];
    if (secret && secret.length >= 8) {
      text = text.split(secret).join(HIDDEN);
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, HIDDEN);
  }
  text = text.replace(LABELLED_SECRET, `$1$2${HIDDEN}`);
  text = text.replace(OTP_PATTERN, `$1$2${HIDDEN}`);
  text = text.replace(CARD_PATTERN, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnCheck(digits)) {
      return HIDDEN;
    }
    return match;
  });

  return text;
}

export function looksSecretText(text) {
  if (!text) return false;
  const s = String(text);
  const labelled =
    /\b(password|passcode|passwd|pwd|pin|cvv|cvc|secret|api[ _-]?key|access[ _-]?token|auth[ _-]?token)(\s*(?:is|:|=|-)\s*)([^\s&]+)/i;
  return (
    labelled.test(s) ||
    /\b(password|passcode|api[ _-]?key|secret key|private key|credit card|cvv|otp)\b/i.test(s) ||
    redact(s) !== s
  );
}

export function isClearYes(text) {
  return /^\s*(yes|yep|yeah|yup|sure|ok|okay|do it|go ahead|confirm|send|haan|han|kar do|bhej do|approve)\b/i.test(
    String(text || "")
  );
}

export function isClearNo(text) {
  return /^\s*(no|nope|cancel|stop|abort|don't|dont|nahi|mat karo|discard)\b/i.test(
    String(text || "")
  );
}
