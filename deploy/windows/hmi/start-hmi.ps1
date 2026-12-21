<#
.SYNOPSIS
  Starts the Loker HMI after the server answers, and keeps it running forever.

.DESCRIPTION
  Run at logon of the kiosk user (scheduled task 'Loker HMI', install-kiosk.ps1).
    1. waits until http://127.0.0.1:<port>/api/hmi/lockers answers 200, at most
       -WaitSeconds (then starts the HMI anyway: it shows "Offline, mencoba lagi"
       and recovers by itself when the server comes up),
    2. starts LokerHmi.exe (one instance; the app also has a mutex),
    3. watchdog: when the HMI exits or crashes it is started again after a few
       seconds, forever. The window is pushed to the front every -FrontSeconds.

  Maintenance: create the file given by -MaintenanceFile (default
  C:\loker-app\hmi\maintenance.flag). While it exists the watchdog does not start
  the HMI. Delete the file and the HMI is back within seconds.

  Test switches: -WaitOnly (only the health wait, exit 0/1), -DryRun (print what
  would run), -Once (one launch, no relaunch loop).
#>
[CmdletBinding()]
param(
    [string]$Root = 'C:\loker-app',
    [string]$HmiPath = '',
    [string]$HmiArgs = '--kiosk --hide-cursor',
    [int]$Port = 0,
    [int]$WaitSeconds = 180,
    [int]$RestartDelaySeconds = 5,
    [int]$FrontSeconds = 30,
    [string]$MaintenanceFile = '',
    [switch]$WaitOnly,
    [switch]$DryRun,
    [switch]$Once
)

$ErrorActionPreference = 'Continue'
if (-not $HmiPath) { $HmiPath = Join-Path $Root 'hmi\LokerHmi.exe' }
if (-not $MaintenanceFile) { $MaintenanceFile = Join-Path $Root 'hmi\maintenance.flag' }
$LogDir = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'hmi-watchdog.log'
$Front = Join-Path $PSScriptRoot 'bring-to-front.ps1'
$ProcName = [System.IO.Path]::GetFileNameWithoutExtension($HmiPath)

function Write-HmiLog([string]$Message) {
    Write-Host $Message
    try {
        New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) { Move-Item -Force $LogFile "$LogFile.old" }
        Add-Content -Path $LogFile -Value ("{0} {1}" -f (Get-Date -Format 's'), $Message)
    } catch { }
}

# Port: -Port, else PORT in shared\.env (only read, never executed), else 3000.
function Get-ServerPort {
    if ($Port -gt 0) { return $Port }
    $envFile = Join-Path $Root 'shared\.env'
    if (Test-Path $envFile) {
        $line = Get-Content $envFile | Where-Object { $_ -match '^PORT=\d+\s*$' } | Select-Object -Last 1
        if ($line) { return [int](($line -replace '^PORT=', '').Trim()) }
    }
    return 3000
}

function Test-ServerUp([int]$ServerPort) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "http://127.0.0.1:$ServerPort/api/hmi/lockers"
        return ($r.StatusCode -eq 200)
    } catch { return $false }
}

function Wait-ServerUp([int]$ServerPort, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    $tries = 0
    while ((Get-Date) -lt $deadline) {
        $tries++
        if (Test-ServerUp $ServerPort) { Write-HmiLog "server answers on port $ServerPort (try $tries)"; return $true }
        if ($tries -eq 1 -or $tries % 10 -eq 0) { Write-HmiLog "menunggu server on port $ServerPort (try $tries)" }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Get-HmiProcess {
    $sid = (Get-Process -Id $PID).SessionId
    return Get-Process -Name $ProcName -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $sid } | Select-Object -First 1
}

function Push-ToFront {
    if (Test-Path $Front) { try { & $Front -ProcessName $ProcName | Out-Null } catch { } }
}

$serverPort = Get-ServerPort
if ($WaitOnly) {
    if (Wait-ServerUp $serverPort $WaitSeconds) { exit 0 } else { exit 1 }
}
if ($DryRun) {
    Write-HmiLog "[dry-run] would wait up to ${WaitSeconds}s for http://127.0.0.1:$serverPort/api/hmi/lockers"
    Write-HmiLog "[dry-run] would start: `"$HmiPath`" $HmiArgs (exists: $(Test-Path $HmiPath))"
    Write-HmiLog "[dry-run] watchdog: relaunch after ${RestartDelaySeconds}s, front every ${FrontSeconds}s, maintenance file $MaintenanceFile"
    exit 0
}
if (-not (Test-Path $HmiPath)) {
    Write-HmiLog "ERROR: $HmiPath not found. Copy LokerHmi.exe and hmi.ini there (see docs/deploy-windows-kiosk.md)."
    exit 2
}

if (-not (Wait-ServerUp $serverPort $WaitSeconds)) {
    Write-HmiLog "server did not answer in ${WaitSeconds}s, starting the HMI anyway (it shows Offline and keeps retrying)"
}

while ($true) {
    if (Test-Path $MaintenanceFile) {
        Start-Sleep -Seconds 5
        continue
    }
    $p = Get-HmiProcess
    $startedAt = Get-Date
    if (-not $p) {
        $workDir = Split-Path $HmiPath
        if ($HmiArgs) { $p = Start-Process -FilePath $HmiPath -ArgumentList $HmiArgs -WorkingDirectory $workDir -PassThru }
        else { $p = Start-Process -FilePath $HmiPath -WorkingDirectory $workDir -PassThru }
        Write-HmiLog "HMI started (pid $($p.Id))"
    } else {
        Write-HmiLog "HMI already running (pid $($p.Id)), watching it"
    }
    Start-Sleep -Seconds 3
    while (-not $p.HasExited -and -not (Test-Path $MaintenanceFile)) {
        Push-ToFront
        [void]$p.WaitForExit($FrontSeconds * 1000)
    }
    if ($p.HasExited) {
        $lived = [int]((Get-Date) - $startedAt).TotalSeconds
        Write-HmiLog "HMI exited (code $($p.ExitCode)) after ${lived}s"
        if ($Once) { exit 0 }
        # A crash loop slows down a little instead of spinning.
        $wait = $RestartDelaySeconds
        if ($lived -lt 10) { $wait = [Math]::Max($wait, 15) }
        Start-Sleep -Seconds $wait
    } else {
        Write-HmiLog 'maintenance flag present: leaving the HMI as it is'
        if ($Once) { exit 0 }
    }
}
