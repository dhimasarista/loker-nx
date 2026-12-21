<#
.SYNOPSIS
  Optional host tuning for the loker-nx kiosk PC (Windows 10/11). Dry run by default.

.DESCRIPTION
  optimize-host.ps1                 show what would change (nothing is changed)
  optimize-host.ps1 -Apply          make the changes (PowerShell as administrator)
  optimize-host.ps1 -Revert         show what undoing them would do
  optimize-host.ps1 -Revert -Apply  undo them

  Steps (each one is reversible, see docs/performance.md for the expected gain
  and the trade-off):
    1. Defender: exclude LOKER_ROOT and the node/pm2 processes from real-time scanning
    2. Search:   mark LOKER_ROOT as "not content indexed"
    3. Power:    switch to the High performance plan (the old plan is remembered)
    4. Logs:     install pm2-logrotate with a size cap
    5. Report:   startup apps, memory top 10 and automatic services. Report only,
                 nothing is disabled.

  Nothing here is applied by deploy.ps1 or first-run.ps1. Run it by hand.
  Optional environment: LOKER_ROOT (default C:\loker-app).
#>
[CmdletBinding()]
param(
    [switch]$Apply,
    [switch]$Revert
)

$ErrorActionPreference = 'Stop'
$Root = if ($env:LOKER_ROOT) { $env:LOKER_ROOT } else { 'C:\loker-app' }
$StateDir = Join-Path $Root 'shared'
$PowerState = Join-Path $StateDir 'power-plan-before.txt'
$HighPerformance = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
$Processes = @('node.exe')
$LogMax = '10M'
$LogKeep = '7'

function Write-Step([string]$Text) { Write-Host "[host] $Text" -ForegroundColor Cyan }
function Write-Skip([string]$Text) { Write-Host "[host] skip: $Text" -ForegroundColor Yellow }

function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Runs $Action only with -Apply; otherwise prints $Plan.
function Invoke-Step([string]$Plan, [scriptblock]$Action) {
    if (-not $Apply) { Write-Host "  would: $Plan"; return }
    Write-Host "  doing: $Plan"
    & $Action
}

if ($Apply -and -not (Test-Admin)) {
    Write-Host '[host] ERROR: -Apply needs PowerShell as administrator.' -ForegroundColor Red
    exit 1
}
$mode = if ($Revert) { 'REVERT' } else { 'APPLY' }
Write-Host "[host] mode: $mode, $(if ($Apply) { 'changes ARE made' } else { 'dry run, nothing is changed (add -Apply)' })"
Write-Host "[host] root: $Root"

# ---- 1. Defender ------------------------------------------------------------
Write-Step '1. Defender exclusions (path and node.exe)'
if (-not (Get-Command Add-MpPreference -ErrorAction SilentlyContinue)) {
    Write-Skip 'Defender cmdlets not available (another antivirus?)'
} elseif ($Revert) {
    Invoke-Step "remove exclusion path $Root and process $($Processes -join ', ')" {
        Remove-MpPreference -ExclusionPath $Root
        foreach ($p in $Processes) { Remove-MpPreference -ExclusionProcess $p }
    }
} else {
    Invoke-Step "add exclusion path $Root and process $($Processes -join ', ')" {
        Add-MpPreference -ExclusionPath $Root
        foreach ($p in $Processes) { Add-MpPreference -ExclusionProcess $p }
    }
    Write-Host '  trade-off: files under the root and anything node.exe opens are no longer scanned in real time.'
}

# ---- 2. Search indexing ------------------------------------------------------
Write-Step '2. Windows Search: do not index the app folder'
if (-not (Test-Path $Root)) {
    Write-Skip "$Root does not exist"
} elseif ($Revert) {
    Invoke-Step "attrib -I on $Root (indexing allowed again)" { & attrib -I "$Root" /S /D | Out-Null }
} else {
    Invoke-Step "attrib +I on $Root (not content indexed)" { & attrib +I "$Root" /S /D | Out-Null }
}

# ---- 3. Power plan -----------------------------------------------------------
Write-Step '3. Power plan: High performance'
$active = (& powercfg /getactivescheme) -join ' '
Write-Host "  now: $active"
if ($Revert) {
    if (Test-Path $PowerState) {
        $old = (Get-Content $PowerState -Raw).Trim()
        Invoke-Step "powercfg /setactive $old" { & powercfg /setactive $old }
    } else { Write-Skip "no saved plan at $PowerState" }
} elseif ($active -match $HighPerformance) {
    Write-Skip 'already on High performance'
} elseif (-not ((& powercfg /list) -match $HighPerformance)) {
    Write-Skip 'this PC has no High performance plan'
} else {
    Invoke-Step "save the current plan to $PowerState, then powercfg /setactive $HighPerformance" {
        $guid = [regex]::Match($active, '[0-9a-fA-F-]{36}').Value
        New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
        Set-Content -Path $PowerState -Value $guid
        & powercfg /setactive $HighPerformance
    }
    Write-Host '  trade-off: the CPU stays at full clock, a little more heat and power.'
}

# ---- 4. pm2 log size cap -----------------------------------------------------
Write-Step "4. pm2-logrotate (max $LogMax per file, keep $LogKeep)"
if (-not (Get-Command pm2 -ErrorAction SilentlyContinue)) {
    Write-Skip 'pm2 not found'
} elseif ($Revert) {
    Invoke-Step 'pm2 uninstall pm2-logrotate' { & pm2 uninstall pm2-logrotate | Out-Null }
} else {
    Invoke-Step "pm2 install pm2-logrotate; max_size=$LogMax retain=$LogKeep compress=true (needs internet once)" {
        & pm2 install pm2-logrotate | Out-Null
        & pm2 set pm2-logrotate:max_size $LogMax | Out-Null
        & pm2 set pm2-logrotate:retain $LogKeep | Out-Null
        & pm2 set pm2-logrotate:compress true | Out-Null
        & pm2 save | Out-Null
    }
}

# ---- 5. Report only ----------------------------------------------------------
Write-Step '5. Report (nothing is disabled)'
Write-Host '  startup apps:'
Get-CimInstance Win32_StartupCommand | Sort-Object Name |
    ForEach-Object { Write-Host ("    {0}  [{1}]" -f $_.Name, $_.Location) }
Write-Host '  top 10 processes by working set:'
Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 |
    ForEach-Object { Write-Host ("    {0,7:N0} MB  {1}" -f ($_.WorkingSet64 / 1MB), $_.ProcessName) }
Write-Host '  automatic services that are running, by memory of their process:'
$svc = Get-CimInstance Win32_Service -Filter "State='Running' AND StartMode='Auto'"
$mem = @{}
Get-Process | ForEach-Object { $mem[[int]$_.Id] = $_.WorkingSet64 }
$svc | Where-Object { $_.ProcessId -gt 0 -and $mem.ContainsKey([int]$_.ProcessId) } |
    Sort-Object { $mem[[int]$_.ProcessId] } -Descending | Select-Object -First 10 |
    ForEach-Object { Write-Host ("    {0,7:N0} MB  {1} ({2})" -f ($mem[[int]$_.ProcessId] / 1MB), $_.DisplayName, $_.Name) }
Write-Host '  Windows 10 Home needs most of these. Disable one only after checking it by name.'
