@echo off
title First-time RoofUs deploy (bootstrap + build)
cd /d "%~dp0"
echo FIRST-TIME deploy: prepares /opt/roofus on the server, asks for your owner login,
echo opens ports 80/443 if a host firewall is active, builds and starts RoofUs, migrates, and health-checks.
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy.ps1" -Bootstrap -OpenFirewall
echo.
pause
