@echo off
title RoofUs backup and restore drill
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "drill.ps1"
