@echo off
title RoofUs - build web UI
cd /d "%~dp0.."
echo Building the RoofUs web interface (vite build)...
call npm run build
if errorlevel 1 ( echo BUILD FAILED & pause & exit /b 1 )
echo Packaging dist for the Claude workspace...
tar -czf "%USERPROFILE%\Desktop\RoofUs-wip\roofus-ui-dist.tgz" dist
if errorlevel 1 ( echo tar FAILED & pause & exit /b 1 )
echo DONE - Desktop\RoofUs-wip\roofus-ui-dist.tgz created. You can close this window.
pause
