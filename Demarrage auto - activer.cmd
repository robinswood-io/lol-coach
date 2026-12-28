@echo off
set "LC_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$l=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'LoL Coach.lnk')); $l.TargetPath=Join-Path $env:LC_DIR 'LoL Coach.exe'; $l.Arguments='--auto'; $l.WorkingDirectory=$env:LC_DIR; $l.Save()"
if errorlevel 1 (echo Echec de l'activation.) else (echo LoL Coach demarrera avec Windows.)
if not "%1"=="/q" pause
