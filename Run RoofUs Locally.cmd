@echo off
title RoofUs (local)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy\run-local.ps1"
echo.
pause
