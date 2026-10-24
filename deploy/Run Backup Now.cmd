@echo off
title RoofUs - Run Backup Now
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "remote.ps1" -Action backup
echo.
pause
