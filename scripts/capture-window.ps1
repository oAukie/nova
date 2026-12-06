# Dev helper: screenshot the DEV Nova window (npm run dev) to a PNG.
# Usage: .\scripts\capture-window.ps1 -Out C:\full\path\shot.png [-Secondary] [-Activate] [-Installed]
# (The computer-use screenshot tool cannot target a dev Electron window by name, hence this.)
#   -Secondary  first moves the window onto the non-primary monitor (keeps tests off the user's main screen)
#   -Activate   focuses the window first (only needed for the Glass background; it briefly steals focus)
#   -Installed  targets the installed Nova instead. Avoid: it's the user's own window.
#   -ProcessId  picks one Nova when several dev/test copies run (the [pid] in its logs/main.log lines).
# -WaitMs: how long the window stays on top before the grab. A window that was covered needs a few seconds before
# Chromium notices it's visible again and repaints (until then the grab shows its last frame).
param([string]$Out, [string]$Title = 'Nova', [switch]$Activate, [switch]$Secondary, [switch]$Installed, [int]$WaitMs = 1200, [int]$ProcessId = 0)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  public delegate bool MonitorEnumProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  public static void Focus(IntPtr h) {
    IntPtr fg = GetForegroundWindow();
    uint fgThread = GetWindowThreadProcessId(fg, IntPtr.Zero);
    uint me = GetCurrentThreadId();
    AttachThreadInput(me, fgThread, true);
    SetForegroundWindow(h);
    AttachThreadInput(me, fgThread, false);
  }
  /// Work area (physical pixels) of the first monitor that isn't the primary one.
  public static RECT SecondaryWork() {
    var found = new List<RECT>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RECT r, IntPtr d) => {
      var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      if (GetMonitorInfo(m, ref mi) && (mi.dwFlags & 1) == 0) found.Add(mi.rcWork);
      return true;
    }, IntPtr.Zero);
    if (found.Count == 0) throw new Exception("No second monitor found");
    return found[0];
  }
}
'@
[W]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null   # per-monitor aware: real pixels on every screen
$names = if ($Installed) { @('Nova') } else { @('electron') }
$p = Get-Process | Where-Object { $_.MainWindowTitle -eq $Title -and $_.ProcessName -in $names -and ($ProcessId -eq 0 -or $_.Id -eq $ProcessId) } | Select-Object -First 1
if (-not $p) { throw "No $($names -join '/') window titled $Title" }
$h = $p.MainWindowHandle
[W]::ShowWindow($h, 9) | Out-Null   # restore if minimized/maximized
if ($Secondary) {
  $wa = [W]::SecondaryWork()
  $ww = [int](($wa.R - $wa.L) * 0.86); $wh = [int](($wa.B - $wa.T) * 0.88)
  $x = $wa.L + [int](($wa.R - $wa.L - $ww) / 2); $y = $wa.T + [int](($wa.B - $wa.T - $wh) / 2)
  [W]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, $ww, $wh, 0x14) | Out-Null   # NOZORDER | NOACTIVATE
}
$prev = [W]::GetForegroundWindow()
[W]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13) | Out-Null   # TOPMOST, no move/size/activate
if ($Activate) { [W]::Focus($h) }
# Chromium only re-checks whether a window is covered when it moves or resizes: nudge it 1px and back, so a window
# that was covered starts painting again (otherwise the grab shows its last frame and the page stays "hidden").
$n = New-Object W+RECT
[W]::DwmGetWindowAttribute($h, 9, [ref]$n, 16) | Out-Null
[W]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, $n.R - $n.L + 1, $n.B - $n.T, 0x16) | Out-Null   # NOMOVE|NOZORDER|NOACTIVATE
[W]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, $n.R - $n.L, $n.B - $n.T, 0x16) | Out-Null
Start-Sleep -Milliseconds $WaitMs
$r = New-Object W+RECT
[W]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) | Out-Null   # DWMWA_EXTENDED_FRAME_BOUNDS
$w = $r.R - $r.L; $hgt = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $hgt
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
[W]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13) | Out-Null   # back to normal
if ($Activate -and $prev -ne [IntPtr]::Zero) { [W]::Focus($prev) }  # give focus back
"saved $w x $hgt at $($r.L),$($r.T); active=$([W]::GetForegroundWindow() -eq $h)"
