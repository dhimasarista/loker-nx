#Requires -RunAsAdministrator
<#
  Memasang loker-nx sebagai Windows service di PC lokasi.

  Prasyarat: Node.js 24 LTS, pnpm 12 (corepack enable), repo sudah disalin,
  apps\web\.env dan apps\gateway\.env sudah diisi (lihat .env.example).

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
$Services = @("loker-gateway", "loker-web")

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

foreach ($app in @("web", "gateway")) {
  $envFile = Join-Path $Root "apps\$app\.env"
  if (-not (Test-Path $envFile)) {
    throw "apps\$app\.env belum ada. Salin dari apps\$app\.env.example lalu isi."
  }
}

if (-not $SkipBuild) {
  Push-Location $Root
  try {
    pnpm install --frozen-lockfile
    pnpm nx run-many -t build -p @loker/web @loker/gateway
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

foreach ($s in $Services) {
  Copy-Item $winsw (Join-Path $Here "$s.exe") -Force
  Invoke-Service $s "stop"
  Invoke-Service $s "uninstall"
  Invoke-Service $s "install"
  Invoke-Service $s "start"
}

Write-Host "Selesai. Cek status: Get-Service loker-*"
