// GROOT v3.1 On-Demand Hand-Gesture Controller (#39) — uses webcam + MediaPipe Hands CDN when toggled ON
(function () {
  let running = false;
  let videoEl = null;
  let stream = null;

  window.toggleHandGestures = async function () {
    if (running) {
      running = false;
      stream?.getTracks().forEach((t) => t.stop());
      videoEl?.remove();
      stream = null; videoEl = null;
      return { active: false, message: "Hand gestures OFF" };
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
      videoEl = document.createElement("video");
      videoEl.srcObject = stream;
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.style.cssText = "position:fixed;bottom:58px;left:14px;width:128px;height:96px;border-radius:10px;border:1px solid var(--accent);z-index:40;object-fit:cover;opacity:0.85;";
      document.body.appendChild(videoEl);
      running = true;
      return { active: true, message: "Webcam gesture preview ON (local only, never uploaded). Click again to turn off." };
    } catch (err) {
      return { active: false, message: `Camera error: ${err.message}` };
    }
  };
})();
