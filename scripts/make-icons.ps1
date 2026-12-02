# Generates Nova's icons from code (no design tools needed). Re-run after changing the look:
#   & '.\scripts\make-icons.ps1'
# Writes:
#   build/icon.ico       Windows app/installer icon (16-128px as 32-bit DIBs, 256px as PNG)
#   build/icon.png       256px app icon (electron-builder fallback)
#   resources/icon.png   512px window icon
#   resources/tray.png   32px tray icon (mark only, no tile background)
# The star shapes match STAR_PATH / SPARK_PATH in src/renderer/src/lib/visuals.ts (24x24 units).
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent

$accent = [System.Drawing.Color]::FromArgb(255, 0x8b, 0x97, 0xff)
$accent2 = [System.Drawing.Color]::FromArgb(255, 0x5f, 0xe3, 0xd6)

function New-RoundedRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# A four-point star with concave sides, as four cubic curves (same control points as the SVG path).
# $cx,$cy = center; $r = tip distance; $k1,$k2 = how far the curves bow (fractions of $r).
function New-StarPath([float]$cx, [float]$cy, [float]$r, [float]$k1 = 0.0857, [float]$k2 = 0.6667) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $pt = { param($x, $y) New-Object System.Drawing.PointF ([float]$x), ([float]$y) }
  $a = $r * $k1; $b = $r * $k2
  $p.AddBezier((& $pt $cx ($cy - $r)), (& $pt ($cx + $a) ($cy - $r + $b - $a * 0)), (& $pt ($cx + $r - $b) ($cy - $a)), (& $pt ($cx + $r) $cy))
  $p.AddBezier((& $pt ($cx + $r) $cy), (& $pt ($cx + $r - $b) ($cy + $a)), (& $pt ($cx + $a) ($cy + $r - $b)), (& $pt $cx ($cy + $r)))
  $p.AddBezier((& $pt $cx ($cy + $r)), (& $pt ($cx - $a) ($cy + $r - $b)), (& $pt ($cx - $r + $b) ($cy + $a)), (& $pt ($cx - $r) $cy))
  $p.AddBezier((& $pt ($cx - $r) $cy), (& $pt ($cx - $r + $b) ($cy - $a)), (& $pt ($cx - $a) ($cy - $r + $b)), (& $pt $cx ($cy - $r)))
  $p.CloseFigure()
  return $p
}

# Draws the Nova mark centered in a $size x $size bitmap, optionally on a dark rounded tile.
function New-NovaBitmap([int]$size, [bool]$tile) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  $s = [float]$size

  if ($tile) {
    $inset = [Math]::Max(0.5, $s * 0.04)
    $tilePath = New-RoundedRect $inset $inset ($s - 2 * $inset) ($s - 2 * $inset) ($s * 0.22)
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF $s, $s), ([System.Drawing.Color]::FromArgb(255, 0x1e, 0x22, 0x3c)), ([System.Drawing.Color]::FromArgb(255, 0x08, 0x0a, 0x14))
    $g.FillPath($bg, $tilePath)
    # Soft accent bloom behind the star.
    $g.SetClip($tilePath)
    $glowPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $glowPath.AddEllipse($s * 0.08, $s * 0.08, $s * 0.84, $s * 0.84)
    $glow = New-Object System.Drawing.Drawing2D.PathGradientBrush $glowPath
    $glow.CenterColor = [System.Drawing.Color]::FromArgb(95, $accent)
    $glow.SurroundColors = @([System.Drawing.Color]::FromArgb(0, $accent))
    $g.FillPath($glow, $glowPath)
    $g.ResetClip()
    if ($size -ge 48) {
      $edge = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(40, 255, 255, 255)), ([Math]::Max(1, $s / 128))
      $g.DrawPath($edge, $tilePath)
    }
    $r = $s * 0.30
    $cx = $s * 0.48; $cy = $s * 0.52
  } else {
    $r = $s * 0.40
    $cx = $s * 0.46; $cy = $s * 0.54
  }

  # Main star: white-hot top-left fading into the accent gradient.
  $star = New-StarPath $cx $cy $r
  $starBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF ($cx - $r), ($cy - $r)), (New-Object System.Drawing.PointF ($cx + $r), ($cy + $r)), ([System.Drawing.Color]::White), $accent2
  $blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
  $blend.Colors = @([System.Drawing.Color]::White, $accent, $accent2)
  $blend.Positions = @([float]0, [float]0.42, [float]1)
  $starBrush.InterpolationColors = $blend
  $g.FillPath($starBrush, $star)

  # Bright core.
  $coreR = $r * 0.16
  $corePath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $corePath.AddEllipse($cx - $coreR * 2, $cy - $coreR * 2, $coreR * 4, $coreR * 4)
  $core = New-Object System.Drawing.Drawing2D.PathGradientBrush $corePath
  $core.CenterColor = [System.Drawing.Color]::FromArgb(230, 255, 255, 255)
  $core.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 255, 255))
  $g.FillPath($core, $corePath)

  # Companion sparkle (skipped at tiny sizes where it would be a smudge).
  if ($size -ge 24) {
    $sr = $r * 0.27
    $spark = New-StarPath ($cx + $r * 0.78) ($cy - $r * 0.78) $sr
    $g.FillPath((New-Object System.Drawing.SolidBrush $accent2), $spark)
  }
  $g.Dispose()
  return $bmp
}

# Classic 32-bit DIB icon entry (BITMAPINFOHEADER + bottom-up BGRA + empty AND mask).
function Get-DibBytes($bmp) {
  $w = $bmp.Width; $h = $bmp.Height
  $maskStride = [int]([Math]::Ceiling($w / 32.0) * 4)
  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter $ms
  $bw.Write([uint32]40); $bw.Write([int32]$w); $bw.Write([int32]($h * 2))
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]0)
  $bw.Write([uint32]($w * $h * 4 + $maskStride * $h))
  $bw.Write([int32]0); $bw.Write([int32]0); $bw.Write([uint32]0); $bw.Write([uint32]0)
  for ($y = $h - 1; $y -ge 0; $y--) {
    for ($x = 0; $x -lt $w; $x++) {
      $p = $bmp.GetPixel($x, $y)
      $bw.Write([byte]$p.B); $bw.Write([byte]$p.G); $bw.Write([byte]$p.R); $bw.Write([byte]$p.A)
    }
  }
  $bw.Write((New-Object byte[] ($maskStride * $h)))
  $bw.Flush()
  return , $ms.ToArray()
}

function Save-Png($bmp, [string]$path) {
  $null = New-Item -ItemType Directory -Force -Path (Split-Path $path -Parent)
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

function Save-Ico([int[]]$sizes, [string]$path) {
  $entries = foreach ($sz in $sizes) {
    $bmp = New-NovaBitmap $sz $true
    if ($sz -ge 256) {
      $ms = New-Object System.IO.MemoryStream
      $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $bytes = $ms.ToArray()
    } else {
      $bytes = Get-DibBytes $bmp
    }
    $bmp.Dispose()
    , $bytes
  }
  $fs = [System.IO.File]::Create($path)
  $w = New-Object System.IO.BinaryWriter $fs
  $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $sz = $sizes[$i]
    $dim = if ($sz -ge 256) { 0 } else { $sz }
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]$entries[$i].Length); $w.Write([uint32]$offset)
    $offset += $entries[$i].Length
  }
  foreach ($e in $entries) { $w.Write([byte[]]$e) }
  $w.Close()
}

Save-Ico @(16, 24, 32, 48, 64, 128, 256) (Join-Path $root 'build\icon.ico')
Save-Png (New-NovaBitmap 256 $true) (Join-Path $root 'build\icon.png')
Save-Png (New-NovaBitmap 512 $true) (Join-Path $root 'resources\icon.png')
Save-Png (New-NovaBitmap 32 $false) (Join-Path $root 'resources\tray.png')
'Icons written: build/icon.ico, build/icon.png, resources/icon.png, resources/tray.png'
