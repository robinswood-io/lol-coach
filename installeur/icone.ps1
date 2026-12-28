# Dessine l'icone de LoL Coach (dessin original) : lolcoach.ico pour Windows, public\icone.png pour la page.
param([string]$Ico, [string]$Png)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
function New-Dessin([int]$n) {
  $b = New-Object Drawing.Bitmap $n, $n, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'; $g.Clear([Drawing.Color]::Transparent)
  $k = $n / 256.0
  $r = 56 * $k; $p = New-Object Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90); $p.AddArc($n - 2 * $r, 0, 2 * $r, 2 * $r, 270, 90); $p.AddArc($n - 2 * $r, $n - 2 * $r, 2 * $r, 2 * $r, 0, 90); $p.AddArc(0, $n - 2 * $r, 2 * $r, 2 * $r, 90, 90); $p.CloseFigure()
  $rect = New-Object Drawing.RectangleF 0, 0, $n, $n
  $fond = New-Object Drawing.Drawing2D.LinearGradientBrush $rect, ([Drawing.Color]::FromArgb(255, 47, 42, 66)), ([Drawing.Color]::FromArgb(255, 19, 17, 27)), 90.0
  $g.FillPath($fond, $p)
  # Deux chevrons qui montent : la progression. Trait plus epais en petit pour rester lisible.
  $w = $(if ($n -le 32) { 34 } else { 28 }) * $k
  foreach ($c in @(@(150, 109, 167, 236), @(212, 240, 184, 74))) {
    $pen = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(255, $c[1], $c[2], $c[3])), $w
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
    $pts = [Drawing.PointF[]]@((New-Object Drawing.PointF (62 * $k), (($c[0] - 14) * $k)), (New-Object Drawing.PointF (128 * $k), (($c[0] - 80) * $k)), (New-Object Drawing.PointF (194 * $k), (($c[0] - 14) * $k)))
    $g.DrawLines($pen, $pts); $pen.Dispose()
  }
  $g.Dispose(); return $b
}
$tailles = 16, 24, 32, 48, 64, 256
$blocs = foreach ($n in $tailles) {
  $b = New-Dessin $n; $m = New-Object IO.MemoryStream
  if ($n -eq 256) { $b.Save($m, [Drawing.Imaging.ImageFormat]::Png) }
  else {
    $w = New-Object IO.BinaryWriter $m; $masque = [int]([Math]::Ceiling($n / 32.0) * 4) * $n
    $w.Write([int]40); $w.Write([int]$n); $w.Write([int](2 * $n)); $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]0); $w.Write([int](4 * $n * $n + $masque)); 1..4 | ForEach-Object { $w.Write([int]0) }
    for ($y = $n - 1; $y -ge 0; $y--) { for ($x = 0; $x -lt $n; $x++) { $c = $b.GetPixel($x, $y); $w.Write([byte]$c.B); $w.Write([byte]$c.G); $w.Write([byte]$c.R); $w.Write([byte]$c.A) } }
    $w.Write((New-Object byte[] $masque)); $w.Flush()
  }
  $b.Dispose(); , $m.ToArray()
}
$f = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $f
$w.Write([int16]0); $w.Write([int16]1); $w.Write([int16]$tailles.Count); $pos = 6 + 16 * $tailles.Count
for ($i = 0; $i -lt $tailles.Count; $i++) {
  $o = [byte]($tailles[$i] % 256); $w.Write($o); $w.Write($o); $w.Write([byte]0); $w.Write([byte]0); $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]$blocs[$i].Length); $w.Write([int]$pos); $pos += $blocs[$i].Length
}
foreach ($x in $blocs) { $w.Write([byte[]]$x) }
$w.Flush(); [IO.File]::WriteAllBytes($Ico, $f.ToArray())
$b = New-Dessin 256; $b.Save($Png, [Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
