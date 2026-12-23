# Shows pictures in a window by the pointer, for the wsl-image-hover mod. Reads what to show from a
# file: "<number>\n<path>\n", an empty path to hide. Prints "ready <file>", then "shown <number> ..."
# or "failed <number>", and a "." each second: with no reader left the write fails and it ends.
param([string]$Token, [string]$Capture, [double]$IdleMinutes = 5)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, PresentationCore, WindowsBase
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public class HoverWindow : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point p, uint f);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m, int k, out uint x, out uint y);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public static void Sharp() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { } }
  public static double ScaleAt(Point p) {
    uint x, y;
    try { if (GetDpiForMonitor(MonitorFromPoint(p, 2), 0, out x, out y) == 0) return x / 96.0; } catch (Exception) { }
    return 1.0;
  }
  // Topmost at these bounds, shown, never activated.
  public void ShowAt(Rectangle r) { Bounds = r; if (!Visible) Show(); SetWindowPos(Handle, new IntPtr(-1), r.X, r.Y, r.Width, r.Height, 0x0010 | 0x0040); }
  public void Away() { Hide(); }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams p = base.CreateParams;
      // No activation, no taskbar button, topmost, clicks pass through (which needs a layered window).
      p.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008 | 0x00000020 | 0x00080000;
      return p;
    }
  }
}
'@
[HoverWindow]::Sharp()

function Say ($text) {
  try { [Console]::Out.WriteLine($text); [Console]::Out.Flush() } catch { [System.Windows.Forms.Application]::Exit() }
}

function Open-Picture ($path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $memory = New-Object System.IO.MemoryStream(,$bytes)
  try { return [System.Drawing.Image]::FromStream($memory) } catch { }
  # GDI+ reads no WebP; the codecs of Windows do.
  $memory = New-Object System.IO.MemoryStream(,$bytes)
  $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($memory, 'None', 'OnLoad')
  $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
  $encoder.Frames.Add($decoder.Frames[0])
  $png = New-Object System.IO.MemoryStream
  $encoder.Save($png)
  return [System.Drawing.Image]::FromStream($png)
}

# The largest fit beside the pointer, which it never covers; no larger than the picture itself.
function Get-Place ($image, $at, $scale) {
  $area = [System.Windows.Forms.Screen]::FromPoint($at).WorkingArea
  $pad = [int](4 * $scale); $near = [int](24 * $scale); $side = [int](60 * $scale)
  $rooms = @(
    @('above', $area.Width, ($at.Y - $near - $area.Top)),
    @('below', $area.Width, ($area.Bottom - $at.Y - $near)),
    @('right', ($area.Right - $at.X - $side), $area.Height),
    @('left', ($at.X - $side - $area.Left), $area.Height))
  $best = $null
  foreach ($room in $rooms) {
    $fit = [Math]::Min($scale, [Math]::Min(($room[1] - 2 * $pad) / $image.Width, ($room[2] - 2 * $pad) / $image.Height))
    if ($null -eq $best -or $fit -gt $best[1] * 1.05) { $best = @($room[0], $fit) }
  }
  $w = [Math]::Max(1, [int]($image.Width * $best[1])) + 2 * $pad
  $h = [Math]::Max(1, [int]($image.Height * $best[1])) + 2 * $pad
  $x = $at.X + $near; $y = $at.Y - [int]($h / 2)
  switch ($best[0]) {
    'above' { $y = $at.Y - $near - $h }
    'below' { $y = $at.Y + $near }
    'right' { $x = $at.X + $side }
    'left' { $x = $at.X - $side - $w }
  }
  $x = [Math]::Max($area.Left, [Math]::Min($x, $area.Right - $w))
  $y = [Math]::Max($area.Top, [Math]::Min($y, $area.Bottom - $h))
  return New-Object System.Drawing.Rectangle($x, $y, $w, $h)
}

$form = New-Object HoverWindow
$form.FormBorderStyle = 'None'
$form.ShowInTaskbar = $false
$form.StartPosition = 'Manual'
$form.AutoScaleMode = 'None'
$form.BackColor = [System.Drawing.Color]::FromArgb(70, 70, 70)
$form.Padding = New-Object System.Windows.Forms.Padding(2)
$form.Opacity = 0.99
$box = New-Object System.Windows.Forms.PictureBox
$box.Dock = 'Fill'
$box.SizeMode = 'Zoom'
$box.BackColor = [System.Drawing.Color]::FromArgb(128, 128, 128)
$form.Controls.Add($box)
$null = $form.Handle

$order = Join-Path $env:TEMP "wsl-image-hover-$Token.txt"
# A killed viewer leaves its file: old ones go here.
Get-ChildItem $env:TEMP -Filter 'wsl-image-hover-*.txt' -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt [DateTime]::Now.AddDays(-1) } | Remove-Item -ErrorAction SilentlyContinue
[System.IO.File]::WriteAllText($order, "0`n`n")
$script:last = '0'; $script:path = ''; $script:origin = $null; $script:scale = 1.0
$script:busy = [DateTime]::Now; $script:beat = [DateTime]::Now

function Hide-Window {
  $form.Away(); $script:path = ''; $timer.Interval = 100
  if ($box.Image) { $box.Image.Dispose(); $box.Image = $null }
}

$timer = New-Object System.Windows.Forms.Timer
# Looks often only while a picture shows, to hide it in time.
$timer.Interval = 100
$timer.add_Tick({
  $now = [DateTime]::Now
  if (($now - $script:beat).TotalSeconds -ge 1) { $script:beat = $now; Say '.' }
  if (($now - $script:busy).TotalMinutes -ge $IdleMinutes) { [System.Windows.Forms.Application]::Exit(); return }
  $at = [System.Windows.Forms.Cursor]::Position
  if ($script:path) {
    # The terminal says nothing of a pointer that left its window.
    $isAway = [Math]::Abs($at.Y - $script:origin.Y) -gt 40 * $script:scale -or [Math]::Abs($at.X - $script:origin.X) -gt 500 * $script:scale
    if ($isAway -or ($now - $script:busy).TotalSeconds -gt 60) { Hide-Window }
  }
  try { $text = [System.IO.File]::ReadAllText($order) } catch { return }
  $lines = $text.Split("`n")
  if ($lines.Length -lt 3 -or $lines[0] -eq $script:last) { return }
  $script:last = $lines[0]; $script:busy = $now
  if (-not $lines[1]) { Hide-Window; return }
  if ($lines[1] -eq $script:path) { return }
  try {
    # A file still being written, or a slow answer from WSL, is read again.
    for ($try = 1; ; $try++) {
      try { $image = Open-Picture $lines[1]; break } catch { if ($try -ge 4) { throw } }
      Start-Sleep -Milliseconds (150 * $try)
    }
    $script:scale = [HoverWindow]::ScaleAt($at)
    $place = Get-Place $image $at $script:scale
    $old = $box.Image; $box.Image = $image
    if ($old) { $old.Dispose() }
    $before = [HoverWindow]::GetForegroundWindow()
    $form.ShowAt($place); $form.Refresh()
    $script:path = $lines[1]; $script:origin = $at; $timer.Interval = 30
    $kept = $before -eq [HoverWindow]::GetForegroundWindow()
    Say "shown $($lines[0]) $($place.X),$($place.Y) $($place.Width)x$($place.Height) pointer=$($at.X),$($at.Y) focusKept=$kept"
    if ($Capture) {
      $shot = New-Object System.Drawing.Bitmap($place.Width, $place.Height)
      # What the screen holds within the window's own bounds, a moment after it is painted.
      [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 150
      $graphics = [System.Drawing.Graphics]::FromImage($shot)
      $graphics.CopyFromScreen($place.Location, [System.Drawing.Point]::Empty, $place.Size); $graphics.Dispose()
      $shot.Save((Join-Path $env:TEMP "wsl-image-hover-$Token-$($lines[0]).png")); $shot.Dispose()
    }
  } catch { Hide-Window; Say "failed $($lines[0]) $($_.Exception.Message)" }
})
$timer.Start()
Say "ready $order"
try { [System.Windows.Forms.Application]::Run() } finally { Remove-Item $order -ErrorAction SilentlyContinue }
