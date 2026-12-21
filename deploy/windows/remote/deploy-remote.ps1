<#
.SYNOPSIS
  Deploy (or roll back, or inspect) loker-nx on the Windows server from the dev PC, over ssh.

.EXAMPLE
  deploy-remote.ps1                  deploy origin/main (does nothing if it is already running)
  deploy-remote.ps1 -Force           rebuild even when that commit is running
  deploy-remote.ps1 -Ref v1.2.0      deploy a branch, tag or commit
  deploy-remote.ps1 -Rollback        go back to the previous release
  deploy-remote.ps1 -Status          release, pm2, health and the last 20 log lines

.DESCRIPTION
  The deploy runs on the server in the scheduled task 'Loker Deploy' (as the ssh
  user), NOT inside the ssh session. Windows OpenSSH kills every process of a
  session when it ends, including the pm2 daemon; a task is outside the session,
  so a dropped connection or a closed laptop cannot stop a deploy half-way.
  This script only starts the task, then polls C:\loker-app\logs\deploy-<time>.log
  and prints it. Exit code: 0 ok, 1 deploy failed (deploy.ps1 already restored the
  previous release), 2 refused or bad usage, 3 connection lost (the deploy keeps
  running; check with -Status), 4 deploy ok but pm2 or the app is not up.
  Needs the key login: ssh -i <KeyPath> <User>@<Server>.
  Docs: docs/deploy-windows-remote.md
#>
[CmdletBinding()]
param(
    [string]$Server = '192.168.0.116',
    [string]$User = 'ASUS',
    [string]$Ref = 'main',
    [switch]$Force,
    [string]$KeyPath = (Join-Path $env:USERPROFILE '.ssh\id_ed25519'),
    [switch]$Rollback,
    [switch]$Status,
    [int]$Port = 3000,
    [string]$Root = 'C:\loker-app',
    [int]$TimeoutMinutes = 40,
    # Test knobs, passed to deploy.ps1 as HEALTH_PATH / HEALTH_TIMEOUT.
    [string]$HealthPath = '',
    [int]$HealthTimeout = 0
)

$ErrorActionPreference = 'Stop'
$TaskName = 'Loker Deploy'
$PollSeconds = 5
$MaxLostPolls = 12

function Write-Info([string]$m) { Write-Host "[remote] $m" -ForegroundColor Cyan }
function Stop-With([int]$code, [string]$m) {
    $color = if ($code -eq 0) { 'Green' } else { 'Red' }
    Write-Host "[remote] $m" -ForegroundColor $color
    exit $code
}

if ($Ref -notmatch '^[A-Za-z0-9._/-]+$') { Stop-With 2 "unsafe ref '$Ref'" }
if (-not (Test-Path $KeyPath)) { Stop-With 2 "ssh key not found: $KeyPath" }
if ($Rollback -and $Force) { Stop-With 2 '-Rollback and -Force do not go together' }
$sshOpts = @('-q', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-i', $KeyPath)
$target = "$User@$Server"
$script:SshExit = 0

# Runs PowerShell code on the server (UTF-16 base64 -EncodedCommand: no quoting problems).
# Returns the output lines; sets $script:SshExit.
function Invoke-Remote([string]$Code) {
    $full = "`$ProgressPreference='SilentlyContinue'; `$ErrorActionPreference='Continue'; " + $Code
    $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($full))
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & ssh @sshOpts $target "powershell -NoProfile -EncodedCommand $enc" 2>$null
        $script:SshExit = $LASTEXITCODE
    } finally { $ErrorActionPreference = $old }
    return @($out | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] -and "$_" -notmatch '^#< CLIXML' -and "$_" -notmatch '^<Objs ' })
}

function Test-SshUp {
    $o = Invoke-Remote 'Write-Output "pong"'
    return ($script:SshExit -eq 0 -and ($o -contains 'pong'))
}

$StatusCode = @'
$r = 'C:\loker-app'
$cur = (Get-Item "$r\current" -Force -EA SilentlyContinue).Target
Write-Output ("RELEASE " + $(if ($cur) { Split-Path ([string]($cur | Select-Object -First 1)) -Leaf } else { '(none)' }))
try {
  # ConvertFrom-Json fails on 5.1 here (env has keys that differ only in case), so use the .NET serializer.
  Add-Type -AssemblyName System.Web.Extensions
  $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $ser.MaxJsonLength = 50000000
  $j = (& pm2 jlist 2>$null | Out-String); $j = $j.Substring($j.IndexOf('['))
  foreach ($p in @($ser.DeserializeObject($j))) {
    $e = $p['pm2_env']
    $up = 0
    if ($e['pm_uptime']) { $up = [int](((Get-Date).ToUniversalTime() - [DateTime]'1970-01-01').TotalSeconds - $e['pm_uptime']/1000) }
    Write-Output ("PM2 {0} {1} restarts={2} uptime={3}s" -f $p['name'], $e['status'], $e['restart_time'], $up)
  }
} catch { Write-Output 'PM2 unavailable' }
$port = 3000
$e = Get-Content "$r\shared\.env" -EA SilentlyContinue | Where-Object { $_ -match '^PORT=' } | Select-Object -Last 1
if ($e) { $port = [int]($e -replace '^PORT=','').Trim() }
foreach ($path in '/login','/api/hmi/lockers') {
  try { $c = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$port$path").StatusCode } catch { $c = 'ERR' }
  Write-Output "HEALTH $path $c"
}
$t = Get-ScheduledTask -TaskName 'Loker Deploy' -EA SilentlyContinue
Write-Output ("TASK " + $(if ($t) { $t.State } else { 'none' }))
$l = Get-ChildItem "$r\logs\deploy-*.log" -EA SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
if ($l) { Write-Output ("LOG " + $l.Name); Get-Content $l.FullName | Where-Object { $_ -match '^(\[loker\]|20\d\d-|LOKER-EXIT)' } | Select-Object -Last 20 | ForEach-Object { Write-Output ("  " + $_) } }
'@

# Box-drawing and colour bytes from pm2/nx show up as garbage in this console.
function Remove-Decoration([string]$s) { return ($s -replace '[^\x09\x20-\x7E]', '') }

# Prints the server state; true when pm2 has an online app and both health URLs answer 200.
function Show-Status {
    $o = Invoke-Remote $StatusCode
    if ($script:SshExit -ne 0) { Stop-With 3 "cannot reach $target over ssh" }
    $o | ForEach-Object { Write-Host (Remove-Decoration $_) }
    $healthy = @($o | Where-Object { $_ -match '^HEALTH .* 200$' }).Count -eq 2
    $online = @($o | Where-Object { $_ -match '^PM2 \S+ online' }).Count -ge 1
    return ($healthy -and $online)
}

if ($Status) {
    if (Show-Status) { exit 0 } else { exit 4 }
}

# 1. Reachable, nothing else running.
if (-not (Test-SshUp)) { Stop-With 3 "cannot reach $target over ssh (key $KeyPath)" }
$pre = Invoke-Remote @"
`$r = '$Root'
New-Item -ItemType Directory -Force -Path "`$r\bin", "`$r\logs" | Out-Null
if (-not (Test-Path "`$r\repo\.git")) { Write-Output 'NOREPO'; exit }
`$t = Get-ScheduledTask -TaskName '$TaskName' -EA SilentlyContinue
if (`$t -and `$t.State -eq 'Running') { Write-Output 'BUSY task'; exit }
try { `$s = [System.IO.File]::Open("`$r\.deploy.lock", 'OpenOrCreate', 'ReadWrite', 'None'); `$s.Dispose() } catch { Write-Output 'BUSY lock'; exit }
Write-Output 'READY'
"@
if ($pre -contains 'NOREPO') { Stop-With 2 "no repository at $Root\repo on the server; run first-run.ps1 there first" }
if (@($pre | Where-Object { $_ -like 'BUSY*' }).Count) { Stop-With 2 'another deploy or rollback is running on the server; try again when it is done (-Status)' }
if ($pre -notcontains 'READY') { Stop-With 3 'could not check the server state' }

# 2. Copy the wrapper (always the version in this checkout).
$wrapper = Join-Path $PSScriptRoot 'run-detached.ps1'
$remoteWrapper = ($Root -replace '\\', '/') + '/bin/run-detached.ps1'
$old = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$null = & scp @sshOpts $wrapper "${target}:$remoteWrapper" 2>$null
$scpExit = $LASTEXITCODE
$ErrorActionPreference = $old
if ($scpExit -ne 0) { Stop-With 3 'could not copy run-detached.ps1 to the server' }

# 3. Register and start the task.
$kind = if ($Rollback) { 'rollback' } else { 'deploy' }
$argLine = ''
if (-not $Rollback) {
    $argLine = "-Ref $Ref"
    if ($Force) { $argLine += ' -Force' }
}
$envParts = @()
if ($HealthPath) { $envParts += "HEALTH_PATH=$HealthPath" }
if ($HealthTimeout -gt 0) { $envParts += "HEALTH_TIMEOUT=$HealthTimeout" }
$envLine = $envParts -join ';'
$logName = 'deploy-{0}.log' -f (Get-Date -Format 'yyyyMMdd-HHmmss')
$logPath = "$Root\logs\$logName"
$started = Invoke-Remote @"
`$taskArgs = '-NoProfile -ExecutionPolicy Bypass -File "$Root\bin\run-detached.ps1" -Kind $kind -Log "$logPath" -ArgLine "$argLine" -EnvLine "$envLine" -Root "$Root"'
`$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument `$taskArgs
`$who = "`$env:COMPUTERNAME\`$env:USERNAME"
`$principal = New-ScheduledTaskPrincipal -UserId `$who -LogonType S4U -RunLevel Limited
`$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName '$TaskName' -Action `$action -Principal `$principal -Settings `$settings -Force | Out-Null
Start-ScheduledTask -TaskName '$TaskName'
Write-Output 'STARTED'
"@
if ($started -notcontains 'STARTED') { Stop-With 3 'could not start the deploy task on the server' }
$what = if ($Rollback) { 'rollback' } elseif ($Force) { "deploy of $Ref (forced)" } else { "deploy of $Ref" }
Write-Info "$what started on $Server, log $logPath"
Write-Info 'it runs detached: if this window closes, it keeps going (check with -Status)'

# 4. Poll the log until the LOKER-EXIT line shows up.
$offset = 0L
$exitCode = $null
$lost = 0
$taskGoneChecks = 0
$deadline = (Get-Date).AddMinutes($TimeoutMinutes)
$pollTemplate = @"
`$f = '$logPath'
`$t = Get-ScheduledTask -TaskName '$TaskName' -EA SilentlyContinue
Write-Output ('TASK ' + `$t.State)
if (Test-Path `$f) {
  `$fs = [System.IO.File]::Open(`$f, 'Open', 'Read', 'ReadWrite')
  `$from = [Math]::Min(OFFSET, `$fs.Length)
  `$null = `$fs.Seek(`$from, 'Begin')
  `$buf = New-Object byte[] (`$fs.Length - `$from)
  `$n = `$fs.Read(`$buf, 0, `$buf.Length)
  `$fs.Dispose()
  Write-Output ('LEN ' + (`$from + `$n))
  Write-Output ('DATA ' + [Convert]::ToBase64String(`$buf, 0, `$n))
}
"@
while ($null -eq $exitCode) {
    if ((Get-Date) -gt $deadline) { Stop-With 3 "gave up waiting after $TimeoutMinutes min; the deploy may still run (-Status)" }
    Start-Sleep -Seconds $PollSeconds
    $o = Invoke-Remote ($pollTemplate -replace 'OFFSET', $offset)
    if ($script:SshExit -ne 0) {
        $lost++
        if ($lost -ge $MaxLostPolls) { Stop-With 3 "lost the connection to $Server; the deploy keeps running on the server, check with -Status" }
        continue
    }
    $lost = 0
    $state = ''
    foreach ($line in $o) {
        if ($line -match '^TASK (.*)$') { $state = $Matches[1] }
        elseif ($line -match '^LEN (\d+)$') { $offset = [long]$Matches[1] }
        elseif ($line -match '^DATA (.*)$') {
            $text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Matches[1]))
            foreach ($l in ($text -split "`r?`n")) {
                if ($l -eq '') { continue }
                if ($l -match '^LOKER-EXIT (\d+)$') { $exitCode = [int]$Matches[1]; continue }
                Write-Host (Remove-Decoration $l)
            }
        }
    }
    if ($null -eq $exitCode -and $state -and $state -ne 'Running') {
        # The task ended but there is no exit line: read a few more times, then call it a crash.
        $taskGoneChecks++
        if ($taskGoneChecks -ge 3) { Stop-With 1 "the server task ended without a result (state $state); see $logPath" }
    }
}

# 5. Verdict, then check from a brand new ssh session that pm2 and the app survived.
if ($exitCode -ne 0) { Stop-With 1 "$what FAILED (exit $exitCode). deploy.ps1 restores the previous release when it had switched; see -Status" }
Write-Info "$what finished with exit 0; checking from a fresh ssh session"
$ok = Show-Status
$lan = $false
try {
    $a = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Uri "http://${Server}:$Port/login"
    $b = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Uri "http://${Server}:$Port/api/hmi/lockers"
    $lan = ($a.StatusCode -eq 200 -and $b.StatusCode -eq 200)
} catch { }
$lanText = if ($lan) { '200 200' } else { 'NOT reachable (firewall or app down)' }
Write-Info "from this PC: http://${Server}:$Port /login + /api/hmi/lockers $lanText"
if (-not $ok) { Stop-With 4 'deploy ok but pm2 or the health check is not fine on the server' }
if (-not $lan) { Write-Host '[remote] WARN: app is healthy on the server but not reachable from this PC' -ForegroundColor Yellow }
Stop-With 0 "$what OK"
