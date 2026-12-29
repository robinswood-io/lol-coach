# Installe ou met a jour LoL Coach. Les donnees deja presentes dans l'installation ne sont jamais remplacees.
param([string]$Vers = (Join-Path $env:USERPROFILE 'LoL Coach'))
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent; $app = Join-Path $Vers 'app'; $exe = Join-Path $Vers 'LoL Coach.exe'
if (Get-Process 'League of Legends' -ErrorAction SilentlyContinue) { throw 'Une partie est en cours : relance l''installation quand elle sera finie.' }
if ((Test-Path $Vers) -and -not (Test-Path (Join-Path $app 'superviseur.js')) -and (Get-ChildItem $Vers -Force)) { throw "$Vers existe deja et contient autre chose." }

# Arret propre de l'application, si elle tourne.
try { Invoke-RestMethod 'http://127.0.0.1:5177/api/quit' -Method Post -TimeoutSec 4 | Out-Null } catch { }
for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -LocalPort 5177 -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
if (Get-NetTCPConnection -LocalPort 5177 -State Listen -ErrorAction SilentlyContinue) { throw 'LoL Coach ne s''est pas arrete.' }
for ($i = 0; $i -lt 20; $i++) { try { $f = Join-Path $app 'moteur\fenetre\LoL Coach.exe'; if (Test-Path $f) { [IO.File]::Open($f, 'Open', 'ReadWrite', 'None').Close() }; break } catch { Start-Sleep -Milliseconds 500 } }
Start-Sleep 1

New-Item -ItemType Directory -Force (Join-Path $app 'moteur') | Out-Null
$ico = Join-Path $app 'lolcoach.ico'
& (Join-Path $PSScriptRoot 'icone.ps1') -Ico $ico -Png (Join-Path $src 'public\icone.png')
foreach ($d in 'lib', 'public') { New-Item -ItemType Directory -Force (Join-Path $app $d) | Out-Null; Copy-Item (Join-Path $src "$d\*") (Join-Path $app $d) -Recurse -Force }
Copy-Item (Join-Path $src 'server.js'), (Join-Path $src 'superviseur.js'), (Join-Path $src 'bandeau.ps1'), (Join-Path $src 'package.json') $app -Force
# Collecte des statistiques : installation locale seulement, jamais dans le paquet publie (cle Riot personnelle).
New-Item -ItemType Directory -Force (Join-Path $app 'collecte') | Out-Null; Copy-Item (Join-Path $src 'collecte\*.js') (Join-Path $app 'collecte') -Force; Copy-Item (Join-Path $src 'collecte\Collecter les statistiques.cmd') $Vers -Force
Copy-Item (Join-Path $src 'LISEZMOI.md'), (Join-Path $src 'Demarrage auto - activer.cmd'), (Join-Path $src 'Demarrage auto - desactiver.cmd') $Vers -Force
$node = & node -p process.execPath; Copy-Item $node (Join-Path $app 'moteur\node.exe') -Force
if (-not (Test-Path (Join-Path $app 'data'))) { Copy-Item (Join-Path $src 'data') $app -Recurse; 'Historique, objectif et reglages repris.' }

& (Join-Path $PSScriptRoot 'fenetre.ps1') -App $app
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe "/win32icon:$ico" "/out:$exe" /codepage:65001 /reference:System.Windows.Forms.dll /reference:Microsoft.CSharp.dll (Join-Path $PSScriptRoot 'Lanceur.cs') (Join-Path $PSScriptRoot 'Commun.cs')
if ($LASTEXITCODE) { throw 'Le programme n''a pas pu etre cree.' }

$w = New-Object -ComObject WScript.Shell
$l = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'LoL Coach.lnk'))
$l.TargetPath = $exe; $l.WorkingDirectory = $Vers; $l.IconLocation = "$exe,0"; $l.Description = 'Coach League of Legends'; $l.Save()
# Le demarrage avec Windows, s'il etait active, suit la nouvelle installation.
$auto = Join-Path ([Environment]::GetFolderPath('Startup')) 'LoL Coach.lnk'
if (Test-Path $auto) { $l = $w.CreateShortcut($auto); $l.TargetPath = $exe; $l.Arguments = '--auto'; $l.WorkingDirectory = $Vers; $l.IconLocation = "$exe,0"; $l.Save(); 'Demarrage avec Windows mis a jour.' }
"Installe dans $Vers"
