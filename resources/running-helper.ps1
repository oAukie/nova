# Nova's running-apps helper. Started by src/main/activity.ts.
#
# Every few seconds it lists the full paths of running programs (read-only: a process snapshot plus each process's
# image path, the same information Task Manager shows) and prints:
#   P <path>|<path>|...      when the set changes (lowercase, sorted, no duplicates)
#   W <path>|<path>|...      when it changes: the programs among them that have a real window (screen time)
#   F <path>                 when it changes: the program whose window is in front (3.0 day timeline; empty when
#                            nothing is, e.g. the desktop or a locked screen)
#   T <0|1 x,y|x,y>          after every look: a heartbeat, and 1 while a full-screen window (a game, a video)
#                            is on top of some monitor, with each such monitor's centre in real pixels
# Programs Nova itself started (its other helpers) are left out.
# stdin: "interval <ms>" changes how often it looks (1000-60000). Exits when stdin closes.
param([int]$NovaPid = 0, [int]$IntervalMs = 3000)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class NovaProcs {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32W {
    public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID;
    public uint th32ModuleID; public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase;
    public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
  }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W e);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  static extern bool QueryFullProcessImageNameW(IntPtr h, int flags, StringBuilder buf, ref int size);
  delegate bool WindowProc(IntPtr hwnd, IntPtr lParam);
  delegate bool MonitorProc(IntPtr mon, IntPtr hdc, ref RECT rect, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorProc cb, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  /** Monitor positions in real pixels on every screen (per-monitor aware), else system-aware on old Windows. */
  public static void DpiAware() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch { }
    SetProcessDPIAware();
  }

  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, WindowProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetWindowTextLengthW(IntPtr h);

  /** pid → lowercase exe path, from the last Paths() snapshot. */
  static Dictionary<uint, string> pidPaths = new Dictionary<uint, string>();

  public static string[] Paths(int novaPid) {
    var own = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
    var set = new SortedSet<string>(StringComparer.Ordinal);
    var pids = new Dictionary<uint, string>();
    IntPtr snap = CreateToolhelp32Snapshot(0x2, 0);
    if (snap == new IntPtr(-1)) return new string[0];
    try {
      var e = new PROCESSENTRY32W(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
      if (!Process32FirstW(snap, ref e)) return new string[0];
      do {
        if (e.th32ProcessID == 0 || e.th32ProcessID == own) continue;
        if (novaPid > 0 && e.th32ParentProcessID == (uint)novaPid) continue; // Nova's own helpers
        IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID);
        if (h == IntPtr.Zero) continue;
        try {
          var sb = new StringBuilder(1024); int n = sb.Capacity;
          if (QueryFullProcessImageNameW(h, 0, sb, ref n)) {
            string p = sb.ToString(0, n).ToLowerInvariant();
            set.Add(p);
            pids[e.th32ProcessID] = p;
          }
        } finally { CloseHandle(h); }
      } while (Process32NextW(snap, ref e));
    } finally { CloseHandle(snap); }
    pidPaths = pids;
    var arr = new string[set.Count]; set.CopyTo(arr); return arr;
  }

  // Programs that have a real window: visible (minimized counts), titled, not cloaked, not a tool window. Apps
  // that only sit in the tray don't. Store apps' windows belong to ApplicationFrameHost, so the app is found
  // through the frame's child window. Uses the pids from the last Paths() call.
  public static string[] Windowed() {
    var set = new SortedSet<string>(StringComparer.Ordinal);
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || GetWindowTextLengthW(h) == 0) return true;
      if ((GetWindowLongW(h, -20) & 0x80) != 0) return true; // WS_EX_TOOLWINDOW
      int cloaked;
      // Minimized Store apps are cloaked too, so only skip cloaked windows that aren't minimized.
      if (!IsIconic(h) && DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      string p;
      if (!pidPaths.TryGetValue(pid, out p)) return true;
      if (p.EndsWith("\\applicationframehost.exe")) {
        uint host = pid; string inner = null;
        EnumChildWindows(h, (c, l2) => {
          uint cp; GetWindowThreadProcessId(c, out cp);
          string cpath;
          if (cp != host && pidPaths.TryGetValue(cp, out cpath)) { inner = cpath; return false; }
          return true;
        }, IntPtr.Zero);
        if (inner != null) set.Add(inner);
        return true;
      }
      set.Add(p);
      return true;
    }, IntPtr.Zero);
    var arr = new string[set.Count]; set.CopyTo(arr); return arr;
  }

  // The program whose window is in front (read-only GetForegroundWindow), as a path from the last Paths() snapshot.
  // A Store app's frame (ApplicationFrameHost) is resolved to the app inside it. "" for none or an unknown process.
  public static string Foreground() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "";
    uint pid; GetWindowThreadProcessId(h, out pid);
    string p;
    if (!pidPaths.TryGetValue(pid, out p)) return "";
    if (p.EndsWith("\\applicationframehost.exe")) {
      uint host = pid; string inner = null;
      EnumChildWindows(h, (c, l2) => {
        uint cp; GetWindowThreadProcessId(c, out cp);
        string cpath;
        if (cp != host && pidPaths.TryGetValue(cp, out cpath)) { inner = cpath; return false; }
        return true;
      }, IntPtr.Zero);
      return inner ?? "";
    }
    return p;
  }

  // Which monitors have a full-screen window on top (a game, a full-screen video): walking the windows from the
  // top down, the first real window on each monitor decides it. It counts as full screen when it covers the whole
  // monitor and isn't simply maximized. Skipped: hidden/minimized/cloaked windows, tool windows and click-through
  // overlays (Steam, Discord, GPU overlays), small always-on-top windows (picture-in-picture), the desktop and
  // taskbars, and Nova's own windows. Returns "0", or "1 x,y|x,y" with each such monitor's centre (real pixels).
  public static string FullScreen(int novaPid) {
    var mons = new List<RECT>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RECT r, IntPtr d) => { mons.Add(r); return true; }, IntPtr.Zero);
    var decided = new bool[mons.Count];
    int left = mons.Count;
    var covered = new List<string>();
    var cls = new StringBuilder(64);
    EnumWindows((h, l) => {
      if (left == 0) return false;
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLongW(h, -20);
      if ((ex & 0x80) != 0 || (ex & 0x20) != 0) return true; // WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (novaPid > 0 && pid == (uint)novaPid) return true;
      cls.Clear(); GetClassNameW(h, cls, 64);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      RECT r;
      if (!GetWindowRect(h, out r) || r.Right <= r.Left || r.Bottom <= r.Top) return true;
      bool topmost = (ex & 0x8) != 0;
      for (int i = 0; i < mons.Count; i++) {
        if (decided[i]) continue;
        RECT m = mons[i];
        if (r.Left >= m.Right || r.Right <= m.Left || r.Top >= m.Bottom || r.Bottom <= m.Top) continue;
        bool full = !IsZoomed(h) && r.Left <= m.Left && r.Top <= m.Top && r.Right >= m.Right && r.Bottom >= m.Bottom;
        if (topmost && !full) continue; // a small always-on-top window doesn't decide anything
        decided[i] = true; left--;
        if (full) covered.Add(((m.Left + m.Right) / 2) + "," + ((m.Top + m.Bottom) / 2));
      }
      return true;
    }, IntPtr.Zero);
    return covered.Count > 0 ? "1 " + string.Join("|", covered.ToArray()) : "0";
  }
}
'@

[NovaProcs]::DpiAware() # window and monitor positions in real pixels

function Write-Line($line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

# A StreamReader over raw stdin (not [Console]::In, whose ReadLineAsync blocks on .NET Framework).
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$last = $null
$lastW = $null
$lastF = $null
$nextPoll = [DateTime]::MinValue
while ($true) {
  if ($pending.IsCompleted) {
    if ($pending.IsFaulted -or $null -eq $pending.Result) { break } # Nova closed the pipe
    $cmd = [string]$pending.Result
    if ($cmd -match '^interval (\d+)$') {
      $IntervalMs = [Math]::Max(1000, [Math]::Min(60000, [int]$Matches[1]))
    }
    $pending = $stdin.ReadLineAsync()
    $nextPoll = [DateTime]::MinValue # any line: look again now
  }
  if ((Get-Date) -ge $nextPoll) {
    try {
      $line = 'P ' + ([NovaProcs]::Paths($NovaPid) -join '|')
      if ($line -ne $last) { Write-Line $line; $last = $line }
      $wline = 'W ' + ([NovaProcs]::Windowed() -join '|')
      if ($wline -ne $lastW) { Write-Line $wline; $lastW = $wline }
      $fline = 'F ' + [NovaProcs]::Foreground()
      if ($fline -ne $lastF) { Write-Line $fline; $lastF = $fline }
      Write-Line ('T ' + [NovaProcs]::FullScreen($NovaPid))
    } catch { }
    $nextPoll = (Get-Date).AddMilliseconds($IntervalMs)
  }
  Start-Sleep -Milliseconds 200
}
