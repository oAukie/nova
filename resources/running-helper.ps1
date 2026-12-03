# Nova's running-apps helper. Started by src/main/running.ts while Nova is visible.
#
# Every 3 seconds it lists the full paths of running programs (read-only: a process snapshot plus each process's
# image path, the same information Task Manager shows) and prints one line when the set changes:
#   P <path>|<path>|...      (lowercase, sorted, no duplicates)
# Programs Nova itself started (its other helpers) are left out. Exits when stdin closes.
param([int]$NovaPid = 0)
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

  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

  public static string[] Paths(int novaPid) {
    var own = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
    var set = new SortedSet<string>(StringComparer.Ordinal);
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
          if (QueryFullProcessImageNameW(h, 0, sb, ref n)) set.Add(sb.ToString(0, n).ToLowerInvariant());
        } finally { CloseHandle(h); }
      } while (Process32NextW(snap, ref e));
    } finally { CloseHandle(snap); }
    var arr = new string[set.Count]; set.CopyTo(arr); return arr;
  }
}
'@

function Write-Line($line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

# A StreamReader over raw stdin (not [Console]::In, whose ReadLineAsync blocks on .NET Framework).
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$last = $null
$nextPoll = [DateTime]::MinValue
while ($true) {
  if ($pending.IsCompleted) {
    if ($pending.IsFaulted -or $null -eq $pending.Result) { break } # Nova closed the pipe
    $pending = $stdin.ReadLineAsync() # no commands; any line just wakes us up
    $nextPoll = [DateTime]::MinValue
  }
  if ((Get-Date) -ge $nextPoll) {
    try {
      $line = 'P ' + ([NovaProcs]::Paths($NovaPid) -join '|')
      if ($line -ne $last) { Write-Line $line; $last = $line }
    } catch { }
    $nextPoll = (Get-Date).AddSeconds(3)
  }
  Start-Sleep -Milliseconds 200
}
