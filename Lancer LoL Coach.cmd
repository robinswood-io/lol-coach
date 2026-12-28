@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installe-le depuis nodejs.org puis relance ce fichier.
  pause
  exit /b 1
)
start "" wscript.exe "%~dp0lanceur.vbs"
