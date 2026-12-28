@echo off
set "LC_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$e=Join-Path $env:LC_DIR 'LoL Coach.exe'; if (-not (Test-Path $e)) { exit 1 }; $l=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'LoL Coach.lnk')); $l.TargetPath=$e; $l.WorkingDirectory=$env:LC_DIR; $l.Save()"
if errorlevel 1 (echo Echec : extrais d'abord tout le dossier du fichier zip.) else (echo L'icone LoL Coach est sur le bureau.)
if not "%1"=="/q" pause
