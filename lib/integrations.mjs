// GROOT v3.1 Integrations: #24 Home Assistant Smart Home, #25 Zero-Dep WebSocket Sync & Supabase hook, #21 Gmail/Calendar OAuth status
import crypto from "node:crypto";

// --- #24 Home Assistant Smart Home REST Controller ---
export function getSmartHomeStatus() {
  return {
    configured: Boolean(process.env.HOME_ASSISTANT_URL && process.env.HOME_ASSISTANT_TOKEN),
    url: process.env.HOME_ASSISTANT_URL || "",
  };
}

export async function callHomeAssistant(domain, service, entityId, extraData = {}) {
  const base = (process.env.HOME_ASSISTANT_URL || "").replace(/\/$/, "");
  const token = process.env.HOME_ASSISTANT_TOKEN || "";
  if (!base || !token) {
    throw new Error("Home Assistant is not configured. Add HOME_ASSISTANT_URL and HOME_ASSISTANT_TOKEN to groot/.env.");
  }
  const url = `${base}/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ entity_id: entityId, ...extraData }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Home Assistant HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }
  return { ok: true, service: `${domain}.${service}`, entityId };
}

// --- #25 Zero-Dependency RFC6455 WebSocket Hub (PC <-> Phone real-time sync!) ---
const wsClients = new Set();

export function attachWebSocketServer(httpServer) {
  httpServer.on("upgrade", (req, socket) => {
    if (req.url !== "/ws") {
      socket.destroy();
      return;
    }
    const key = req.headers["sec-websocket-key"];
    if (!key) { socket.destroy(); return; }
    const accept = crypto
      .createHash("sha1")
      .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    wsClients.add(socket);
    socket.on("close", () => wsClients.delete(socket));
    socket.on("error", () => wsClients.delete(socket));
  });
}

export function broadcastWs(event, payload) {
  if (!wsClients.size) return;
  const text = Buffer.from(JSON.stringify({ event, payload, ts: Date.now() }), "utf8");
  let header;
  if (text.length < 126) {
    header = Buffer.from([0x81, text.length]);
  } else if (text.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(text.length, 2);
  } else {
    return;
  }
  const frame = Buffer.concat([header, text]);
  for (const sock of wsClients) {
    try { sock.write(frame); } catch { wsClients.delete(sock); }
  }
}

export function getWsClientCount() {
  return wsClients.size;
}

// --- #25 Optional Supabase Cloud Sync Status ---
export function getSupabaseStatus() {
  return {
    configured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
  };
}

// --- #21 OAuth2 Gmail / Calendar Status ---
export function getGoogleOAuthStatus() {
  return {
    configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    gmailAppPassword: Boolean(process.env.GMAIL_ADDRESS && process.env.GMAIL_APP_PASSWORD),
  };
}
