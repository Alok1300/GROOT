# Bulletproof detached launcher for GROOT Command Center
$grootDir = $PSScriptRoot
$url = 'http://127.0.0.1:8765'

function Test-GrootUp {
  try {
    $r = Invoke-RestMethod "$url/api/health" -TimeoutSec 1 -ErrorAction Stop
    return [bool]$r.ok
  } catch { return $false }
}

if (-not (Test-GrootUp)) {
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { $node = "$env:ProgramFiles\nodejs\node.exe" }
  if (-not (Test-Path $node)) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show("Node.js was not found. Please install Node.js 20+ from https://nodejs.org", "GROOT Launcher")
    exit 1
  }
  # Truly detached via WMI so the server survives after this launcher exits!
  Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
    CommandLine = "`"$node`" `"$grootDir\server.mjs`""
    CurrentDirectory = $grootDir
  } | Out-Null

  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-GrootUp) { break }
  }
}

$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }
if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" }

if (Test-Path $edge) {
  Start-Process -FilePath $edge -ArgumentList "--app=$url", "--start-maximized"
} else {
  Start-Process $url
}
