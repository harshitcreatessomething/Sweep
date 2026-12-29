@echo off
setlocal
cd /d "%~dp0"
if not exist manager.cjs goto extract
if not exist release.json goto extract
if not exist publisher.txt goto extract
where node >nul 2>nul || (echo Install Node.js 24 LTS from https://nodejs.org then try again. & pause & exit /b 1)
echo Sweep installs for this user, starts at sign-in and adds a shortcut.
echo To remove, open Sweep - Uninstall in the Start menu.
node manager.cjs install
if errorlevel 1 pause
exit /b
:extract
echo Extract the entire Windows package first. Opening only this file will not work.
echo For a source checkout, run npm ci --ignore-scripts followed by npm start.
pause
exit /b 1
