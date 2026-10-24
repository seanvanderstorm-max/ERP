@echo off
title RoofUs - Server Logs
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "remote.ps1" -Action logs
echo.
pause
