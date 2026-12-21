<#
.SYNOPSIS
  First installation of loker-nx on Windows with pm2, on port 3000.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File first-run.ps1 -AdminEmail admin@contoh.com

.DESCRIPTION
  Creates the folders under LOKER_ROOT (default C:\loker-app), a shared\.env
  with a random admin password (printed ONCE), clones the repository, runs the
  first deploy and saves the pm2 list.

  Options:
    -Port 3000            port of the app
    -HostnameBind <addr>  address to listen on (default 0.0.0.0; 127.0.0.1 behind a proxy)
    -PublicBaseUrl <url>  public address (https://... makes the session cookie Secure)
    -TrustProxy           read the client IP from a proxy on this machine
    -Driver simulated|s7  PLC mode (simulated needs no PLC; s7 = Siemens S7, set S7_HOST on /app/system)
    -OpenFirewall         allow inbound TCP on the port from the local subnet (needs administrator)
    -AutostartTask        register a task that runs `pm2 resurrect` at logon (may need administrator)
  Docs: docs/deploy-windows-pm2.md
#>
[CmdletBinding()]
param(
    [string]$AdminEmail = 'admin@loker.local',
    [string]$AdminName = 'Admin',
    [int]$Port = 3000,
    [string]$HostnameBind = '',
    [string]$PublicBaseUrl = '',
    [switch]$TrustProxy,
    [ValidateSet('simulated', 's7')]
    [string]$Driver = 'simulated',
    [string]$Ref = 'main',
    [switch]$OpenFirewall,
    [switch]$AutostartTask
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function New-RandomPassword {
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $text = [Convert]::ToBase64String($bytes) -replace '[/+=]', ''
    return $text.Substring(0, 20)
}

function Invoke-FirstRun {
    Assert-Tools
    New-Item -ItemType Directory -Force -Path $Releases, (Join-Path $Shared 'data'), (Join-Path $Root 'logs') | Out-Null

    if (-not (Test-Path (Join-Path $Repo '.git'))) {
        Write-Log "cloning $RepoUrl"
        Invoke-Checked 'git clone' { git clone $RepoUrl $Repo }
    } else {
        Write-Log "repository already at $Repo"
    }

    $envFile = Join-Path $Shared '.env'
    if (Test-Path $envFile) {
        Write-Log "keeping the existing $envFile"
    } else {
        $password = New-RandomPassword
        $dbPath = ((Join-Path $Shared 'data\loker.db') -replace '\\', '/')
        $lines = @(
            "# loker-nx settings, written by first-run.ps1 on $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mmZ'))",
            "ADMIN_EMAIL=$AdminEmail",
            "ADMIN_PASSWORD=$password",
            "ADMIN_NAME=$AdminName",
            "PORT=$Port",
            "LOKER_DB_PATH=$dbPath",
            "DRIVER=$Driver",
            'SEED_LOCKERS=6'
        )
        if ($HostnameBind) { $lines += "HOSTNAME=$HostnameBind" }
        if ($PublicBaseUrl) { $lines += "PUBLIC_BASE_URL=$PublicBaseUrl" }
        if ($TrustProxy) { $lines += 'TRUST_PROXY=true' }
        # UTF-8 without a BOM: a BOM would corrupt the first variable name.
        [System.IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding $false))
        Write-Host ''
        Write-Host '  Admin login (shown only once, change it on the Akun page):'
        Write-Host "    email:    $AdminEmail"
        Write-Host "    password: $password"
        Write-Host ''
    }

    $self = Join-Path $PSScriptRoot 'deploy.ps1'
    $shell = (Get-Process -Id $PID).Path
    & $shell -NoProfile -ExecutionPolicy Bypass -File $self -Ref $Ref
    if ($LASTEXITCODE -ne 0) { Fail 'the first deploy failed' }

    & pm2 save 2>&1 | Out-Null

    if ($OpenFirewall) {
        $rule = "Loker Web $Port (LAN)"
        & netsh advfirewall firewall show rule name="$rule" 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Log "firewall rule '$rule' already exists"
        } else {
            & netsh advfirewall firewall add rule name="$rule" dir=in action=allow protocol=TCP localport=$Port remoteip=localsubnet profile=any | Out-Null
            if ($LASTEXITCODE -eq 0) { Write-Log "firewall: inbound TCP $Port allowed from the local subnet only" }
            else { Write-Warn 'could not add the firewall rule (run PowerShell as administrator, or add it by hand)' }
        }
    }

    if ($AutostartTask) {
        try {
            $pm2 = (Get-Command pm2).Source
            $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$pm2`" resurrect"
            $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
            Register-ScheduledTask -TaskName 'Loker pm2 resurrect' -Action $action -Trigger $trigger -Force | Out-Null
            Write-Log "autostart: 'Loker pm2 resurrect' runs at logon of $env:USERNAME"
        } catch {
            Write-Warn "could not register the autostart task ($($_.Exception.Message)). Run PowerShell as administrator and repeat with -AutostartTask."
        }
    }

    Write-Log "app is running under pm2 as '$AppName' on port $(Get-AppPort)"
    Write-Host ''
    Write-Host "  Later updates:  powershell -ExecutionPolicy Bypass -File $Repo\deploy\windows\pm2\deploy.ps1"
    Write-Host "  Rollback:       powershell -ExecutionPolicy Bypass -File $Repo\deploy\windows\pm2\rollback.ps1"
    if (-not $AutostartTask) {
        Write-Host '  After a reboot pm2 does not start by itself. Re-run first-run.ps1 -AutostartTask (administrator)'
        Write-Host '  or run `pm2 resurrect` by hand. For a kiosk PC use deploywindowshmiinstall-kiosk.ps1 (starts at boot).'
    }
}

try {
    Invoke-FirstRun
    exit 0
} catch {
    Write-Unexpected $_
    exit 1
}
