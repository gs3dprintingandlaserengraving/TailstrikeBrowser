@echo off
title TailstrikeBrowser Builder
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0TailstrikeBrowser-Builder.ps1"
if errorlevel 1 (
  echo.
  echo TailstrikeBrowser Builder exited with an error. Check builder-error.log if present.
  pause
)
