# Nova file search (3.0). Reads Windows' own search index (Windows Search's SYSTEMINDEX over OLE DB), read-only:
# file names under one folder (the user's), never file contents. Started by src/main/fileSearch.ts on the first
# search and stopped when idle.
#   first line  {"ready":true} | {"ready":false,"error":"..."}  (Windows Search off / not installed)
#   stdin       q <id> <text>
#   stdout      {"id":<id>,"hits":[{"p":"<path>","n":"<name>","m":<epoch ms>,"d":<is folder>}]} | {"id":<id>,"error":"..."}
# Exits when stdin closes.
param([string]$Root)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Q([string]$s) { ($s | ConvertTo-Json -Compress) }
function Say([string]$line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

if (-not $Root -or -not (Test-Path -LiteralPath $Root -PathType Container)) {
  Say '{"ready":false,"error":"no folder"}'
  exit 1
}

$conn = $null
try {
  $conn = New-Object System.Data.OleDb.OleDbConnection "Provider=Search.CollatorDSO;Extended Properties='Application=Windows';"
  $conn.Open()
} catch {
  Say ('{"ready":false,"error":' + (Q $_.Exception.Message) + '}')
  exit 1
}
Say '{"ready":true}'

$scope = 'file:' + ($Root -replace "'", "''")
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

function Find-Files([string]$text) {
  # Words of letters, digits, _ - . only (nothing that could change the query), at most 5.
  $words = @($text -split '\s+' | ForEach-Object { ($_ -replace '[^\p{L}\p{N}_.\-]', '') } | Where-Object { $_.Length -gt 0 } |
      ForEach-Object { if ($_.Length -gt 40) { $_.Substring(0, 40) } else { $_ } } | Select-Object -First 5)
  if ($words.Count -eq 0) { return @() }
  $conds = ($words | ForEach-Object { "CONTAINS(System.FileName, '""$_*""')" }) -join ' AND '
  $sql = "SELECT TOP 60 System.ItemPathDisplay, System.FileName, System.DateModified, System.ItemType, System.FileAttributes " +
    "FROM SYSTEMINDEX WHERE SCOPE='$scope' AND $conds ORDER BY System.DateModified DESC"
  $cmd = $conn.CreateCommand()
  $cmd.CommandText = $sql
  $cmd.CommandTimeout = 5
  $reader = $cmd.ExecuteReader()
  $hits = New-Object System.Collections.Generic.List[string]
  try {
    while ($reader.Read() -and $hits.Count -lt 20) {
      $path = [string]$reader.GetValue(0)
      $name = [string]$reader.GetValue(1)
      if (-not $path -or -not $name) { continue }
      # Hidden or system files, dot-files, Office lock files, app data and package folders aren't what you're after.
      $attr = 0
      if (-not $reader.IsDBNull(4)) { $attr = [int64]$reader.GetValue(4) }
      if (($attr -band 6) -ne 0) { continue }
      if ($name.StartsWith('.') -or $name.StartsWith('~$')) { continue }
      if ($path -match '\\(AppData|node_modules|\.[^\\]+)\\') { continue }
      $ms = 0
      if (-not $reader.IsDBNull(2)) {
        $dt = [DateTime]::SpecifyKind([DateTime]$reader.GetValue(2), [DateTimeKind]::Utc)
        $ms = [int64]($dt - $epoch).TotalMilliseconds
      }
      $isDir = (-not $reader.IsDBNull(3)) -and ([string]$reader.GetValue(3) -eq 'Directory')
      $hits.Add('{"p":' + (Q $path) + ',"n":' + (Q $name) + ',"m":' + $ms + ',"d":' + $(if ($isDir) { 'true' } else { 'false' }) + '}')
    }
  } finally {
    $reader.Close()
  }
  return $hits.ToArray()
}

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
while ($true) {
  $line = $stdin.ReadLine()
  if ($null -eq $line) { break }
  $m = [regex]::Match($line, '^q (\d{1,9}) (.{1,100})$')
  if (-not $m.Success) { continue }
  $id = $m.Groups[1].Value
  try {
    $hits = @(Find-Files $m.Groups[2].Value)
    Say ('{"id":' + $id + ',"hits":[' + ($hits -join ',') + ']}')
  } catch {
    Say ('{"id":' + $id + ',"error":' + (Q $_.Exception.Message) + '}')
  }
}
$conn.Close()
