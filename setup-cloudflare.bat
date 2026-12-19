@echo off
title Flight Simulator
if not exist "%~dp0windows\cloudflare.ps1" (
  echo.
  echo  Please extract the whole ZIP file first, then run this file again.
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\cloudflare.ps1"
echo.
pause
