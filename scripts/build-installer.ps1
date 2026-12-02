# Builds the Windows installer: dist\Nova-Setup-<version>.exe + .blockmap + latest.yml   (run via: npm run build:win)
#
# Why the detour: NSIS (the installer compiler) can't open files whose full path is longer than 260
# characters, which bit when the project lived in a deep folder. Packaging from a short temporary copy
# (%TEMP%\nova-build) avoids that anywhere, and keeps the ~370 MB win-unpacked folder out of OneDrive.
# Only the finished files are copied back. The temporary copy is deleted afterwards.
# Nothing outside this project and that temp folder is touched, and nothing is published.
param([switch]$KeepTemp)
$ErrorActionPreference = 'Stop'

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  # Shells started by tools may not have Node on PATH yet; this only affects this process.
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
if (-not $env:TEMP) { throw 'TEMP is not set' }

$root = Split-Path $PSScriptRoot -Parent
$tmp = Join-Path $env:TEMP 'nova-build'

Push-Location $root
try {
  Write-Host '==> Compiling (type-check + electron-vite build)'
  npm run build
  if ($LASTEXITCODE) { throw 'npm run build failed' }

  Write-Host "==> Copying the project to $tmp (short path for NSIS)"
  # Exclude only this project's own top-level folders (full paths: a bare "src" would also skip node_modules\*\src).
  robocopy $root $tmp /MIR /XD (Join-Path $root '.git') (Join-Path $root 'dist') (Join-Path $root 'src') (Join-Path $root 'docs') /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed with code $LASTEXITCODE" }

  Write-Host '==> Packaging with electron-builder'
  Push-Location $tmp
  try {
    $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false' # unsigned build; don't look for a code-signing certificate
    npx electron-builder --win --publish never
    if ($LASTEXITCODE) { throw 'electron-builder failed' }
  } finally {
    Pop-Location
  }

  $dist = Join-Path $root 'dist'
  New-Item -ItemType Directory -Force -Path $dist | Out-Null
  $built = @('*.exe', '*.exe.blockmap', 'latest.yml') | ForEach-Object { Get-ChildItem (Join-Path $tmp 'dist') -Filter $_ }
  $built | Copy-Item -Destination $dist -Force
  Write-Host '==> Done'
  $built | ForEach-Object { '{0}  ({1:N1} MB)' -f (Join-Path $dist $_.Name), ($_.Length / 1MB) }
} finally {
  Pop-Location
  if (-not $KeepTemp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
