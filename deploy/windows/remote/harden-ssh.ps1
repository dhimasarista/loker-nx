<#
.SYNOPSIS
  Turn off ssh password login on the Windows server, but only when a key is in place.

.DESCRIPTION
  Run ON THE SERVER, in PowerShell as administrator:
    powershell -ExecutionPolicy Bypass -File harden-ssh.ps1            apply
    powershell -ExecutionPolicy Bypass -File harden-ssh.ps1 -Rollback  put the newest backup back

  Apply does, in this order, and stops at the first problem without changing anything:
    1. checks that C:\ProgramData\ssh\administrators_authorized_keys has at least one valid key,
    2. copies sshd_config to sshd_config.bak-<time>,
    3. sets "PasswordAuthentication no" (above any Match block),
    4. validates the result with `sshd -t`; on an error the backup is restored,
    5. restarts the sshd service; if it does not come back the backup is restored.
  Keep your current ssh session open and test the key login from a NEW window before
  you close it. Rollback (or editing sshd_config by hand on the server) re-enables passwords.
  Nothing else is touched: no key is added or removed, no firewall rule changes.
  Docs: docs/deploy-windows-remote.md
#>
[CmdletBinding()]
param(
    [switch]$Rollback,
    [string]$SshDir = (Join-Path $env:ProgramData 'ssh')
)

$ErrorActionPreference = 'Stop'
$Config = Join-Path $SshDir 'sshd_config'
$Keys = Join-Path $SshDir 'administrators_authorized_keys'
$Sshd = Join-Path $env:SystemRoot 'System32\OpenSSH\sshd.exe'
$KeyGen = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh-keygen.exe'

function Write-Step([string]$m) { Write-Host "[harden-ssh] $m" -ForegroundColor Cyan }
function Stop-Here([string]$m) { Write-Host "[harden-ssh] STOP: $m" -ForegroundColor Red; exit 1 }

function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Restart-SshdChecked {
    Restart-Service sshd
    Start-Sleep -Seconds 2
    return ((Get-Service sshd).Status -eq 'Running')
}

function Restore-Backup([string]$BackupPath) {
    Copy-Item -Path $BackupPath -Destination $Config -Force
    if (-not (Restart-SshdChecked)) { Stop-Here "sshd did not start after restoring $BackupPath; fix $Config by hand and run: Start-Service sshd" }
}

if (-not (Test-Admin)) { Stop-Here 'run this in PowerShell as administrator' }
if (-not (Test-Path $Config)) { Stop-Here "no $Config" }
if (-not (Test-Path $Sshd)) { Stop-Here "no $Sshd" }

if ($Rollback) {
    $latest = Get-ChildItem $SshDir -Filter 'sshd_config.bak-*' | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $latest) { Stop-Here 'no sshd_config.bak-* backup found' }
    Write-Step "restoring $($latest.Name)"
    Restore-Backup $latest.FullName
    Write-Step 'done: password login is back to what it was before harden-ssh.ps1'
    exit 0
}

# 1. A usable key must exist, otherwise turning passwords off locks you out.
if (-not (Test-Path $Keys)) { Stop-Here "$Keys does not exist; no key login is possible, not changing anything" }
$valid = 0
foreach ($line in (Get-Content $Keys | Where-Object { $_.Trim() -and -not $_.TrimStart().StartsWith('#') })) {
    $tmp = [System.IO.Path]::GetTempFileName()
    try {
        Set-Content -Path $tmp -Value $line -Encoding ascii
        & $KeyGen -l -f $tmp 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) { $valid++ }
    } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
if ($valid -lt 1) { Stop-Here "no valid public key in $Keys, not changing anything" }
Write-Step "$valid valid key(s) in administrators_authorized_keys"

$text = Get-Content $Config -Raw
if ($text -match '(?m)^\s*PasswordAuthentication\s+no\b') {
    Write-Step 'PasswordAuthentication is already no; nothing to do'
    exit 0
}

# 2. Backup.
$backup = "$Config.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item $Config $backup
Write-Step "backup: $backup"

# 3. Edit: drop every PasswordAuthentication line (also commented defaults), add one before the first Match.
$lines = @(Get-Content $Config | Where-Object { $_ -notmatch '^\s*#?\s*PasswordAuthentication\s' })
$matchAt = -1
for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match '^\s*Match\s') { $matchAt = $i; break } }
if ($matchAt -lt 0) { $new = $lines + 'PasswordAuthentication no' }
else { $new = @($lines | Select-Object -First $matchAt) + 'PasswordAuthentication no' + '' + @($lines | Select-Object -Skip $matchAt) }
[System.IO.File]::WriteAllText($Config, (($new -join "`r`n") + "`r`n"), (New-Object System.Text.UTF8Encoding $false))

# 4. Validate.
& $Sshd -t -f $Config 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -ne 0) {
    Copy-Item $backup $Config -Force
    Stop-Here 'sshd -t rejected the new config; the backup was put back, nothing changed'
}

# 5. Restart.
Write-Step 'restarting sshd (your current session may drop; the key login must still work)'
if (-not (Restart-SshdChecked)) {
    Write-Host '[harden-ssh] sshd did not start, restoring the backup' -ForegroundColor Red
    Restore-Backup $backup
    Stop-Here 'restored the old config'
}
Write-Step 'done: password login is off. Test the key login from a NEW window now.'
Write-Step "to undo: powershell -ExecutionPolicy Bypass -File harden-ssh.ps1 -Rollback   (backup: $backup)"
exit 0
