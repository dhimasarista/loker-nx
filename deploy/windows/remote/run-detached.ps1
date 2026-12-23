<#
.SYNOPSIS
  Runs one deploy script in the background on the server and logs everything.

.DESCRIPTION
  Started by the scheduled task 'Loker Deploy' (registered by deploy-remote.ps1).
  A task runs outside the ssh session, so closing ssh or the laptop does not
  stop it, and the pm2 daemon it starts is not killed when the session ends.
  The last line of the log is always:  LOKER-EXIT <code>
  Not meant to be run by hand; use deploy-remote.ps1 or deploy-here.cmd.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('deploy', 'rollback', 'first-run', 'here')][string]$Kind,
    [Parameter(Mandatory)][string]$Log,
    [string]$ArgLine = '',
    [string]$EnvLine = '',
    [string]$Root = 'C:\loker-app'
)

$ErrorActionPreference = 'Continue'
$code = 99
$writer = $null
# The build starves the app on a slow disk: lower this process, children inherit it.
try { (Get-Process -Id $PID).PriorityClass = 'BelowNormal' } catch { }
try {
    New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
    $stream = [System.IO.File]::Open($Log, 'Append', 'Write', 'ReadWrite')
    $writer = New-Object System.IO.StreamWriter($stream, (New-Object System.Text.UTF8Encoding $false))
    $writer.AutoFlush = $true

    # KEY=VALUE;KEY=VALUE, only the HEALTH_* and KEEP_RELEASES overrides are accepted.
    foreach ($pair in ($EnvLine -split ';' | Where-Object { $_ })) {
        $k, $v = $pair -split '=', 2
        if ($k -notmatch '^(HEALTH_PATH|HEALTH_TIMEOUT|KEEP_RELEASES)$') { throw "env override '$k' is not allowed" }
        Set-Item -Path "Env:$k" -Value $v
    }

    $pm2Dir = Join-Path $Root 'repo\deploy\windows\pm2'
    $target = switch ($Kind) {
        'deploy'    { Join-Path $pm2Dir 'deploy.ps1' }
        'rollback'  { Join-Path $pm2Dir 'rollback.ps1' }
        'first-run' { Join-Path $pm2Dir 'first-run.ps1' }
        'here'      { Join-Path $Root 'repo\deploy\windows\remote\deploy-here.cmd' }
    }
    if (-not (Test-Path $target)) { throw "missing $target" }

    $writer.WriteLine(("{0} start kind={1} args='{2}' user={3}" -f (Get-Date -Format 's'), $Kind, $ArgLine, $env:USERNAME))
    $argList = @($ArgLine -split ' ' | Where-Object { $_ })
    if ($Kind -eq 'here') {
        $env:LOKER_NOPAUSE = '1'
        & cmd.exe /c $target @argList 2>&1 | ForEach-Object { $writer.WriteLine("$_") }
    } else {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $target @argList 2>&1 |
            ForEach-Object { $writer.WriteLine("$_") }
    }
    $code = $LASTEXITCODE
    $writer.WriteLine(("{0} end" -f (Get-Date -Format 's')))
} catch {
    if ($writer) { $writer.WriteLine("wrapper error: $($_.Exception.Message)") }
    $code = 99
} finally {
    if ($writer) {
        $writer.WriteLine("LOKER-EXIT $code")
        $writer.Dispose()
    }
}
exit $code
