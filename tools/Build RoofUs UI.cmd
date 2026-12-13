@echo off
title RoofUs - build web UI
cd /d "%~dp0.."
echo Building the RoofUs web interface (vite build)...
call npm run build
if errorlevel 1 ( echo BUILD FAILED & pause & exit /b 1 )
echo Built the web interface in dist.
pause
