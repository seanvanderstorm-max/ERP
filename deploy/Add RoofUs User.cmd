@echo off
title Add a RoofUs user
cd /d "%~dp0"
echo Adds one more RoofUs login with full access, then redeploys.
echo When asked, type the new person's email, name and password in THIS window.
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy.ps1" -AddUser
echo.
pause
