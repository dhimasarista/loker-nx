#Requires -RunAsAdministrator
<#
  Memasang loker-nx sebagai Windows service di PC lokasi.

  Satu service saja: loker-web menjalankan web, API, dan koneksi PLC
  (driver S7 atau simulator, backup malam) dalam satu proses. Koneksi ke
  PLC adalah koneksi keluar ke port 102; skrip ini tidak membuka port masuk
  untuk PLC.

  Prasyarat: Node.js 24 LTS, pnpm 12 (corepack enable), repo sudah disalin,
  apps\web\.env sudah diisi (lihat apps\web\.env.example).

  Pemakaian (PowerShell sebagai Administrator, dari root repo):
    .\deploy\windows\install.ps1
    .\deploy\windows\install.ps1 -SkipBuild     # hanya daftar ulang service
    .\deploy\windows\install.ps1 -Uninstall
#>
param(
  [switch]$SkipBuild,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$Here = $PSScriptRoot
$Root = Resolve-Path (Join-Path $Here "..\..")
$WinSwVersion = "v2.12.0"
$WinSwUrl = "https://github.com/winsw/winsw/releases/download/$WinSwVersion/WinSW-x64.exe"
# SHA256 of that release asset (18243033 bytes), taken 2026-12-07. GitHub
# publishes no digest for this release, so a mismatch means a different file.
$WinSwSha256 = "05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da"
$Services = @("loker-web")

function Invoke-Service([string]$Name, [string]$Verb) {
  $exe = Join-Path $Here "$Name.exe"
  if (Test-Path $exe) { & $exe $Verb | Out-Host }
}

if ($Uninstall) {
  foreach ($s in $Services) {
    Invoke-Service $s "stop"
    Invoke-Service $s "uninstall"
  }
  Write-Host "Service dilepas."
  exit 0
}

$envFile = Join-Path $Root "apps\web\.env"
if (-not (Test-Path $envFile)) {
  throw "apps\web\.env belum ada. Salin dari apps\web\.env.example lalu isi."
}

if (-not $SkipBuild) {
  Push-Location $Root
  try {
    pnpm install --frozen-lockfile
    pnpm nx run @loker/web:build
  } finally {
    Pop-Location
  }
}

New-Item -ItemType Directory -Force (Join-Path $Root "data\logs") | Out-Null

$winsw = Join-Path $Here "WinSW-x64.exe"
if (-not (Test-Path $winsw)) {
  Write-Host "Mengunduh WinSW $WinSwVersion ..."
  Invoke-WebRequest -Uri $WinSwUrl -OutFile $winsw
}
# Service ini berjalan dengan hak tinggi; jangan pakai binary yang berubah.
$actual = (Get-FileHash -Algorithm SHA256 $winsw).Hash.ToLowerInvariant()
if ($actual -ne $WinSwSha256) {
  Remove-Item $winsw -Force
  throw "Hash WinSW-x64.exe tidak cocok (dapat $actual). File dihapus; periksa unduhan."
}

foreach ($s in $Services) {
  Copy-Item $winsw (Join-Path $Here "$s.exe") -Force
  Invoke-Service $s "stop"
  Invoke-Service $s "uninstall"
  Invoke-Service $s "install"
  Invoke-Service $s "start"
}

Write-Host "Selesai. Cek status: Get-Service loker-*"
