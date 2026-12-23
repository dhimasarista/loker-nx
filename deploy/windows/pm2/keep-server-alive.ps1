<#
.SYNOPSIS
  Keeps the loker-web pm2 app alive from system startup. Runs forever.

.DESCRIPTION
  Started by the scheduled task 'Loker Server' (install-kiosk.ps1) at system
  startup, no logon needed. It never exits on its own. Every round:
    1. the health URL answers 200: nothing to do;
    2. else, if pm2 has the app online and it started less than
       -StartGraceSeconds ago: wait (a cold `next start` on a hard disk right
       after boot takes about 50 s, restarting it only makes it slower);
    3. else start it: `pm2 startOrReload` of the ecosystem file of the `current`
       release first (does not depend on dump.pm2, which a power cut can leave
       stale), `pm2 resurrect` only as a fallback when the app is absent.
  While the scheduled task 'Loker Deploy' is Running the round does nothing:
  a build on this HDD machine can starve the app for 20+ minutes, and a restart
  or `pm2 kill` in the middle would only hurt. A deploy that has been Running
  longer than -DeployMaxMinutes counts as stuck and checks go on as usual. The
  task state is the signal (.deploy.lock is never deleted, so it says nothing).
  Rounds run every -FastCheckSeconds during the first -FastWindowSeconds after
  the script started, then every -CheckSeconds.

  Every pm2 call runs with a timeout and its output goes to a temp file: a hung
  pm2 client (seen at boot: `pm2 resurrect` waited 4+ minutes for a daemon that
  had died) is killed alone (never its process tree, which could hold a good
  daemon) and the next round tries again. After two failed rounds `pm2 kill`
  clears a stale daemon, but only when the app is not online.

  Task Scheduler kills the pm2 daemon with this script when the task stops, and
  starts the task again (restart on failure), which brings everything back.

  -SelfTest runs the offline tests (no pm2, no network) and exits.
#>
[CmdletBinding()]
param(
    [string]$Root = 'C:\loker-app',
    [string]$Pm2Cmd = '',
    [string]$NodeExe = '',
    [string]$Pm2Home = '',
    [string]$AppName = 'loker-web',
    [string]$HealthPath = '/api/hmi/lockers',
    [int]$BootDelaySeconds = 0,
    [int]$FastCheckSeconds = 5,
    [int]$FastWindowSeconds = 300,
    [int]$CheckSeconds = 30,
    [int]$StartGraceSeconds = 180,
    [int]$Pm2TimeoutSeconds = 60,
    [string]$DeployTaskName = 'Loker Deploy',
    [int]$DeployMaxMinutes = 60,
    [switch]$Once,
    [switch]$SelfTest
)

$ErrorActionPreference = 'Continue'
$LogDir = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'keep-server-alive.log'
$LogMaxBytes = 1MB

# One line per ACTION (start, restart, timeout), never per check.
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
# known install folders first and use PATH only as the last resort. Lazy: on a
# cold disk right after boot every directory scan and PATH lookup costs time.
function Resolve-Pm2([string]$Given) {
    $appData = if ($env:APPDATA) { Join-Path $env:APPDATA 'npm\pm2.cmd' } else { '' }
    $first = Resolve-FirstPath @($Given, $appData)
    if ($first) { return $first }
    $users = @()
    try {
        $users = @(Get-ChildItem 'C:\Users' -Directory -ErrorAction Stop |
            ForEach-Object { Join-Path $_.FullName 'AppData\Roaming\npm\pm2.cmd' })
    } catch { }
    $cands = @($users)
    $onPath = Get-Command pm2 -ErrorAction SilentlyContinue
    if ($onPath) { $cands += $onPath.Source }
    return (Resolve-FirstPath $cands)
}

function Resolve-Node([string]$Given) {
    $first = Resolve-FirstPath @($Given, 'C:\Program Files\nodejs\node.exe')
    if ($first) { return $first }
    $onPath = Get-Command node -ErrorAction SilentlyContinue
    if ($onPath) { return (Resolve-FirstPath @($onPath.Source)) }
    return ''
}

# The pm2 process named $Name in `pm2 jlist` output as @{ Status; StartedAt (ms since
# epoch, 0 when unknown) }, or $null when absent or unparsable.
# pm2's env block can hold keys that differ only by case (USERNAME and username):
# Windows PowerShell 5.1 ConvertFrom-Json throws on that, so 5.1 uses the .NET
# serializer; PowerShell 7 has no System.Web.Extensions and uses -AsHashtable.
function Get-Pm2App([string]$JlistOutput, [string]$Name) {
    try {
        # Skip banner lines such as '[PM2] Spawning ...': the JSON starts at '[{' or '[]'.
        $m = [regex]::Match($JlistOutput, '\[\s*[\{\]]')
        if (-not $m.Success) { return $null }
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
            if ($p['name'] -eq $Name -and $p['pm2_env']) {
                $started = 0.0
                if ($null -ne $p['pm2_env']['pm_uptime']) { $started = [double]$p['pm2_env']['pm_uptime'] }
                return @{ Status = [string]$p['pm2_env']['status']; StartedAt = $started }
            }
        }
    } catch { }
    return $null
}

# Status of the pm2 process named $Name, '' when absent or unparsable.
function Get-Pm2Status([string]$JlistOutput, [string]$Name) {
    $app = Get-Pm2App $JlistOutput $Name
    if ($app) { return $app.Status }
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
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "http://127.0.0.1:$Port$HealthPath"
        return ($r.StatusCode -eq 200)
    } catch { return $false }
}

# Runs a program with a timeout. Output goes to temp files (never a pipe: a pm2
# daemon that inherits a pipe keeps `| Out-String` waiting forever). On timeout
# only that one process is killed, never its tree (a good daemon may hang below it).
# Returns @{ TimedOut; ExitCode; Output }.
function Invoke-WithTimeout([string]$File, [string[]]$Arguments, [int]$TimeoutSeconds) {
    $out = [IO.Path]::GetTempFileName()
    $err = [IO.Path]::GetTempFileName()
    try {
        $sp = @{ FilePath = $File; PassThru = $true; WindowStyle = 'Hidden'
                 RedirectStandardOutput = $out; RedirectStandardError = $err }
        if ($Arguments) { $sp.ArgumentList = $Arguments }
        $proc = Start-Process @sp
        $done = $proc.WaitForExit($TimeoutSeconds * 1000)
        if (-not $done) { try { $proc.Kill() } catch { } }
        $text = ''
        try { $text = [IO.File]::ReadAllText($out) } catch { }
        $code = -1
        if ($done) { $code = $proc.ExitCode }
        return @{ TimedOut = (-not $done); ExitCode = $code; Output = $text }
    } catch {
        return @{ TimedOut = $false; ExitCode = -1; Output = '' }
    } finally {
        Remove-Item -LiteralPath $out, $err -Force -ErrorAction SilentlyContinue
    }
}

# pm2 client with a timeout, through the cmd shim (quoted: the path may hold spaces).
function Invoke-Pm2([string[]]$Arguments, [int]$TimeoutSeconds = $Pm2TimeoutSeconds) {
    $line = '/c ""' + $Pm2Cmd + '" ' + ($Arguments -join ' ') + '"'
    return (Invoke-WithTimeout $env:ComSpec @($line) $TimeoutSeconds)
}

# True when the pm2 daemon recorded in pm2.pid is a live node process. Without a
# daemon `pm2 jlist` would spawn an empty one, so we do not ask it.
function Test-Pm2DaemonAlive {
    $pm2Dir = $env:PM2_HOME
    if (-not $pm2Dir) { $pm2Dir = Join-Path $env:USERPROFILE '.pm2' }
    $f = Join-Path $pm2Dir 'pm2.pid'
    if (-not (Test-Path -LiteralPath $f)) { return $false }
    try {
        $id = [int]((Get-Content -LiteralPath $f -TotalCount 1).Trim())
        $p = Get-Process -Id $id -ErrorAction Stop
        return ($p.ProcessName -eq 'node')
    } catch { return $false }
}

# The app as pm2 sees it (null when no daemon or no such app).
function Get-AppFromPm2 {
    if (-not (Test-Pm2DaemonAlive)) { return $null }
    $r = Invoke-Pm2 @('jlist') 30
    if ($r.TimedOut) { Write-KaLog 'pm2 jlist timed out'; return $null }
    return (Get-Pm2App $r.Output $AppName)
}

# True when a deploy that started at $LastRun is still within its allowed time.
# Pure, so the self-test can cover it.
function Test-DeployWindow([string]$State, $LastRun, [datetime]$Now, [int]$MaxMinutes) {
    if ($State -ne 'Running') { return $false }
    if ($null -eq $LastRun -or $LastRun -lt [datetime]'2000-01-01') { return $true }
    return (($Now - [datetime]$LastRun).TotalMinutes -lt $MaxMinutes)
}

# True while the deploy task runs (and has not run longer than -DeployMaxMinutes).
function Test-DeployRunning {
    try {
        $t = Get-ScheduledTask -TaskName $DeployTaskName -ErrorAction Stop
        $last = $null
        if ($t.State -eq 'Running') { $last = (Get-ScheduledTaskInfo -TaskName $DeployTaskName -ErrorAction Stop).LastRunTime }
        $running = Test-DeployWindow ([string]$t.State) $last (Get-Date) $DeployMaxMinutes
        if ($t.State -eq 'Running' -and -not $running -and -not $script:StuckLogged) {
            Write-KaLog "deploy task running for over $DeployMaxMinutes min, treated as stuck: normal checks resume"
            $script:StuckLogged = $true
        }
        if ($t.State -ne 'Running') { $script:StuckLogged = $false }
        return $running
    } catch { return $false }
}

function Get-EpochMs { return [double]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) }

# Seconds since the app was started: the later of pm2's own start time and our last launch.
function Get-AppAgeSeconds($App) {
    $started = [Math]::Max($App.StartedAt, $script:LaunchedAtMs)
    if ($started -le 0) { return [double]::MaxValue }
    return ((Get-EpochMs) - $started) / 1000
}

function Start-FromEcosystem {
    $eco = Join-Path $Root 'current\deploy\pm2\ecosystem.config.cjs'
    if (-not (Test-Path -LiteralPath $eco)) { Write-KaLog "no ecosystem file at $eco"; return $false }
    $env:LOKER_ROOT = $Root
    $env:LOKER_ENV_FILE = ((Join-Path $Root 'shared\.env') -replace '\\', '/')
    $r = Invoke-Pm2 @('startOrReload', ('"' + $eco + '"'), '--update-env')
    if ($r.TimedOut) { Write-KaLog "pm2 startOrReload timed out after ${Pm2TimeoutSeconds}s"; return $false }
    if ($r.ExitCode -ne 0) { return $false }
    $script:LaunchedAtMs = Get-EpochMs
    Invoke-Pm2 @('save') 30 | Out-Null
    return $true
}

# Fallback: the list saved by `pm2 save`. Only used when the app is absent from pm2,
# so the saved list cannot add a second copy.
function Start-FromDump {
    $r = Invoke-Pm2 @('resurrect')
    if ($r.TimedOut) { Write-KaLog "pm2 resurrect timed out after ${Pm2TimeoutSeconds}s"; return $false }
    if ($r.ExitCode -ne 0) { return $false }
    $script:LaunchedAtMs = Get-EpochMs
    return $true
}

# One round. $script:Failures counts rounds in a row that could not start the app.
function Invoke-Round {
    $port = Get-AppPort
    if (Test-HealthUrl $port) { $script:Failures = 0; return }
    if (Test-DeployRunning) {
        if (-not $script:DeployLogged) { Write-KaLog "port $port silent but '$DeployTaskName' is running: no action until it ends"; $script:DeployLogged = $true }
        $script:Failures = 0
        return
    }
    $script:DeployLogged = $false
    $app = Get-AppFromPm2
    if ($app -and $app.Status -eq 'online') {
        $age = Get-AppAgeSeconds $app
        if ($age -lt $StartGraceSeconds) { return }
        Write-KaLog ("'$AppName' online but port $port silent for {0:N0}s: pm2 restart" -f $age)
        Invoke-Pm2 @('restart', $AppName, '--update-env') | Out-Null
        $script:LaunchedAtMs = Get-EpochMs
        return
    }
    $state = 'absent or no daemon'
    if ($app) { $state = $app.Status }
    Write-KaLog "'$AppName' is not online (pm2: $state): starting from the current release"
    if (Start-FromEcosystem) { Write-KaLog 'startOrReload done'; $script:Failures = 0; return }
    $script:Failures++
    if (-not $app -and (Start-FromDump)) { Write-KaLog 'resurrect done'; return }
    if ($script:Failures -ge 2) {
        Write-KaLog 'two failed rounds: pm2 kill to clear a stale daemon'
        Invoke-Pm2 @('kill') 30 | Out-Null
        $script:Failures = 0
    }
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
    $up = '[{"pid":9,"name":"loker-web","pm2_env":{"status":"online","pm_uptime":1766420000000}}]'
    $a = Get-Pm2App $up 'loker-web'
    Assert-Eq 'online'  $a.Status                                                 'Get-Pm2App status'
    Assert-Eq '1766420000000' ([string][int64]$a.StartedAt)                       'Get-Pm2App pm_uptime'
    Assert-Eq 'True'    ([string]($null -eq (Get-Pm2App '[]' 'loker-web')))       'Get-Pm2App absent is null'
    $now = [datetime]'2026-12-23 12:00:00'
    Assert-Eq 'True'  ([string](Test-DeployWindow 'Running' $now.AddMinutes(-20) $now 60)) 'deploy running 20 min: wait'
    Assert-Eq 'False' ([string](Test-DeployWindow 'Running' $now.AddMinutes(-61) $now 60)) 'deploy running 61 min: stuck'
    Assert-Eq 'False' ([string](Test-DeployWindow 'Ready' $now.AddMinutes(-5) $now 60))    'deploy task not running'
    Assert-Eq 'True'  ([string](Test-DeployWindow 'Running' $null $now 60))                'running, start time unknown: wait'
    $t = Invoke-WithTimeout 'powershell.exe' @('-NoProfile', '-Command', 'Start-Sleep 30') 2
    Assert-Eq 'True'    ([string]$t.TimedOut)                                     'timeout kills a hung child'
    $t = Invoke-WithTimeout 'powershell.exe' @('-NoProfile', '-Command', 'Write-Output hello') 60
    Assert-Eq 'hello'   ($t.Output.Trim())                                        'output of a finished child'
    Assert-Eq 'False'   ([string]$t.TimedOut)                                     'finished child is not a timeout'
    return $script:failed
}

if ($SelfTest) {
    $f = Invoke-SelfTest
    Write-Host ("PowerShell {0}: {1}" -f $PSVersionTable.PSVersion, $(if ($f) { "$f FAILED" } else { 'all passed' }))
    exit $(if ($f) { 1 } else { 0 })
}

# Logged first so the log shows when the script really began, before any slow lookup.
Write-KaLog "script began (PowerShell $($PSVersionTable.PSVersion))"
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
$script:Failures = 0
$script:LaunchedAtMs = 0.0
$script:DeployLogged = $false
$script:StuckLogged = $false
if (-not $Once -and $BootDelaySeconds -gt 0) { Start-Sleep -Seconds $BootDelaySeconds }
$began = Get-Date
while ($true) {
    Invoke-Round
    if ($Once) { if (Test-HealthUrl (Get-AppPort)) { exit 0 } else { exit 1 } }
    $fast = ((Get-Date) - $began).TotalSeconds -lt $FastWindowSeconds
    Start-Sleep -Seconds $(if ($fast) { $FastCheckSeconds } else { $CheckSeconds })
}
