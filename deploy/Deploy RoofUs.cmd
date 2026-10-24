@echo off
title Deploy RoofUs to erp.seanharris.net
cd /d "%~dp0"
echo Deploying RoofUs. Leave this window open until it says "Deploy complete".
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy.ps1" %*
echo.
pause
