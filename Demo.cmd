@echo off
title LoL Coach - Demo
cd /d "%~dp0"
node server.js --demo
if errorlevel 1 pause
