<#
.SYNOPSIS
  Go back to an earlier release (instant: no build, only a junction and a restart).

.DESCRIPTION
  rollback.ps1                          previous release
  rollback.ps1 -Target <name-or-sha>    a specific release (see -List)
  rollback.ps1 -List                    show releases and database snapshots
  rollback.ps1 -RestoreDb -Yes          ALSO restore the newest pre-deploy database snapshot
  rollback.ps1 -RestoreDb -Snapshot <file> -Yes
                                        restore a specific snapshot. Everything written
                                        after that snapshot is lost.

  Releases are code only. Migrations only add things, so older code normally
  runs on a newer database; restore a snapshot only if it does not.
  Docs: docs/deploy-windows-pm2.md
#>
[CmdletBinding()]
param(
    [string]$Target = '',
    [switch]$List,
    [switch]$RestoreDb,
    [string]$Snapshot = '',
    [switch]$Yes
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Invoke-Rollback {
    Assert-Tools
    if (-not (Test-Path $Releases)) { Fail "no releases at $Releases" }
    $current = Get-CurrentRelease

    if ($List) {
        Write-Host 'Releases (newest first, * = running):'
        foreach ($r in (Get-Releases)) {
            $mark = if ($r.FullName.TrimEnd('\') -eq $current) { '*' } else { ' ' }
            Write-Host "  $mark $($r.Name)"
        }
        Write-Host 'Database snapshots:'
        if (Test-Path $Backups) {
            Get-ChildItem $Backups -Filter '*.db' | Sort-Object LastWriteTime -Descending | Select-Object -First 10 |
                ForEach-Object { Write-Host "    $($_.FullName)" }
        }
        return
    }

    $lockStream = $null
    try {
        try {
            $lockStream = [System.IO.File]::Open((Join-Path $Root '.deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        } catch { Fail 'another deploy or rollback is running' }

        $dest = $null
        if ($Target) {
            $dest = Get-Releases | Where-Object { $_.Name -like "*$Target*" } | Select-Object -First 1
            if (-not $dest) { Fail "no release matches '$Target' (try -List)" }
        } else {
            $dest = Get-Releases | Where-Object { -not $_.Name.EndsWith('.failed') -and $_.FullName.TrimEnd('\') -ne $current } |
                Select-Object -First 1
            if (-not $dest) { Fail 'there is no earlier release to go back to' }
        }
        if ($dest.FullName.TrimEnd('\') -eq $current) { Fail 'that release is already running' }
        if (-not (Test-Path (Join-Path $dest.FullName 'apps\web\.next\BUILD_ID'))) { Fail "$($dest.Name) has no build" }

        $port = Get-AppPort

        if ($RestoreDb) {
            if (-not $Yes) { Fail '-RestoreDb replaces the live database; add -Yes to confirm' }
            if (-not $Snapshot) {
                $latest = Get-ChildItem $Backups -Filter 'pre-deploy-*.db' -ErrorAction SilentlyContinue |
                    Sort-Object Name -Descending | Select-Object -First 1
                if ($latest) { $Snapshot = $latest.FullName }
            }
            if (-not $Snapshot -or -not (Test-Path $Snapshot)) { Fail 'no database snapshot found' }
            Write-Log "stopping $AppName and restoring $(Split-Path $Snapshot -Leaf)"
            & pm2 stop $AppName 2>&1 | Out-Null
            $live = Join-Path $Shared 'data\loker.db'
            if (Test-Path $live) {
                Copy-Item $live (Join-Path $Backups ("before-restore-{0}.db" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))) -Force
            }
            Remove-Item "$live-wal", "$live-shm" -Force -ErrorAction SilentlyContinue
            Copy-Item $Snapshot $live -Force
        }

        Write-Log "switching to $($dest.Name)"
        Switch-Current $dest.FullName
        Invoke-Pm2Apply
        if (Test-Health $port) {
            Write-Log "healthy on port ${port}: $($dest.Name)"
            & pm2 status $AppName
        } else {
            & pm2 logs $AppName --nostream --lines 30 2>&1 | Out-Host
            Fail "the release did not become healthy; check: pm2 logs $AppName"
        }
    } finally {
        if ($lockStream) { $lockStream.Dispose() }
    }
}

try {
    Invoke-Rollback
    exit 0
} catch {
    Write-Unexpected $_
    exit 1
}
