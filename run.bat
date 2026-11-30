@echo off
REM MASSAR launcher for Windows - double-click this file
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download it from https://nodejs.org ^(version 22.13 or newer^). & pause & exit /b 1)
node scripts\launch.js %*
if errorlevel 1 pause
