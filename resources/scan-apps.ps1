# Nova helper: lists Start menu apps and extracts high-res icons through the Windows Shell.
# Called by src/main/scanners/apps.ts. Writes UTF-8 JSON to -OutFile (stdout encoding is unreliable on PS 5.1).
#
#   -Mode apps   : every Start menu app (Win32, Store/UWP, Steam/Epic game shortcuts)
#                  -> [{ name, appId, icon, exe }]  (exe: the program it starts, when Windows knows it)
#   -Mode paths  : icons for files/folders/exes listed (one per line) in -TargetsFile
#                  -> [{ target, icon }]
param(
  [ValidateSet('apps', 'paths')][string]$Mode = 'apps',
  [Parameter(Mandatory)][string]$IconDir,
  [Parameter(Mandatory)][string]$OutFile,
  [string]$TargetsFile,
  [int]$Size = 128
)
$ErrorActionPreference = 'Stop'

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class NovaShellIcon {
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx; public int cy; }

  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc,
    [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
    [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);

  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

  // Saves the item's icon (not a thumbnail) as a PNG with transparency. Returns false if unavailable.
  public static bool Save(string parsingName, string outPath, int size) {
    IShellItemImageFactory factory;
    try {
      SHCreateItemFromParsingName(parsingName, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out factory);
    } catch { return false; }

    IntPtr hbm;
    var sz = new SIZE { cx = size, cy = size };
    const int SIIGBF_ICONONLY = 0x4;
    if (factory.GetImage(sz, SIIGBF_ICONONLY, out hbm) != 0 || hbm == IntPtr.Zero) return false;

    try {
      using (var src = Image.FromHbitmap(hbm)) {
        var rect = new Rectangle(0, 0, src.Width, src.Height);
        var data = src.LockBits(rect, ImageLockMode.ReadOnly, src.PixelFormat);
        try {
          // FromHbitmap drops the alpha channel from the format but keeps the bytes.
          // If any alpha is present, reinterpret the same memory as premultiplied ARGB.
          // Stride can be negative (bottom-up DIB), so read row by row.
          bool hasAlpha = false;
          if (Image.GetPixelFormatSize(src.PixelFormat) == 32) {
            var row = new byte[data.Width * 4];
            for (int y = 0; y < data.Height && !hasAlpha; y++) {
              Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), row, 0, row.Length);
              for (int i = 3; i < row.Length; i += 4) { if (row[i] != 0) { hasAlpha = true; break; } }
            }
          }
          if (hasAlpha) {
            using (var argb = new Bitmap(data.Width, data.Height, data.Stride, PixelFormat.Format32bppPArgb, data.Scan0)) {
              argb.Save(outPath, ImageFormat.Png);
            }
            return true;
          }
        } finally { src.UnlockBits(data); }
        src.Save(outPath, ImageFormat.Png);
      }
    } finally { DeleteObject(hbm); }
    return true;
  }
}
'@

$null = New-Item -ItemType Directory -Force -Path $IconDir
$sha = [System.Security.Cryptography.SHA1]::Create()
function Get-IconFile([string]$key) {
  $hash = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($key)) | Select-Object -First 10 | ForEach-Object { $_.ToString('x2') })
  return "$hash.png"
}
function Export-Icon([string]$parsingName) {
  $file = Get-IconFile $parsingName
  $path = Join-Path $IconDir $file
  if (Test-Path $path) { return $file }
  try { if ([NovaShellIcon]::Save($parsingName, $path, $Size)) { return $file } } catch { }
  return $null
}

$results = New-Object System.Collections.Generic.List[object]

if ($Mode -eq 'apps') {
  # Skip clutter: uninstallers, readmes, docs, and plain web links.
  $junk = '(?i)uninstall|readme|release notes|documentation|\bhelp\b|\bfaqs?\b|license|changelog|\bmanual\b|error report|reference|localization|website'
  # AppID -> the .exe it starts (read from the Apps folder's shortcut info; ~0.6 s for ~230 apps). Store apps have
  # none; Nova recognizes those by their WindowsApps package folder instead.
  $exes = @{}
  try {
    foreach ($it in (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder').Items()) {
      $t = $null
      try { $t = $it.ExtendedProperty('System.Link.TargetParsingPath') } catch { }
      if ($t -and "$t" -match '(?i)^[a-z]:\\.+\.exe$') { $exes[$it.Path] = "$t" }
    }
  } catch { }
  foreach ($a in (Get-StartApps | Sort-Object Name -Unique)) {
    if ($a.Name -match $junk -or $a.AppID -match '^https?://') { continue }
    $results.Add([pscustomobject]@{
        name  = $a.Name
        appId = $a.AppID
        icon  = (Export-Icon "shell:AppsFolder\$($a.AppID)")
        exe   = $exes[$a.AppID]
      })
  }
} else {
  foreach ($line in (Get-Content -LiteralPath $TargetsFile -Encoding UTF8 | Where-Object { $_.Trim() })) {
    # Get-Content lines carry PSPath/ReadCount note properties that ConvertTo-Json would serialize; use a plain string.
    $t = [string]$line
    $results.Add([pscustomobject]@{ target = $t; icon = (Export-Icon $t) })
  }
}

# Note: PS 5.1's ConvertTo-Json throws "Argument types do not match" on @($list); ToArray() works.
$json = ConvertTo-Json -InputObject $results.ToArray() -Depth 3 -Compress
if ($results.Count -eq 0) { $json = '[]' }
elseif ($results.Count -eq 1) { $json = "[$json]" }
[IO.File]::WriteAllText($OutFile, $json, (New-Object Text.UTF8Encoding $false))
