@echo off
REM GESTOCK IT : double-cliquez pour lancer XAMPP (MySQL + Apache), l'application (npm start)
REM et l'ouvrir dans le navigateur. Demarrage automatique a l'allumage :
REM   powershell -ExecutionPolicy Bypass -File scripts\demarrage-auto.ps1
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\lancer-gestock.ps1" %*
