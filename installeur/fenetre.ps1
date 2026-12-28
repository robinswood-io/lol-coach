# Cree la fenetre de l'application dans <App>\moteur\fenetre. Composant Microsoft WebView2 1.0.4443.33 (dossier webview2, licence jointe).
param([Parameter(Mandatory)][string]$App)
$ErrorActionPreference = 'Stop'
$wv = Join-Path $PSScriptRoot 'webview2'; $dir = Join-Path $App 'moteur\fenetre'; $ico = Join-Path $App 'lolcoach.ico'
New-Item -ItemType Directory -Force $dir | Out-Null
$dll = 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'
foreach ($f in $dll) { if ((Get-AuthenticodeSignature (Join-Path $wv $f)).Status -ne 'Valid') { throw "Signature Microsoft incorrecte : $f" }; Copy-Item (Join-Path $wv $f) $dir -Force }
Copy-Item (Join-Path $wv 'LICENSE.txt') (Join-Path $dir 'WebView2-LICENSE.txt') -Force
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /codepage:65001 /platform:x64 /target:winexe "/win32icon:$ico" "/win32manifest:$(Join-Path $PSScriptRoot 'installeur.manifest')" "/out:$(Join-Path $dir 'LoL Coach.exe')" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$(Join-Path $wv $dll[0])" "/reference:$(Join-Path $wv $dll[1])" (Join-Path $PSScriptRoot 'Fenetre.cs')
if ($LASTEXITCODE) { throw 'La fenetre n''a pas pu etre creee.' }
# Ecrit en dernier : version de la fenetre attendue par package.json.
[IO.File]::WriteAllText((Join-Path $dir 'version.txt'), (Get-Content (Join-Path $App 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).fenetre)
