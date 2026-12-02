@echo off
rem Takes the documentation screenshots, runs a real benchmark and times the analyses. Needs Node.js 22 or newer.
cd /d "%~dp0\.."
node tools\capture.mjs
pause
