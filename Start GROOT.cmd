@echo off
setlocal
title GROOT v1.0 - Personal AI Assistant
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js 20+ is required. Install from https://nodejs.org
  pause
  exit /b 1
)

echo Starting GROOT v1.0 at http://127.0.0.1:8765 ...
start "" /b cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8765"
node server.mjs
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
