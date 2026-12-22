# Shared helpers for first-run.ps1, deploy.ps1 and rollback.ps1 (dot-sourced).
# Runs on Windows PowerShell 5.1 and PowerShell 7. No administrator rights are
# needed for deploy and rollback.
#
# Layout under LOKER_ROOT (default C:\loker-app; keep it SHORT, node_modules is deep):
#   repo\                 git clone, only the source of releases
#   releases\<id>\        one built copy per deploy (<timestamp>-<commit>)
#   current               junction to the release pm2 runs; moved only after a health check
#   shared\.env           settings and secrets, used by every release (absolute path, no symlink)
#   shared\data\          loker.db and its backups
#   logs\                 pm2 stdout and stderr

if (-not $env:LOKER_ROOT) { $env:LOKER_ROOT = 'C:\loker-app' }
$Root = $env:LOKER_ROOT
$RepoUrl = if ($env:LOKER_REPO_URL) { $env:LOKER_REPO_URL } else { 'https://github.com/dhimasarista/loker-nx.git' }
$AppName = if ($env:APP_NAME) { $env:APP_NAME } else { 'loker-web' }
$KeepReleases = if ($env:KEEP_RELEASES) { [int]$env:KEEP_RELEASES } else { 3 }
$HealthPath = if ($env:HEALTH_PATH) { $env:HEALTH_PATH } else { '/api/hmi/lockers' }
$HealthTimeout = if ($env:HEALTH_TIMEOUT) { [int]$env:HEALTH_TIMEOUT } else { 45 }

$Repo = Join-Path $Root 'repo'
$Releases = Join-Path $Root 'releases'
$Shared = Join-Path $Root 'shared'
$CurrentLink = Join-Path $Root 'current'
$Backups = Join-Path $Shared 'data\backups'
$env:APP_NAME = $AppName

function Write-Log([string]$Message) { Write-Host "[loker] $Message" -ForegroundColor Cyan }
function Write-Warn([string]$Message) { Write-Host "[loker] WARN: $Message" -ForegroundColor Yellow }
function Fail([string]$Message) {
    Write-Host "[loker] ERROR: $Message" -ForegroundColor Red
    throw "LOKER_FAIL"
}

# Top-level handler: Fail() already printed its message; anything else is a bug, show it.
function Write-Unexpected($ErrorRecord) {
    if ($ErrorRecord.Exception.Message -ne "LOKER_FAIL") {
        Write-Host "[loker] ERROR: $($ErrorRecord.Exception.Message)" -ForegroundColor Red
        Write-Host $ErrorRecord.ScriptStackTrace
    }
}

# Runs a script block that calls a native program and fails when it exits non-zero.
function Invoke-Checked([string]$What, [scriptblock]$Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { Fail "$What failed (exit code $LASTEXITCODE)" }
}

function Test-Tool([string]$Name, [string]$Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { Fail "'$Name' not found. $Hint" }
}

function Assert-Tools {
    Test-Tool 'git' 'Install Git for Windows.'
    Test-Tool 'tar' 'tar.exe ships with Windows 10 1803 and later.'
    Test-Tool 'node' 'Install Node.js 26 or newer (node:sqlite is required).'
    Test-Tool 'pnpm' 'Install pnpm: npm install -g pnpm'
    Test-Tool 'pm2' 'Install pm2: npm install -g pm2'
    $major = [int](& node -p "process.versions.node.split('.')[0]")
    if ($major -lt 26) { Fail "Node.js $(& node -v) is too old. loker-nx needs Node.js 26 or newer." }
}

# Last KEY=value in FILE; empty when missing. The file is never executed.
function Get-EnvValue([string]$Key, [string]$File) {
    if (-not (Test-Path $File)) { return '' }
    $line = Get-Content $File | Where-Object { $_ -match "^$Key=" } | Select-Object -Last 1
    if ($line) { return ($line -replace "^$Key=", '').Trim() }
    return ''
}

function Get-AppPort {
    $p = Get-EnvValue 'PORT' (Join-Path $Shared '.env')
    if ($p) { return [int]$p }
    return 3000
}

# True when the app answers /login and $HealthPath with HTTP 200 within $HealthTimeout seconds.
function Test-Health([int]$Port) {
    $deadline = (Get-Date).AddSeconds($HealthTimeout)
    while ((Get-Date) -lt $deadline) {
        try {
            $a = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port/login"
            $b = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port$HealthPath"
            if ($a.StatusCode -eq 200 -and $b.StatusCode -eq 200) { return $true }
        } catch { }
        Start-Sleep -Seconds 2
    }
    return $false
}

# (Re)start pm2 from the ecosystem file of the release that `current` points to.
function Invoke-Pm2Apply {
    $env:LOKER_ENV_FILE = ((Join-Path $Shared '.env') -replace '\\', '/')
    $eco = Join-Path $CurrentLink 'deploy\pm2\ecosystem.config.cjs'
    & pm2 startOrReload $eco --update-env | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "pm2 could not start $AppName" }
    & pm2 save 2>&1 | Out-Null
}

# Junction (no administrator rights needed) pointing `current` at a release.
function Remove-Link([string]$Path) {
    # Directory.Delete without recurse removes only the junction, never its target.
    # `cmd /c rmdir` was unreliable here ("directory is not empty").
    if (Test-Path $Path) { [System.IO.Directory]::Delete($Path) }
}

function Switch-Current([string]$Target) {
    $tmp = Join-Path $Root 'current.tmp'
    Remove-Link $tmp
    New-Item -ItemType Junction -Path $tmp -Target $Target | Out-Null
    Remove-Link $CurrentLink
    Rename-Item -Path $tmp -NewName 'current'
    $now = Get-CurrentRelease
    if ($now.TrimEnd('\') -ne $Target.TrimEnd('\')) { Fail "could not point current at $Target (it points at '$now')" }
}

function Get-CurrentRelease {
    if (-not (Test-Path $CurrentLink)) { return '' }
    $t = (Get-Item $CurrentLink -Force).Target
    if ($t) { return ([string]($t | Select-Object -First 1)).TrimEnd('\') }
    return ''
}

# rmdir /s is the reliable way to delete deep node_modules trees on Windows.
function Remove-Tree([string]$Path) {
    if (Test-Path $Path) { & cmd /c rmdir /s /q "$Path" | Out-Null }
}

# Releases, newest first (the names start with a timestamp).
function Get-Releases {
    if (-not (Test-Path $Releases)) { return @() }
    return @(Get-ChildItem $Releases -Directory | Sort-Object Name -Descending)
}

# A release counts as good only when it finished a build and is not a *.failed leftover.
function Test-GoodRelease($Dir) {
    if ($Dir.Name -like '*.failed') { return $false }
    return (Test-Path (Join-Path $Dir.FullName 'apps\web\.next\BUILD_ID'))
}

# Pure selection (no deletion): the release folders that may be removed.
#  - the newest $Keep good releases stay, plus `current` and the good release right
#    below it (the previous one); husks and *.failed never count toward $Keep;
#  - every other good release is removed;
#  - husks (no BUILD_ID, e.g. a delete blocked by a locked .node file) and old *.failed
#    folders are removed only when older than $HuskMinutes (the newest *.failed is kept
#    for inspection).
function Get-ReleasesToRemove([string]$ReleasesDir, [string]$Current, [int]$Keep, [int]$HuskMinutes = 10) {
    if (-not (Test-Path $ReleasesDir)) { return @() }
    $all = @(Get-ChildItem $ReleasesDir -Directory | Sort-Object Name -Descending)
    $curNorm = if ($Current) { $Current.TrimEnd('') } else { '' }
    $good = @($all | Where-Object { Test-GoodRelease $_ })
    $protect = @{}
    foreach ($g in ($good | Select-Object -First $Keep)) { $protect[$g.FullName.TrimEnd('')] = $true }
    if ($curNorm) {
        $protect[$curNorm] = $true
        $afterCur = @($good | Where-Object { $_.FullName.TrimEnd('') -lt $curNorm } | Select-Object -First 1)
        if ($afterCur.Count -gt 0) { $protect[$afterCur[0].FullName.TrimEnd('')] = $true }
    }
    $limit = (Get-Date).AddMinutes(-$HuskMinutes)
    $newestFailed = @($all | Where-Object { $_.Name -like '*.failed' } | Select-Object -First 1)
    $out = @()
    foreach ($d in $all) {
        $full = $d.FullName.TrimEnd('')
        if ($protect.ContainsKey($full)) { continue }
        if (Test-GoodRelease $d) { $out += $d; continue }
        if ($newestFailed.Count -gt 0 -and $d.FullName -eq $newestFailed[0].FullName) { continue }
        if ($d.LastWriteTime -lt $limit) { $out += $d }
    }
    return $out
}

# Deletion in a hidden, detached cmd: a slow HDD (minutes) must not block the deploy,
# and a locked file (Access is denied) is no failure: the husk is retried next deploy.
function Remove-TreeDetached([string]$Path) {
    try {
        Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "rmdir /s /q `"$Path`"" -WindowStyle Hidden | Out-Null
    } catch { Write-Warn "could not start removal of $(Split-Path $Path -Leaf): $($_.Exception.Message)" }
}

function Remove-OldReleases {
    $victims = @(Get-ReleasesToRemove $Releases (Get-CurrentRelease) $KeepReleases)
    foreach ($r in $victims) {
        Remove-TreeDetached $r.FullName
        Write-Log "removing $($r.Name) in the background"
    }
}

# Consistent snapshot of the live database (VACUUM INTO works while the app writes).
function Backup-Database {
    $db = Join-Path $Shared 'data\loker.db'
    if (-not (Test-Path $db)) { return }
    New-Item -ItemType Directory -Force -Path $Backups | Out-Null
    $out = Join-Path $Backups ("pre-deploy-{0}.db" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $script = Join-Path $Repo 'deploy\windows\pm2\backup-db.mjs'
    & node $script $db $out
    if ($LASTEXITCODE -ne 0) { Fail 'database backup failed, nothing was changed' }
    Get-ChildItem $Backups -Filter 'pre-deploy-*.db' | Sort-Object Name -Descending |
        Select-Object -Skip 10 | Remove-Item -Force
    Write-Log "database snapshot: $out"
}

# Warns when the app started but the PLC runtime did not (a known build problem).
function Test-PlcRuntimeLog {
    Start-Sleep -Seconds 2
    $logs = @((Join-Path $Root 'logs\out.log'), (Join-Path $Root 'logs\error.log')) |
        Where-Object { Test-Path $_ }
    $bad = $logs | ForEach-Object { Get-Content $_ -Tail 60 } |
        Where-Object { $_ -match 'PLC runtime not started' } | Select-Object -Last 1
    if ($bad) { Write-Warn "the PLC runtime did not start: $bad" }
}
