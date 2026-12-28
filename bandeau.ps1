# Bandeau LoL Coach : fenêtre transparente, toujours au-dessus, que la souris traverse.
# Simple fenêtre Windows : ne lit pas la mémoire du jeu et n'injecte rien. Le texte vient de LoL Coach (127.0.0.1).
param([int]$Port = 5177)
$ErrorActionPreference = 'Stop'
$created = $false
$mutex = New-Object System.Threading.Mutex($true, "LoLCoachBandeau$Port", [ref]$created)
if (-not $created) { exit 0 }
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class LcWin {
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
}
'@
$brush = New-Object System.Windows.Media.BrushConverter
$win = New-Object System.Windows.Window
$win.Title = 'LoL Coach - bandeau'; $win.WindowStyle = 'None'; $win.AllowsTransparency = $true; $win.Background = [System.Windows.Media.Brushes]::Transparent
$win.Topmost = $true; $win.ShowInTaskbar = $false; $win.ShowActivated = $false; $win.SizeToContent = 'WidthAndHeight'; $win.ResizeMode = 'NoResize'; $win.IsHitTestVisible = $false
$box = New-Object System.Windows.Controls.Border
$box.CornerRadius = 10; $box.Padding = '14,6,8,6'; $box.Background = $brush.ConvertFromString('#D917151F'); $box.MaxWidth = 760; $box.MinWidth = 440
$stack = New-Object System.Windows.Controls.StackPanel
$box.Child = $stack; $win.Content = $box; $win.Opacity = 0
$script:pos = 'tl'; $script:last = ''; $script:fails = 0; $script:h = [IntPtr]::Zero

$script:img = @{}
function Get-Image([string]$u) {
  # Une seule image par adresse : téléchargée une fois, puis gardée en mémoire.
  if (-not $script:img.ContainsKey($u)) {
    $x = New-Object System.Windows.Media.Imaging.BitmapImage
    $x.BeginInit(); $x.UriSource = [Uri]$u; $x.DecodePixelWidth = 64; $x.EndInit()
    $script:img[$u] = $x
  }
  $script:img[$u]
}
function New-Cell($c) {
  if ($c.g) {
    $p = New-Object System.Windows.Shapes.Path
    $p.Data = [System.Windows.Media.Geometry]::Parse($c.g); $p.Stroke = $brush.ConvertFromString($c.c); $p.StrokeThickness = 2
    $p.StrokeStartLineCap = 'Round'; $p.StrokeEndLineCap = 'Round'; $p.StrokeLineJoin = 'Round'
    $v = New-Object System.Windows.Controls.Canvas; $v.Width = 24; $v.Height = 24; [void]$v.Children.Add($p)
    $e = New-Object System.Windows.Controls.Viewbox; $e.Width = $c.s; $e.Height = $c.s; $e.Child = $v
  } elseif ($c.i) {
    $f = New-Object System.Windows.Media.ImageBrush (Get-Image $c.i)
    if ($c.ring) { $e = New-Object System.Windows.Shapes.Ellipse; $e.Stroke = $brush.ConvertFromString($c.ring); $e.StrokeThickness = 2 }
    else { $e = New-Object System.Windows.Shapes.Rectangle; $e.RadiusX = 5; $e.RadiusY = 5 }
    $e.Fill = $f; $e.Width = $c.s; $e.Height = $c.s; if ($c.dim) { $e.Opacity = 0.5 }
  } else {
    $e = New-Object System.Windows.Controls.TextBlock
    $e.Text = $c.t; $e.Foreground = $brush.ConvertFromString($c.c); $e.FontSize = $c.s; $e.FontFamily = 'Bahnschrift, Segoe UI'; $e.FontWeight = 'SemiBold'
  }
  $e.VerticalAlignment = 'Center'; $e.Margin = '0,0,7,0'
  $e
}
function New-Row($row) {
  $line = New-Object System.Windows.Controls.StackPanel; $line.Orientation = 'Horizontal'; $line.Margin = '0,3,0,3'
  $first = $true
  foreach ($grp in $row.groups) {
    if (-not $first) {
      $x = New-Object System.Windows.Shapes.Rectangle; $x.Width = 1; $x.Height = 22; $x.Fill = $brush.ConvertFromString('#4A4460'); $x.Margin = '7,0,14,0'; $x.VerticalAlignment = 'Center'
      [void]$line.Children.Add($x)
    }
    $first = $false
    $s = New-Object System.Windows.Controls.StackPanel; $s.Orientation = 'Horizontal'
    foreach ($c in $grp.cells) { [void]$s.Children.Add((New-Cell $c)) }
    if (-not $grp.bar) { [void]$line.Children.Add($s); continue }
    # Temps restant : barre fine sous le groupe.
    $v = [Math]::Max(0.0, [Math]::Min(1.0, [double]$grp.bar.v))
    $b = New-Object System.Windows.Controls.Grid; $b.Height = 3; $b.Margin = '0,3,7,0'; $b.Background = $brush.ConvertFromString('#383347')
    foreach ($w in $v, (1 - $v)) { $k = New-Object System.Windows.Controls.ColumnDefinition; $k.Width = New-Object System.Windows.GridLength $w, 'Star'; [void]$b.ColumnDefinitions.Add($k) }
    $f = New-Object System.Windows.Shapes.Rectangle; $f.Fill = $brush.ConvertFromString($grp.bar.c); [void]$b.Children.Add($f)
    $box2 = New-Object System.Windows.Controls.StackPanel; [void]$box2.Children.Add($s); [void]$box2.Children.Add($b); [void]$line.Children.Add($box2)
  }
  [void]$stack.Children.Add($line)
}
function Set-Place {
  $w = [System.Windows.SystemParameters]::PrimaryScreenWidth; $t = [System.Windows.SystemParameters]::PrimaryScreenHeight
  switch ($script:pos) {
    'tc' { $win.Left = ($w - $win.ActualWidth) / 2; $win.Top = 12 }
    'ml' { $win.Left = 14; $win.Top = $t * 0.36 }
    default { $win.Left = 14; $win.Top = 14 }
  }
}
function Test-Game {
  $p = [uint32]0; [void][LcWin]::GetWindowThreadProcessId([LcWin]::GetForegroundWindow(), [ref]$p)
  try { (Get-Process -Id $p -ErrorAction Stop).ProcessName -eq 'League of Legends' } catch { $false }
}
$win.Add_SourceInitialized({
  $script:h = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
  # WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE : ne prend ni clic ni focus.
  [void][LcWin]::SetWindowLong($script:h, -20, ([LcWin]::GetWindowLong($script:h, -20) -bor 0x20 -bor 0x80 -bor 0x08000000))
})
$win.Add_SizeChanged({ Set-Place })
$tick = {
  try {
    $r = Invoke-RestMethod "http://127.0.0.1:$Port/api/overlay" -TimeoutSec 2
    $script:fails = 0
  } catch { $script:fails++; if ($script:fails -ge 8) { $win.Close() }; return }
  if ($r.close) { $win.Close(); return }
  $json = $r | ConvertTo-Json -Depth 10 -Compress
  if ($json -ne $script:last) {
    $script:last = $json; $script:pos = $r.pos; $stack.Children.Clear()
    $box.MinWidth = $(if (@($r.rows).Count -gt 1) { 440 } else { 0 }) # largeur stable sur deux lignes, ajustée sur une seule
    foreach ($row in $r.rows) { New-Row $row }
    Set-Place
  }
  $see = @($r.rows).Count -gt 0 -and ($r.always -or (Test-Game))
  $win.Opacity = [double][int]$see
  # Le jeu peut repasser devant : reprend la première place sans activer la fenêtre.
  if ($see) { [void][LcWin]::SetWindowPos($script:h, [IntPtr](-1), 0, 0, 0, 0, 0x0013) }
}
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(500); $timer.Add_Tick($tick)
$win.Add_ContentRendered({ & $tick; $timer.Start() })
[void]$win.ShowDialog()
$timer.Stop(); $mutex.ReleaseMutex()
