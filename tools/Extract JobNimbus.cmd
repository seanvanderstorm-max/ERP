@echo off
title RoofUs - JobNimbus read-only extraction
cd /d "%~dp0.."
echo Reading your JobNimbus account (read-only). Nothing is changed in JobNimbus.
echo Data is saved only on this computer, under .private\jobnimbus\runs
echo.
node tools\jobnimbus\extract.mjs %*
echo.
pause
