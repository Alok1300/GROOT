// Optional External Channels: #9 Gmail/Calendar config status & #10 Telegram Bot Remote Control
// Users plug in their OWN tokens in Settings or .env — zero hardcoded secrets!

export function getChannelsStatus() {
  return {
    telegram: {
      configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
      hasToken: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      hasChatId: Boolean(process.env.TELEGRAM_CHAT_ID),
      running: Boolean(telegramTimer),
    },
    gmail: {
      configured: Boolean(process.env.GMAIL_ADDRESS && process.env.GMAIL_APP_PASSWORD),
      address: process.env.GMAIL_ADDRESS ? `${process.env.GMAIL_ADDRESS.slice(0, 3)}***` : "",
    },
  };
}

let telegramTimer = null;
let lastUpdateId = 0;

export function startTelegramBridge(onMessage) {
  stopTelegramBridge();
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const allowedChat = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !allowedChat) return false;

  const poll = async () => {
    try {
      const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?offset=${lastUpdateId + 1}&timeout=1`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return;
      const data = await res.json();
      for (const upd of data.result || []) {
        lastUpdateId = Math.max(lastUpdateId, upd.update_id);
        const msg = upd.message;
        if (!msg?.text) continue;
        if (String(msg.chat?.id) !== allowedChat) continue; // Locked to owner's chat ID only!
        const reply = await onMessage(msg.text);
        await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: allowedChat, text: String(reply || "Done.").slice(0, 3800) }),
        });
      }
    } catch {}
  };

  telegramTimer = setInterval(poll, 4000);
  poll();
  return true;
}

export function stopTelegramBridge() {
  if (telegramTimer) {
    clearInterval(telegramTimer);
    telegramTimer = null;
  }
}
