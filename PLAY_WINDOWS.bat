@echo off
title VALIDATOR LIFE - Local Launcher
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo ==========================================================
  echo   Node.js is not installed yet on this PC.
  echo   1. Download the free LTS installer from: https://nodejs.org
  echo   2. Install it, then double-click PLAY_WINDOWS.bat again!
  echo ==========================================================
  echo.
  pause
  exit /b 1
)

node scripts\play.mjs
if %errorlevel% neq 0 (
  echo.
  pause
)
