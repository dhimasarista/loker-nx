# Guard untuk service Cloudflared. Dijalankan Task Scheduler (SYSTEM) tiap 2 menit.
# Hanya menyentuh service Cloudflared. Tidak membaca atau mencetak token.
# Kesehatan = endpoint /ready di metrics lokal cloudflared (readyConnections >= 1).
$ErrorActionPreference = 'Stop'

$ServiceName = 'Cloudflared'
$Dir         = 'C:\ProgramData\LokerGuard'
$LogFile     = Join-Path $Dir 'guard.log'
$StateFile   = Join-Path $Dir 'state.json'
$MaxLogBytes = 1MB
$PendingLimitSec = 90   # StartPending/StopPending lebih lama dari ini dianggap macet
$GraceSec        = 180  # proses baru: health check belum dihitung
$MaxFailures     = 3    # restart saat gagal berturut-turut lebih dari ini
$ReadyTimeoutSec = 5
$StartWaitSec    = 30
$Sc = Join-Path $env:SystemRoot 'System32\sc.exe'

function Write-GuardLog([string]$Message) {
    try {
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -ge $MaxLogBytes) {
            if (Test-Path "$LogFile.1") { Move-Item "$LogFile.1" "$LogFile.2" -Force }
            Move-Item $LogFile "$LogFile.1" -Force
        }
        $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
        Add-Content -Path $LogFile -Value $line -Encoding ASCII
    } catch { }
}

function Read-State {
    $s = [pscustomobject]@{ failures = 0; pendingSince = $null }
    try {
        if (Test-Path $StateFile) {
            $j = Get-Content $StateFile -Raw | ConvertFrom-Json
            $s.failures = [int]$j.failures
            $s.pendingSince = $j.pendingSince
        }
    } catch { }
    return $s
}

function Save-State($State) {
    try { $State | ConvertTo-Json | Set-Content -Path $StateFile -Encoding ASCII } catch { }
}

function Get-ServiceInfo {
    return Get-CimInstance Win32_Service -Filter "Name='$ServiceName'"
}

# Matikan proses macet milik service ini saja (PID dari service manager, nama dicek).
function Stop-StuckProcess($ProcessId) {
    if (-not $ProcessId) { return }
    $p = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'cloudflared') { Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue }
}

function Start-CloudflaredService {
    & $Sc start $ServiceName | Out-Null
    $deadline = (Get-Date).AddSeconds($StartWaitSec)
    while ((Get-Date) -lt $deadline) {
        $s = Get-ServiceInfo
        if ($s -and $s.State -eq 'Running') { return $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Restart-Cloudflared($ProcessId, [string]$Reason) {
    $s = Get-ServiceInfo
    if ($s -and $s.State -eq 'Running') {
        & $Sc stop $ServiceName | Out-Null
        $deadline = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadline -and (Get-ServiceInfo).State -ne 'Stopped') { Start-Sleep -Seconds 1 }
    }
    Stop-StuckProcess $ProcessId
    Stop-StuckProcess (Get-ServiceInfo).ProcessId
    Start-Sleep -Seconds 2
    $ok = Start-CloudflaredService
    $result = if ($ok) { 'Running' } else { 'not Running yet' }
    Write-GuardLog ("{0}: restart service, result={1}" -f $Reason, $result)
}

# Port metrics lokal ditemukan dari socket Listen milik proses (cloudflared memilih 20241 dst).
function Test-TunnelReady($ProcessId) {
    try {
        $port = (Get-NetTCPConnection -OwningProcess $ProcessId -State Listen -ErrorAction Stop |
            Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -First 1).LocalPort
        if (-not $port) { return $false }
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec $ReadyTimeoutSec -Uri "http://127.0.0.1:$port/ready"
        if ($r.StatusCode -ne 200) { return $false }
        return ([int](($r.Content | ConvertFrom-Json).readyConnections) -ge 1)
    } catch { return $false }
}

if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir -Force | Out-Null }

try {
    $svc = Get-ServiceInfo
    if (-not $svc) { Write-GuardLog 'service Cloudflared tidak ada, tidak melakukan apa-apa'; exit 0 }
    if ($svc.StartMode -eq 'Disabled') { exit 0 }

    $state = Read-State
    $now = Get-Date

    if ($svc.State -eq 'Stopped') {
        $state.failures = 0; $state.pendingSince = $null
        Save-State $state
        $ok = Start-CloudflaredService
        $result = if ($ok) { 'Running' } else { 'not Running yet' }
        Write-GuardLog ("service Stopped: start, result={0}" -f $result)
    }
    elseif ($svc.State -like '*Pending') {
        if (-not $state.pendingSince) {
            $state.pendingSince = $now.ToString('o'); Save-State $state
        } else {
            $age = ($now - [datetime]$state.pendingSince).TotalSeconds
            if ($age -gt $PendingLimitSec) {
                $state.pendingSince = $null; $state.failures = 0; Save-State $state
                Restart-Cloudflared $svc.ProcessId ("service {0} {1:N0}s" -f $svc.State, $age)
            }
        }
    }
    elseif ($svc.State -eq 'Running') {
        $state.pendingSince = $null
        $proc = $null
        if ($svc.ProcessId) { $proc = Get-Process -Id $svc.ProcessId -ErrorAction SilentlyContinue }
        if (-not $proc) {
            $state.failures = 0; Save-State $state
            Restart-Cloudflared $svc.ProcessId 'service Running tanpa proses'
        }
        elseif (($now - $proc.StartTime).TotalSeconds -lt $GraceSec) {
            Save-State $state
        }
        elseif (Test-TunnelReady $svc.ProcessId) {
            $state.failures = 0; Save-State $state
        }
        else {
            $state.failures = [int]$state.failures + 1
            if ($state.failures -gt $MaxFailures) {
                $n = $state.failures; $state.failures = 0; Save-State $state
                Restart-Cloudflared $svc.ProcessId ("tunnel tidak ready {0}x berturut-turut" -f $n)
            } else {
                Save-State $state
            }
        }
    }
} catch {
    Write-GuardLog ("error: {0}" -f ($_.Exception.Message -replace 'eyJ\S+', '<redacted>'))
    exit 1
}
exit 0
