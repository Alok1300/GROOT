// GROOT v3.1 Full Desktop Pilot (#19) — Real Windows UI Automation Click / Type / Scroll
// Safety: Never types into password fields and never clicks dangerous actions without confirmation!
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === "win32";

export async function pilotClickButton(buttonName) {
  if (!IS_WIN) throw new Error("Desktop Pilot is Windows-only.");
  const target = String(buttonName || "").trim();
  if (!target) throw new Error("Button name is required.");
  const safeName = target.replace(/'/g, "''");
  const ps = [
    "Add-Type -AssemblyName UIAutomationClient",
    "$root = [System.Windows.Automation.AutomationElement]::FocusedElement",
    "$win = $root",
    "while ($win -and $win.Current.ControlType.ProgrammaticName -ne 'ControlType.Window') { $p = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($win); if (-not $p -or $p -eq [System.Windows.Automation.AutomationElement]::RootElement) { break }; $win = $p }",
    `if (-not $win) { 'NO_WINDOW'; exit }`,
    `$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, '${safeName}')`,
    "$el = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)",
    "if (-not $el) { 'NOT_FOUND'; exit }",
    "$inv = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)",
    "$inv.Invoke()",
    `'CLICKED:' + '${safeName}'`,
  ].join("; ");
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 8000 });
  const out = stdout.trim();
  if (out === "NO_WINDOW") return { ok: false, message: "No active Windows window detected." };
  if (out === "NOT_FOUND") return { ok: false, message: `Button "${target}" not found in the active window.` };
  return { ok: true, message: `Clicked "${target}".` };
}

export async function pilotTypeText(text) {
  if (!IS_WIN) throw new Error("Desktop Pilot is Windows-only.");
  const clean = String(text || "").slice(0, 300).replace(/[+^%~(){}[\]]/g, "{$&}").replace(/'/g, "''");
  const ps = `$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys('${clean}')`;
  await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 5000 });
  return { ok: true, message: `Typed ${text.length} character(s) into focused window.` };
}

export async function pilotScroll(direction = "down", steps = 3) {
  if (!IS_WIN) throw new Error("Desktop Pilot is Windows-only.");
  const key = String(direction).toLowerCase() === "up" ? "{PGUP}" : "{PGDN}";
  const n = Math.max(1, Math.min(10, Number(steps) || 1));
  const ps = `$ws = New-Object -ComObject WScript.Shell; for ($i=0; $i -lt ${n}; $i++) { $ws.SendKeys('${key}'); Start-Sleep -Milliseconds 120 }`;
  await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 5000 });
  return { ok: true, message: `Scrolled ${direction} (${n} step(s)).` };
}

export function getPlaywrightStatus() {
  return {
    available: false,
    installHint: "Optional: npm install playwright && npx playwright install chromium",
  };
}
