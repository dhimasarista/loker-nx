<#
.SYNOPSIS
  Keeps the loker-web pm2 app alive from system startup. Runs forever.

.DESCRIPTION
  Started by the scheduled task 'Loker Server' (install-kiosk.ps1) at system
  startup, no logon needed. It never exits on its own:
    1. waits a little after boot,
    2. when the app is not online (pm2 status online AND the health URL answers
       200) it runs `pm2 resurrect` (the list saved by `pm2 save`), and if that
       did not bring the app up it starts the ecosystem file of the `current` release,
    3. checks again every -CheckSeconds and repeats forever.
  pm2 itself restarts the app after a crash; this loop covers the cases pm2
  cannot: the pm2 daemon is gone, the saved list is empty, the machine just booted.

  Task Scheduler kills the pm2 daemon with this script when the task stops, and
  starts the task again (restart on failure), which brings everything back.

  -SelfTest runs the offline parsing tests (no pm2, no network) and exits.
#>
[CmdletBinding()]
param(
    [string]$Root = 'C:\loker-app',
    [string]$Pm2Cmd = '',
    [string]$NodeExe = '',
    [string]$Pm2Home = '',
    [string]$AppName = 'loker-web',
    [string]$HealthPath = '/api/hmi/lockers',
    [int]$BootDelaySeconds = 15,
    [int]$CheckSeconds = 30,
    [switch]$Once,
    [switch]$SelfTest
)

$ErrorActionPreference = 'Continue'
$LogDir = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'keep-server-alive.log'
$LogMaxBytes = 1MB

# One line per ACTION (start, resurrect, reload), never per check.
function Write-KaLog([string]$Message) {
    try {
        New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt $LogMaxBytes) {
            Move-Item -Force $LogFile "$LogFile.old"
        }
        Add-Content -Path $LogFile -Value ("{0} {1}" -f (Get-Date -Format 's'), $Message)
    } catch { }
}

# First existing path of the candidates, or ''.
function Resolve-FirstPath([string[]]$Candidates) {
    foreach ($c in $Candidates) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    return ''
}

# A task running as S4U has no profile, so the user PATH is missing: look in the
# known install folders first and use PATH only as the last resort.
function Resolve-Pm2([string]$Given) {
    $users = @()
    try {
        $users = @(Get-ChildItem 'C:\Users' -Directory -ErrorAction Stop |
            ForEach-Object { Join-Path $_.FullName 'AppData\Roaming\npm\pm2.cmd' })
    } catch { }
    $onPath = Get-Command pm2 -ErrorAction SilentlyContinue
    $cands = @($Given)
    if ($env:APPDATA) { $cands += (Join-Path $env:APPDATA 'npm\pm2.cmd') }
    if ($env:USERPROFILE) { $cands += (Join-Path $env:USERPROFILE 'AppData\Roaming\npm\pm2.cmd') }
    $cands += $users
    if ($onPath) { $cands += $onPath.Source }
    return (Resolve-FirstPath $cands)
}

function Resolve-Node([string]$Given) {
    $onPath = Get-Command node -ErrorAction SilentlyContinue
    $cands = @($Given, 'C:\Program Files\nodejs\node.exe')
    if ($onPath) { $cands += $onPath.Source }
    return (Resolve-FirstPath $cands)
}

# Status of the pm2 process named $Name in `pm2 jlist` output, '' when absent or unparsable.
# pm2's env block can hold keys that differ only by case (USERNAME and username):
# Windows PowerShell 5.1 ConvertFrom-Json throws on that, so 5.1 uses the .NET
# serializer; PowerShell 7 has no System.Web.Extensions and uses -AsHashtable.
function Get-Pm2Status([string]$JlistOutput, [string]$Name) {
    try {
        # Skip banner lines such as '[PM2] Spawning ...': the JSON starts at '[{' or '[]'.
        $m = [regex]::Match($JlistOutput, '\[\s*[\{\]]')
        if (-not $m.Success) { return '' }
        # Also drop a trailing '[PM2] ...' banner printed after the JSON.
        $text = [regex]::Replace($JlistOutput.Substring($m.Index), '(\r?\n\s*\[PM2\][^\r\n]*)+\s*$', '')
        if ($PSVersionTable.PSVersion.Major -ge 6) {
            $list = $text | ConvertFrom-Json -AsHashtable
        } else {
            Add-Type -AssemblyName System.Web.Extensions
            $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
            $ser.MaxJsonLength = [int]::MaxValue
            $list = $ser.DeserializeObject($text)
        }
        foreach ($p in @($list)) {
            if ($p['name'] -eq $Name -and $p['pm2_env']) { return [string]$p['pm2_env']['status'] }
        }
    } catch { }
    return ''
}

# PORT from shared\.env (3000 when missing); nothing else of the file is read or printed.
function Get-AppPort {
    $f = Join-Path $Root 'shared\.env'
    if (Test-Path $f) {
        $line = Get-Content $f -ErrorAction SilentlyContinue |
            Where-Object { $_ -match '^PORT=\s*\d+' } | Select-Object -Last 1
        if ($line) { return [int](($line -replace '^PORT=', '').Trim()) }
    }
    return 3000
}

function Test-HealthUrl([int]$Port) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port$HealthPath"
        return ($r.StatusCode -eq 200)
    } catch { return $false }
}

# Online = pm2 says online AND the health URL answers 200.
function Test-AppOnline {
    try {
        $json = & $Pm2Cmd jlist 2>$null | Out-String
        if ((Get-Pm2Status $json $AppName) -ne 'online') { return $false }
        return (Test-HealthUrl (Get-AppPort))
    } catch { return $false }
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

# Returns the number of failed assertions.
function Invoke-SelfTest {
    $script:failed = 0
    function Assert-Eq($Want, $Got, $Label) {
        if ($Want -ceq $Got) { Write-Host "ok   $Label" }
        else { Write-Host "FAIL $Label (want '$Want', got '$Got')"; $script:failed++ }
    }
    # Captured-shaped sample: env keys USERNAME and username differ only by case.
    $mk = { param($n, $st) '[{"pid":1,"name":"' + $n + '","pm2_env":{"USERNAME":"A","username":"a","status":"' + $st + '","restart_time":0}}]' }
    Assert-Eq 'online'  (Get-Pm2Status (& $mk 'loker-web' 'online') 'loker-web')  'online, duplicate-case env keys'
    Assert-Eq 'stopped' (Get-Pm2Status (& $mk 'loker-web' 'stopped') 'loker-web') 'stopped, duplicate-case env keys'
    Assert-Eq ''        (Get-Pm2Status (& $mk 'other' 'online') 'loker-web')      'other process only'
    Assert-Eq 'online'  (Get-Pm2Status ("[PM2] Spawning daemon`n" + (& $mk 'loker-web' 'online')) 'loker-web') 'banner before the JSON'
    # Realistic jlist: two processes, Windows paths with escaped backslashes, unicode, Path/PATH, a trailing banner.
    $real = '[{"pid":4120,"name":"loker-web","pm2_env":{"PATH":"C:\\Windows","Path":"C:\\Program Files\\nodejs","pm_cwd":"C:\\loker-app\\current\\apps\\web","NAME":"Dh\u00edmas","status":"online","restart_time":2,"env":{"Path":"x","PATH":"y"}}},{"pid":0,"name":"other","pm2_env":{"status":"stopped"}}]' + "`n[PM2] done"
    Assert-Eq 'online'  (Get-Pm2Status $real 'loker-web')                         'realistic jlist, Windows paths and trailing banner'
    Assert-Eq 'stopped' (Get-Pm2Status $real 'other')                             'realistic jlist, second process'
    $big = '[{"pid":1,"name":"loker-web","pm2_env":{"blob":"' + ('x' * 400000) + '","status":"online"}}]'
    Assert-Eq 'online'  (Get-Pm2Status $big 'loker-web')                          'large output (400 KB)'
    Assert-Eq ''        (Get-Pm2Status '[]' 'loker-web')                          'empty list'
    Assert-Eq ''        (Get-Pm2Status 'garbage' 'loker-web')                     'not JSON'
    Assert-Eq ''        (Get-Pm2Status '[{"name":"loker-web"}' 'loker-web')       'truncated JSON'
    Assert-Eq ''        (Get-Pm2Status '' 'loker-web')                            'empty output'
    return $script:failed
}

if ($SelfTest) {
    $f = Invoke-SelfTest
    Write-Host ("PowerShell {0}: {1}" -f $PSVersionTable.PSVersion, $(if ($f) { "$f FAILED" } else { 'all passed' }))
    exit $(if ($f) { 1 } else { 0 })
}

$Pm2Cmd = Resolve-Pm2 $Pm2Cmd
if (-not $Pm2Cmd) {
    Write-KaLog "pm2 not found (APPDATA='$env:APPDATA'), exiting so the task restarts and tries again"
    exit 1
}
$NodeExe = Resolve-Node $NodeExe
if (-not $NodeExe) {
    Write-KaLog 'node not found (C:\Program Files\nodejs or PATH), exiting so the task restarts and tries again'
    exit 1
}
if ($Pm2Home) { $env:PM2_HOME = $Pm2Home }
# pm2.cmd calls plain `node`: put both folders on PATH (a task without a profile lacks them).
$env:Path = "$(Split-Path $NodeExe);$(Split-Path $Pm2Cmd);$env:Path"

Write-KaLog "started (root=$Root, pm2=$Pm2Cmd, node=$NodeExe, PM2_HOME=$env:PM2_HOME)"
if (-not $Once) { Start-Sleep -Seconds $BootDelaySeconds }
while ($true) {
    if (-not (Test-AppOnline)) { Start-App }
    if ($Once) { if (Test-AppOnline) { exit 0 } else { exit 1 } }
    Start-Sleep -Seconds $CheckSeconds
}
