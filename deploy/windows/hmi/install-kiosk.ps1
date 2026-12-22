<#
.SYNOPSIS
  Registers the two scheduled tasks of the kiosk PC: server at startup, HMI at logon.

.DESCRIPTION
  Run in PowerShell as administrator, ON THE KIOSK PC only.

    Loker Server  trigger: system startup (no delay), no logon needed. Runs
                  deploy\windows\pm2\keep-server-alive.ps1 as the kiosk user
                  (S4U: Windows keeps no password for it) so pm2 uses that
                  user's PM2_HOME and the list saved by `pm2 save`.
    Loker HMI     trigger: logon of the kiosk user (+10 s). Runs
                  deploy\windows\hmi\start-hmi.ps1 (wait for server, start the
                  HMI, relaunch forever) in the user's desktop session.

  Both tasks restart themselves on failure (every minute, up to 999 times) and
  have no time limit. Idempotent: running it again replaces the tasks.
  The old task 'Loker pm2 resurrect' (first-run.ps1 -AutostartTask) is removed.

  Never asks for or stores a password. -PromptPassword is the fallback when the
  S4U server task does not start on your machine: it asks for the kiosk user's
  password once, hands it to Task Scheduler (which stores it itself) and keeps
  nothing in files or logs.

  -WhatIf prints what would be registered and changes nothing.
  -Uninstall removes both tasks (files and pm2 stay).
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$KioskUser = "$env:USERDOMAIN\$env:USERNAME",
    [string]$Root = 'C:\loker-app',
    [string]$HmiPath = '',
    [string]$HmiArgs = '--kiosk --hide-cursor',
    [switch]$PromptPassword,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$ServerTask = 'Loker Server'
$HmiTask = 'Loker HMI'
$OldTask = 'Loker pm2 resurrect'
if (-not $HmiPath) { $HmiPath = Join-Path $Root 'hmi\LokerHmi.exe' }

function Write-Step([string]$Message) { Write-Host "[kiosk] $Message" -ForegroundColor Cyan }

function Test-IsAdmin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Profile folder of a user (needs one interactive logon in the past).
function Get-ProfilePath([string]$Account) {
    $sid = (New-Object Security.Principal.NTAccount $Account).Translate([Security.Principal.SecurityIdentifier]).Value
    $key = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid"
    $path = (Get-ItemProperty -Path $key -ErrorAction SilentlyContinue).ProfileImagePath
    if (-not $path) { throw "No profile for $Account. Log in as that user once, then run this again." }
    return [Environment]::ExpandEnvironmentVariables($path)
}

function Remove-TaskIfExists([string]$Name) {
    if (Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue) {
        if ($PSCmdlet.ShouldProcess($Name, 'Unregister scheduled task')) {
            Unregister-ScheduledTask -TaskName $Name -Confirm:$false
            Write-Step "removed task '$Name'"
        }
    }
}

function New-KioskSettings {
    New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -StartWhenAvailable -MultipleInstances IgnoreNew `
        -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
        -ExecutionTimeLimit ([TimeSpan]::Zero) -Priority 4
}

if (-not $WhatIfPreference -and -not (Test-IsAdmin)) {
    throw 'Run PowerShell as administrator (or use -WhatIf to only see the plan).'
}

if ($Uninstall) {
    Remove-TaskIfExists $ServerTask
    Remove-TaskIfExists $HmiTask
    Write-Step 'done. Files, pm2 and the app are untouched.'
    return
}

$hmiDir = $PSScriptRoot
$serverScript = Join-Path (Split-Path $hmiDir) 'pm2\keep-server-alive.ps1'
$hmiScript = Join-Path $hmiDir 'start-hmi.ps1'
foreach ($f in @($serverScript, $hmiScript)) { if (-not (Test-Path $f)) { throw "Missing script: $f" } }

$pm2 = Get-Command pm2.cmd -ErrorAction SilentlyContinue
if (-not $pm2) { $pm2 = Get-Command pm2 -ErrorAction SilentlyContinue }
if (-not $pm2) { throw "pm2 not found in PATH. Install it first: npm install -g pm2" }
$pm2Home = Join-Path (Get-ProfilePath $KioskUser) '.pm2'
$shell = (Get-Command powershell.exe).Source

Write-Step "kiosk user : $KioskUser"
Write-Step "pm2        : $($pm2.Source)  (PM2_HOME $pm2Home)"
Write-Step "server task: '$ServerTask' at startup -> $serverScript"
Write-Step "HMI task   : '$HmiTask' at logon -> $hmiScript (HMI: $HmiPath $HmiArgs)"
if (-not (Test-Path $HmiPath)) { Write-Warning "HMI exe not found yet at $HmiPath (copy LokerHmi.exe and hmi.ini there)." }

$serverArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$serverScript`" -Root `"$Root`" -Pm2Cmd `"$($pm2.Source)`" -Pm2Home `"$pm2Home`""
$serverAction = New-ScheduledTaskAction -Execute $shell -Argument $serverArgs
# No trigger delay: keep-server-alive.ps1 starts pm2 at once and retries itself.
$serverTrigger = New-ScheduledTaskTrigger -AtStartup

$hmiArgsLine = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$hmiScript`" -Root `"$Root`" -HmiPath `"$HmiPath`" -HmiArgs `"$HmiArgs`""
$hmiAction = New-ScheduledTaskAction -Execute $shell -Argument $hmiArgsLine
$hmiTrigger = New-ScheduledTaskTrigger -AtLogOn -User $KioskUser
$hmiTrigger.Delay = 'PT10S'
$hmiPrincipal = New-ScheduledTaskPrincipal -UserId $KioskUser -LogonType Interactive -RunLevel Limited

if ($PSCmdlet.ShouldProcess($ServerTask, 'Register scheduled task (startup)')) {
    if ($PromptPassword) {
        $secure = Read-Host "Password of $KioskUser (given to Task Scheduler only)" -AsSecureString
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
            Register-ScheduledTask -TaskName $ServerTask -Action $serverAction -Trigger $serverTrigger `
                -Settings (New-KioskSettings) -User $KioskUser -Password $plain -RunLevel Limited -Force | Out-Null
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
            $plain = $null
        }
    } else {
        $serverPrincipal = New-ScheduledTaskPrincipal -UserId $KioskUser -LogonType S4U -RunLevel Limited
        Register-ScheduledTask -TaskName $ServerTask -Action $serverAction -Trigger $serverTrigger `
            -Settings (New-KioskSettings) -Principal $serverPrincipal -Force | Out-Null
    }
    Write-Step "registered '$ServerTask'"
}

if ($PSCmdlet.ShouldProcess($HmiTask, 'Register scheduled task (logon)')) {
    Register-ScheduledTask -TaskName $HmiTask -Action $hmiAction -Trigger $hmiTrigger `
        -Settings (New-KioskSettings) -Principal $hmiPrincipal -Force | Out-Null
    Write-Step "registered '$HmiTask'"
}

Remove-TaskIfExists $OldTask

Write-Host ''
Write-Step 'Windows settings you still decide yourself (not automated): see docs/deploy-windows-kiosk.md'
Write-Step "Test without rebooting: Start-ScheduledTask -TaskName '$ServerTask' ; Start-ScheduledTask -TaskName '$HmiTask'"
