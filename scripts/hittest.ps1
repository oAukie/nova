# Dev helper: ask the DEV Nova window what Windows would do with a real click at some page points (CSS px).
#   1 = HTCLIENT (the click reaches the page), 2 = HTCAPTION (the click drags the window).
# Nothing is clicked, the mouse doesn't move, and no window takes focus (it only sends WM_NCHITTEST).
# Why: cdp.mjs clicks go straight into the page and skip Windows' hit-testing, so they "work" even where a real click
# would land in a -webkit-app-region: drag area (the profile menu bug fixed in 2.1).
# Usage: .\scripts\hittest.ps1 -Points 'chip=120,20;item0=140,64' [-Dpr 1.25] [-Title 'Nova']
#   Get the points (element centres) and devicePixelRatio from the page with `node scripts/cdp.mjs eval ...`.
param([string]$Points, [double]$Dpr = 1, [string]$Title = 'Nova')
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class HT {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  public struct POINT { public int X, Y; }
  public static IntPtr Find(uint[] pids, string title) { IntPtr f = IntPtr.Zero;
    EnumWindows((h, l) => { var sb = new StringBuilder(64); GetWindowTextW(h, sb, 64); uint p; GetWindowThreadProcessId(h, out p);
      if (IsWindowVisible(h) && sb.ToString() == title && Array.IndexOf(pids, p) >= 0) { f = h; return false; } return true; }, IntPtr.Zero); return f; }
}
'@
[HT]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null   # per-monitor aware: real pixels
$root = Split-Path $PSScriptRoot -Parent
$pids = @(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
  Where-Object { $_.ExecutablePath -like "$root\node_modules\*" } | ForEach-Object { [uint32]$_.ProcessId })
$h = [HT]::Find($pids, $Title)
if ($h -eq [IntPtr]::Zero) { throw "No dev Nova window titled $Title (is npm run dev running?)" }
$o = New-Object HT+POINT
[HT]::ClientToScreen($h, [ref]$o) | Out-Null
foreach ($pt in $Points.Split(';')) {
  $label, $xy = $pt.Split('=')
  $x, $y = $xy.Split(',') | ForEach-Object { [double]$_ }
  $sx = [int]($o.X + $x * $Dpr); $sy = [int]($o.Y + $y * $Dpr)
  $lp = [IntPtr](($sy -shl 16) -bor ($sx -band 0xFFFF))
  $r = [HT]::SendMessageW($h, 0x84, [IntPtr]::Zero, $lp)   # WM_NCHITTEST
  '{0}: {1}' -f $label, $(switch ([int]$r) { 1 { 'HTCLIENT (click reaches the page)' } 2 { 'HTCAPTION (click drags the window)' } default { "hit $r" } })
}
