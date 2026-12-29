@echo off
chcp 65001 >nul
title LoL Coach - collecte des statistiques
"%~dp0app\moteur\node.exe" "%~dp0app\collecte\collecte.js" %*
echo.
pause
