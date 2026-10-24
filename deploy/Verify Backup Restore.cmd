@echo off
title RoofUs - Verify Backup Restore
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "remote.ps1" -Action restore-verify
echo.
pause
