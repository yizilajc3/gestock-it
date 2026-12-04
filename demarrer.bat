@echo off
REM GESTOCK IT : double-cliquez pour lancer l'API et l'interface (developpement).
REM MariaDB (XAMPP) doit etre demarre. Ctrl+C ou fermer la fenetre pour arreter.
title GESTOCK IT
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js n'est pas installe : https://nodejs.org & pause & exit /b 1)
if not exist "backend\node_modules" call npm run installer
if not exist "frontend\node_modules" call npm run installer
npm run dev
pause
