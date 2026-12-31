# Cree un paquet a partager : liste fermee de fichiers, jamais de donnees de joueur.
param([Parameter(Mandatory)][string]$Travail, [Parameter(Mandatory)][string]$Zip, [string]$Maj, [string]$Fenetre, [string]$Installeur, [string]$Statistiques)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent; $dir = Join-Path $Travail 'LoL Coach'; $app = Join-Path $dir 'app'
if (Test-Path $dir) { throw "$dir existe deja." }
New-Item -ItemType Directory -Force (Join-Path $app 'moteur') | Out-Null
$ico = Join-Path $app 'lolcoach.ico'
& (Join-Path $PSScriptRoot 'icone.ps1') -Ico $ico -Png (Join-Path $Travail 'icone.png')
foreach ($d in 'lib', 'public') { New-Item -ItemType Directory (Join-Path $app $d) | Out-Null; Copy-Item (Join-Path $src "$d\*") (Join-Path $app $d) }
# Statistiques partagees : livrees seulement si elles sont demandees, jamais parce qu'un fichier traine.
$st = Join-Path $app 'lib\stats-partagees.js'; if (Test-Path $st) { Remove-Item $st }
if ($Statistiques) { Copy-Item $Statistiques $st }
# Aucune donnee fictive dans le paquet : ni client simule, ni bandeau de demonstration.
$page = Join-Path $app 'public\index.html'; $t = [IO.File]::ReadAllText($page); $n = [regex]::Replace($t, '<div id="demo"[^\n]*\n', ''); if ($n -eq $t) { throw 'Bandeau de demonstration introuvable.' }; [IO.File]::WriteAllText($page, $n)
Copy-Item (Join-Path $src 'server.js'), (Join-Path $src 'superviseur.js'), (Join-Path $src 'bandeau.ps1'), (Join-Path $src 'package.json') $app
Copy-Item (Join-Path $src 'Demarrage auto - activer.cmd'), (Join-Path $src 'Demarrage auto - desactiver.cmd'), (Join-Path $PSScriptRoot 'Creer l''icone sur le bureau.cmd') $dir
Copy-Item (Join-Path $PSScriptRoot 'A lire d''abord.txt') $dir
Copy-Item (& node -p process.execPath) (Join-Path $app 'moteur\node.exe')
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe "/win32icon:$ico" "/out:$(Join-Path $dir 'LoL Coach.exe')" /codepage:65001 /reference:System.Windows.Forms.dll /reference:Microsoft.CSharp.dll (Join-Path $PSScriptRoot 'Lanceur.cs') (Join-Path $PSScriptRoot 'Commun.cs')
if ($LASTEXITCODE) { throw 'Le programme n''a pas pu etre cree.' }
& (Join-Path $PSScriptRoot 'fenetre.ps1') -App $app
if ($Maj) { & node (Join-Path $PSScriptRoot 'maj.js') $app $Maj $Fenetre; if ($LASTEXITCODE) { throw 'Le fichier de mise a jour n''a pas pu etre cree.' } }
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $Zip) { Remove-Item $Zip }
[IO.Compression.ZipFile]::CreateFromDirectory($dir, $Zip, 'Optimal', $true)
if ($Installeur) {
  & $csc /nologo /codepage:65001 /platform:x64 /target:winexe "/win32icon:$ico" "/win32manifest:$(Join-Path $PSScriptRoot 'installeur.manifest')" "/resource:$Zip,paquet.zip" "/out:$Installeur" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:Microsoft.CSharp.dll (Join-Path $PSScriptRoot 'Installeur.cs') (Join-Path $PSScriptRoot 'Commun.cs')
  if ($LASTEXITCODE) { throw 'L''installateur n''a pas pu etre cree.' }
}
"$Zip : $([math]::Round((Get-Item $Zip).Length / 1MB, 1)) Mo"
