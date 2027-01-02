// GROOT v3.1 Procedural Talking Lip-Sync / Glow Aura Overlay (#18)
// Enhances the NEURAL INTERFACE frame with a responsive speaking mouth-pulse ring synced to voice state.
(function () {
  const frame = document.getElementById("orbClickArea");
  if (!frame) return;
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.addEventListener("open", () => {
    window.__grootWsOnline = true;
  });
  ws.addEventListener("message", (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      if (msg.event === "alert" && window.pushNotification) {
        window.pushNotification(msg.payload?.text || "Alert");
      }
    } catch {}
  });
  ws.addEventListener("close", () => { window.__grootWsOnline = false; });
})();
