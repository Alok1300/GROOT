// GROOT v3.1 True Frameless Electron Desktop Wrapper
// Includes: Frameless window (no OS titlebar!), System Tray icon, Global Hotkey (Alt+G), Auto-starts server.mjs
const { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");

const GROOT_DIR = path.resolve(__dirname, "..");
const URL = "http://127.0.0.1:8765";
let win = null;
let tray = null;
let serverProc = null;

function checkServer() {
  return new Promise((resolve) => {
    const req = http.get(`${URL}/api/health`, { timeout: 1200 }, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => { req.destroy(); resolve(false); });
  });
}

async function ensureServer() {
  if (await checkServer()) return;
  serverProc = spawn("node", ["server.mjs"], { cwd: GROOT_DIR, windowsHide: true, stdio: "ignore" });
  for (let i = 0; i < 20; i++) {
    if (await checkServer()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 820,
    frame: false,          // TRUE frameless window — zero OS titlebar!
    backgroundColor: "#050a14",
    autoHideMenuBar: true,
    icon: path.join(GROOT_DIR, "public", "groot.ico"),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  win.loadURL(URL);
  win.on("closed", () => { win = null; });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(GROOT_DIR, "public", "groot.ico"));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip("GROOT Command Center (Alt+G)");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show / Hide GROOT (Alt+G)", click: () => toggleWindow() },
    { type: "separator" },
    { label: "Quit GROOT", click: () => app.quit() },
  ]));
  tray.on("click", () => toggleWindow());
}

function toggleWindow() {
  if (!win) { createWindow(); return; }
  if (win.isVisible()) win.hide();
  else { win.show(); win.focus(); }
}

app.whenReady().then(async () => {
  await ensureServer();
  createWindow();
  createTray();
  globalShortcut.register("Alt+G", toggleWindow);
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (serverProc && !serverProc.killed) serverProc.kill();
});

app.on("window-all-closed", (e) => {
  // Keep running in system tray on Windows!
  e.preventDefault();
});
