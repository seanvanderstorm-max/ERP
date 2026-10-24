@echo off
title RoofUs - Server Status
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "remote.ps1" -Action status
echo.
pause
