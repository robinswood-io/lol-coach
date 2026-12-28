@echo off
powershell -NoProfile -Command "$f=Join-Path ([Environment]::GetFolderPath('Startup')) 'LoL Coach.lnk'; if (Test-Path $f) { Remove-Item $f }"
echo LoL Coach ne demarrera plus avec Windows.
if not "%1"=="/q" pause
