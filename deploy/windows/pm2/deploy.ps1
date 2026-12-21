<#
.SYNOPSIS
  Redeploy loker-nx on Windows with pm2.

.DESCRIPTION
  deploy.ps1                 deploy origin/main
  deploy.ps1 -Ref v1.2.0     deploy a branch, tag or commit
  deploy.ps1 -Force          rebuild even when that commit is running

  Steps: fetch, build a NEW release in its own folder (the running app is not
  touched), snapshot the database, move `current` to the new release, restart
  pm2, check health. If the check fails the previous release is restored.
  Optional environment: HEALTH_PATH, HEALTH_TIMEOUT, KEEP_RELEASES, LOKER_ROOT.
  Run with:  powershell -ExecutionPolicy Bypass -File deploy.ps1
  Docs: docs/deploy-windows-pm2.md
#>
[CmdletBinding()]
param(
    [string]$Ref = 'main',
    [switch]$Force
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Get-ScriptsHash {
    $text = (Get-Content (Join-Path $PSScriptRoot 'deploy.ps1') -Raw) + (Get-Content (Join-Path $PSScriptRoot 'lib.ps1') -Raw)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    return [System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash($bytes))
}

function Invoke-Deploy {
    Assert-Tools
    if (-not (Test-Path (Join-Path $Repo '.git'))) { Fail "no repository at $Repo. Run first-run.ps1 first." }
    if (-not (Test-Path (Join-Path $Shared '.env'))) { Fail "missing $Shared\.env. Run first-run.ps1 first." }
    New-Item -ItemType Directory -Force -Path $Releases, (Join-Path $Shared 'data'), (Join-Path $Root 'logs') | Out-Null

    Write-Log "fetching $RepoUrl"
    Invoke-Checked 'git fetch' { git -C $Repo fetch --prune --tags origin }

    # Keep these scripts current: if the clone can fast-forward and the scripts
    # changed, start over with the new ones (once, so it cannot loop).
    if (-not $env:LOKER_REEXEC) {
        $before = Get-ScriptsHash
        & git -C $Repo merge --ff-only origin/main 2>&1 | Out-Null
        $after = Get-ScriptsHash
        if ($before -ne $after) {
            Write-Log 'deploy scripts were updated, restarting with the new version'
            $env:LOKER_REEXEC = '1'
            $self = (Get-Process -Id $PID).Path
            $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'deploy.ps1'), '-Ref', $Ref)
            if ($Force) { $argList += '-Force' }
            & $self @argList
            exit $LASTEXITCODE
        }
    }

    $lockStream = $null
    try {
        try {
            $lockStream = [System.IO.File]::Open((Join-Path $Root '.deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        } catch { Fail 'another deploy or rollback is running' }

        $sha = (& git -C $Repo rev-parse --verify --quiet "origin/$Ref^{commit}") 2>$null
        if (-not $sha) { $sha = (& git -C $Repo rev-parse --verify --quiet "$Ref^{commit}") 2>$null }
        if (-not $sha) { Fail "unknown ref '$Ref'" }
        $sha = ([string]($sha | Select-Object -First 1)).Trim()
        $short = $sha.Substring(0, 8)

        $previous = Get-CurrentRelease
        if ($previous -and (Split-Path $previous -Leaf).EndsWith("-$short") -and -not $Force) {
            Write-Log "commit $short is already running (-Force to rebuild)"
            return
        }

        $release = Join-Path $Releases ("{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $short)
        $port = Get-AppPort
        Write-Log "deploying $Ref ($short) as $(Split-Path $release -Leaf)"

        $switched = $false
        try {
            New-Item -ItemType Directory -Force -Path $release | Out-Null
            $tar = Join-Path $env:TEMP "loker-$short.tar"
            Invoke-Checked 'git archive' { git -C $Repo archive --format=tar -o $tar $sha }
            Invoke-Checked 'unpack' { tar -xf $tar -C $release }
            Remove-Item $tar -Force -ErrorAction SilentlyContinue

            Push-Location $release
            try {
                Write-Log 'installing dependencies'
                Invoke-Checked 'pnpm install' { pnpm install --frozen-lockfile --prefer-offline }
                Write-Log 'building (this takes a minute)'
                Invoke-Checked 'build' { pnpm nx run '@loker/web:build' }
            } finally { Pop-Location }
            if (-not (Test-Path (Join-Path $release 'apps\web\.next\BUILD_ID'))) { Fail 'build produced no .next\BUILD_ID' }
            # The build cache (about 75 MB) is only for the next build; the app does not read it.
            Remove-Tree (Join-Path $release 'apps\web\.next\cache')

            Backup-Database

            Write-Log 'switching to the new release'
            Switch-Current $release
            $switched = $true
            Invoke-Pm2Apply

            if (Test-Health $port) {
                Write-Log "healthy on port ${port}: $(Split-Path $release -Leaf)"
                Test-PlcRuntimeLog
                Remove-OldReleases
                & pm2 status $AppName
                return
            }

            Write-Warn 'health check failed, restoring the previous release'
            & pm2 logs $AppName --nostream --lines 30 2>&1 | Out-Host
            if ($previous -and (Test-Path $previous)) {
                Switch-Current $previous
                Invoke-Pm2Apply
                if (Test-Health $port) { Write-Log "previous release restored: $(Split-Path $previous -Leaf)" }
                else { Write-Warn "the previous release is not healthy either, check: pm2 logs $AppName" }
            } else {
                Write-Warn 'there was no previous release to go back to'
            }
            Move-Item $release "$release.failed" -ErrorAction SilentlyContinue
            Fail 'deploy failed; the release is kept as *.failed for inspection'
        } catch {
            if (-not $switched -and (Test-Path $release)) {
                Remove-Tree $release
                Write-Warn 'the running release was not touched'
            }
            throw
        }
    } finally {
        if ($lockStream) { $lockStream.Dispose() }
    }
}

try {
    Invoke-Deploy
    exit 0
} catch {
    Write-Unexpected $_
    exit 1
}
