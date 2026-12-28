# Publie la version indiquee dans package.json : tests, paquet complet, fichier de mise a jour, puis version GitHub.
# Les applications installees la recuperent ensuite toutes seules. Le code doit deja etre valide et envoye (git push).
param([Parameter(Mandatory)][string]$Notes)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent; Set-Location $src
$p = Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json; $tag = "v$($p.version)"
if (& git status --porcelain) { throw 'Des modifications ne sont pas enregistrees dans Git.' }
& git fetch --quiet origin; if ($LASTEXITCODE) { throw 'GitHub est injoignable.' }
if ((& git rev-parse HEAD) -ne (& git rev-parse origin/main)) { throw 'Le code n''a pas ete envoye sur GitHub (git push).' }
& node --test test/ | Out-Null; if ($LASTEXITCODE) { throw 'Des tests echouent : rien n''est publie.' }
$t = Join-Path ([IO.Path]::GetTempPath()) "lolcoach-$tag-$(Get-Date -Format yyyyMMddHHmmss)"; New-Item -ItemType Directory $t | Out-Null
& (Join-Path $PSScriptRoot 'paquet.ps1') -Travail $t -Zip "$t\LoL-Coach.zip" -Maj "$t\maj.json.gz" -Fenetre "$t\fenetre.json.gz" -Installeur "$t\LoL-Coach-Installation.exe"
& gh release create $tag "$t\LoL-Coach-Installation.exe" "$t\LoL-Coach.zip" "$t\maj.json.gz" "$t\fenetre.json.gz" --repo $p.depot --target (& git rev-parse HEAD) --title "LoL Coach $($p.version)" --notes $Notes
if ($LASTEXITCODE) { throw 'La version n''a pas pu etre publiee.' }
