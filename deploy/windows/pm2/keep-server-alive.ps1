<#
.SYNOPSIS
  Keeps the loker-web pm2 app alive from system startup. Runs forever.

.DESCRIPTION
  Started by the scheduled task 'Loker Server' (install-kiosk.ps1) at system
  startup, no logon needed. It never exits on its own:
    1. waits a little after boot,
    2. when the app is not online in pm2 it runs `pm2 resurrect` (the list saved
       by `pm2 save`), and if that did not bring the app up it starts the
       ecosystem file of the `current` release,
    3. checks again every -CheckSeconds and repeats forever.
  pm2 itself restarts the app after a crash; this loop covers the cases pm2
  cannot: the pm2 daemon is gone, the saved list is empty, the machine just booted.

  Task Scheduler kills the pm2 daemon with this script when the task stops, and
  starts the task again (restart on failure), which brings everything back.
#>
[CmdletBinding()]
param(
    [string]$Root = 'C:\loker-app',
    [string]$Pm2Cmd = '',
    [string]$Pm2Home = '',
    [string]$AppName = 'loker-web',
    [int]$BootDelaySeconds = 15,
    [int]$CheckSeconds = 30,
    [switch]$Once
)

$ErrorActionPreference = 'Continue'
$LogDir = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'keep-server-alive.log'

function Write-KaLog([string]$Message) {
    try {
        New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
            Move-Item -Force $LogFile "$LogFile.old"
        }
        Add-Content -Path $LogFile -Value ("{0} {1}" -f (Get-Date -Format 's'), $Message)
    } catch { }
}

if (-not $Pm2Cmd) {
    $c = Get-Command pm2 -ErrorAction SilentlyContinue
    if ($c) { $Pm2Cmd = $c.Source }
}
if (-not $Pm2Cmd -or -not (Test-Path $Pm2Cmd)) {
    Write-KaLog "pm2 not found (Pm2Cmd='$Pm2Cmd'), exiting so the task restarts and tries again"
    exit 1
}
if ($Pm2Home) { $env:PM2_HOME = $Pm2Home }
# node must be on PATH for pm2.cmd (a task without a profile may lack the npm folder).
$env:Path = "$(Split-Path $Pm2Cmd);$env:Path"

function Test-AppOnline {
    try {
        $json = & $Pm2Cmd jlist 2>$null | Out-String
        $start = $json.IndexOf('[')
        if ($start -lt 0) { return $false }
        $list = $json.Substring($start) | ConvertFrom-Json
        foreach ($p in @($list)) {
            if ($p.name -eq $AppName -and $p.pm2_env.status -eq 'online') { return $true }
        }
    } catch { }
    return $false
}

function Start-App {
    Write-KaLog "'$AppName' is not online: pm2 resurrect"
    & $Pm2Cmd resurrect 2>&1 | Out-Null
    Start-Sleep -Seconds 10
    if (Test-AppOnline) { Write-KaLog 'resurrect worked'; return }
    $eco = Join-Path $Root 'current\deploy\pm2\ecosystem.config.cjs'
    if (-not (Test-Path $eco)) { Write-KaLog "no ecosystem file at $eco, will retry"; return }
    Write-KaLog 'resurrect did not bring it up: pm2 startOrReload of the current release'
    $env:LOKER_ROOT = $Root
    $env:LOKER_ENV_FILE = ((Join-Path $Root 'shared\.env') -replace '\\', '/')
    & $Pm2Cmd startOrReload $eco --update-env 2>&1 | Out-Null
    & $Pm2Cmd save 2>&1 | Out-Null
}

Write-KaLog "started (root=$Root, pm2=$Pm2Cmd, PM2_HOME=$env:PM2_HOME)"
if (-not $Once) { Start-Sleep -Seconds $BootDelaySeconds }
while ($true) {
    if (-not (Test-AppOnline)) { Start-App }
    if ($Once) { if (Test-AppOnline) { exit 0 } else { exit 1 } }
    Start-Sleep -Seconds $CheckSeconds
}
