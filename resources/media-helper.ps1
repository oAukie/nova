# Nova's now-playing helper. Started by src/main/media.ts while the now-playing bar is visible.
#
# Reads Windows' media sessions (the same source as the volume flyout's media controls) once a second and
# prints one JSON line to stdout whenever what's playing changes. Album art is included (base64) only once
# per track. Reads commands from stdin, one per line:
#   toggle | next | prev | shuffle | repeat | seek <ms> | only <any|spotify>
# Exits when stdin closes, so it never outlives Nova. Read-only apart from those playback commands.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
function Await($op, [Type]$type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { throw 'timed out' }
  $task.Result
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
$ManagerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$StreamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]
$RepeatType = [Windows.Media.MediaPlaybackAutoRepeatMode]
$MaxArt = 1MB

$lastLine = ''
$lastTrack = ''
$only = 'any'

# The session to show: one that's playing, else the one Windows considers current, else any.
# A fresh manager each poll (~15 ms): a kept one never sees sessions that start later, because nothing in
# this process pumps the events that would update it.
function Get-Session {
  $m = Await ($ManagerType::RequestAsync()) $ManagerType
  $all = @($m.GetSessions())
  if ($script:only -eq 'spotify') { $all = @($all | Where-Object { "$($_.SourceAppUserModelId)" -match 'spotify' }) }
  if ($all.Count -eq 0) { return $null }
  $playing = $all | Where-Object { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' } | Select-Object -First 1
  if ($playing) { return $playing }
  $current = $m.GetCurrentSession()
  if ($current -and ($all | Where-Object { $_.SourceAppUserModelId -eq $current.SourceAppUserModelId })) { return $current }
  $all[0]
}

# PowerShell sees the thumbnail stream as a bare COM object (no members), so go through reflection with the
# WinRT interface types, which lets the runtime cast it.
$AsStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@([Windows.Storage.Streams.IInputStream]))
$ContentTypeProp = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType')

function Read-Art($props) {
  if (-not $props.Thumbnail) { return $null }
  try {
    $stream = Await ($props.Thumbnail.OpenReadAsync()) $StreamType
    $net = $AsStreamForRead.Invoke($null, @($stream))
    $ms = New-Object System.IO.MemoryStream
    $net.CopyTo($ms)
    $net.Dispose()
    if ($ms.Length -eq 0 -or $ms.Length -gt $MaxArt) { return $null }
    $type = try { $ContentTypeProp.GetValue($stream) } catch { '' }
    if ($type -notmatch '^image/[\w.+-]+$') { $type = 'image/png' }
    "data:$type;base64," + [Convert]::ToBase64String($ms.ToArray())
  } catch { $null }
}

$artTries = 0
$hasArt = $false

function Write-Line($line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

function Send-State {
  $session = Get-Session
  if (-not $session) {
    $script:lastTrack = ''
    if ($script:lastLine -ne 'none') { Write-Line '{"none":true}'; $script:lastLine = 'none' }
    return
  }
  $props = Await ($session.TryGetMediaPropertiesAsync()) $PropsType
  $info = $session.GetPlaybackInfo()
  $ctl = $info.Controls
  $time = $session.GetTimelineProperties()
  $duration = [Math]::Max(0, ($time.EndTime - $time.StartTime).TotalMilliseconds)
  $state = [ordered]@{
    appId      = "$($session.SourceAppUserModelId)"
    title      = "$($props.Title)"
    artist     = if ($props.Artist) { "$($props.Artist)" } else { "$($props.AlbumArtist)" }
    playing    = "$($info.PlaybackStatus)" -eq 'Playing'
    canToggle  = [bool]($ctl.IsPlayPauseToggleEnabled -or $ctl.IsPlayEnabled -or $ctl.IsPauseEnabled)
    canPrev    = [bool]$ctl.IsPreviousEnabled
    canNext    = [bool]$ctl.IsNextEnabled
    durationMs = [long]$duration
    positionMs = [long][Math]::Max(0, ($time.Position - $time.StartTime).TotalMilliseconds)
    positionAt = $time.LastUpdatedTime.ToUnixTimeMilliseconds()
    canSeek    = [bool]($ctl.IsPlaybackPositionEnabled -and $duration -gt 0)
    shuffle    = if ($ctl.IsShuffleEnabled) { [bool]$info.IsShuffleActive } else { $null }
    repeat     = if ($ctl.IsRepeatEnabled) { "$($info.AutoRepeatMode)".ToLower() } else { $null }
  }
  if ($state.repeat -eq '') { $state.repeat = 'none' }
  $line = $state | ConvertTo-Json -Compress
  $track = "$($state.appId)|$($state.title)|$($state.artist)"
  if ($track -ne $script:lastTrack) {
    $script:lastTrack = $track
    $script:artTries = 0
    $script:hasArt = $false
  }
  # Art is sent once per track. Apps often fill in the thumbnail a moment after the title, so try a few times.
  if (-not $script:hasArt -and $script:artTries -lt 3 -and $state.title) {
    $script:artTries++
    $art = Read-Art $props
    if ($art) {
      $script:hasArt = $true
      $state['art'] = $art
      Write-Line ($state | ConvertTo-Json -Compress)
      $script:lastLine = $line
      return
    }
  }
  if ($line -ne $script:lastLine) {
    Write-Line $line
    $script:lastLine = $line
  }
}

function Send-MediaCommand([string]$line) {
  $parts = $line.Trim() -split '\s+', 2
  $cmd = $parts[0]
  if ($cmd -eq 'only') {
    $script:only = if ($parts[1] -eq 'spotify') { 'spotify' } else { 'any' }
    $script:lastLine = ''
    return
  }
  $session = Get-Session
  if (-not $session) { return }
  $info = $session.GetPlaybackInfo()
  $op = switch ($cmd) {
    'toggle' { $session.TryTogglePlayPauseAsync() }
    'next' { $session.TrySkipNextAsync() }
    'prev' { $session.TrySkipPreviousAsync() }
    'shuffle' { $session.TryChangeShuffleActiveAsync(-not [bool]$info.IsShuffleActive) }
    'repeat' {
      # Off → whole list → this track → off (the order Spotify uses).
      $next = switch ("$($info.AutoRepeatMode)") { 'List' { 'Track' } 'Track' { 'None' } default { 'List' } }
      $session.TryChangeAutoRepeatModeAsync([Enum]::Parse($RepeatType, $next))
    }
    'seek' {
      $ms = 0L
      if ([long]::TryParse($parts[1], [ref]$ms) -and $ms -ge 0) {
        $start = $session.GetTimelineProperties().StartTime.Ticks
        $session.TryChangePlaybackPositionAsync($start + $ms * 10000)
      }
    }
    default { $null }
  }
  if ($op) { $null = Await $op ([bool]) }
}

# [Console]::In.ReadLineAsync() blocks on .NET Framework; a StreamReader over the raw stdin stream doesn't.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$nextPoll = [DateTime]::MinValue
while ($true) {
  if ($pending.IsCompleted) {
    $cmd = if ($pending.IsFaulted) { $null } else { $pending.Result }
    if ($null -eq $cmd) { break } # Nova closed the pipe
    try { Send-MediaCommand $cmd } catch { }
    $pending = $stdin.ReadLineAsync()
    $nextPoll = (Get-Date).AddMilliseconds(250) # let the app react, then report the new state
  }
  if ((Get-Date) -ge $nextPoll) {
    try { Send-State } catch { }
    $nextPoll = (Get-Date).AddSeconds(1)
  }
  Start-Sleep -Milliseconds 100
}
