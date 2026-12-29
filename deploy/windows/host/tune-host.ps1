<#
.SYNOPSIS
  Tuning ringan host Windows 10/11 untuk mesin loker-nx (Node + pm2 + kiosk HMI).

.DESCRIPTION
  Hanya perubahan aman dan bisa dibatalkan. Tidak reboot, tidak install/uninstall,
  tidak menyentuh jaringan, SSH, firewall, akun user, maupun C:\loker-app.

  -Audit        (default) hanya membaca: tampilkan fakta mesin dan apa yang akan diubah.
  -Apply        terapkan. Sebelum mengubah apa pun, state lama ditulis ke
                <StateDir>\before-<timestamp>.json. Boleh dijalankan ulang (idempotent):
                item yang sudah sesuai dilewati, file before baru hanya dibuat bila ada
                yang berubah. Gabungkan dengan -WhatIf untuk dry run.
  -Undo <file>  kembalikan semua yang tercatat di file before. -Only membatasi jenis
                item: startup, task, service, reg, power, hibernate, defender.

  Harus dijalankan sebagai Administrator. Kompatibel PowerShell 5.1 dan 7.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Audit,
    [switch]$Apply,
    [string]$Undo,
    [string[]]$Only,
    [string]$StateDir = (Join-Path $env:USERPROFILE 'loker-host-optimize')
)

$ErrorActionPreference = 'Stop'
$script:Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$script:LogFile = $null

# ---------------------------------------------------------------- konfigurasi

$LokerPaths = @('C:\loker-app', (Join-Path $env:USERPROFILE '.pm2'))
$TempMaxAgeDays = 2
$DisplayIdleSec = 900

# Entry startup yang dimatikan (mekanisme sama dengan Task Manager: StartupApproved).
$StartupTargets = @(
    @{ Approved = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32'
       Name = 'Adobe ARM'
       Source = { $null -ne (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run' -Name 'Adobe ARM' -ErrorAction SilentlyContinue) } },
    @{ Approved = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32'
       Name = 'LatestTIAAdminNotifier'
       Source = { $null -ne (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run' -Name 'LatestTIAAdminNotifier' -ErrorAction SilentlyContinue) } },
    @{ Approved = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
       Name = 'UMTrayicon.exe'
       Source = { Test-Path (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\StartUp\UMTrayicon.exe') } }
)

# Scheduled task logon/boot pihak ketiga (nama boleh berakhiran wildcard).
$TaskTargets = @(
    @{ Path = '\'; Name = 'ASUS Update Checker 2.0' },
    @{ Path = '\'; Name = 'OneDrive Startup Task-*' }
)

# Service -> Manual (bukan Disabled). StopNow: dihentikan sekarang juga.
$ServiceTargets = @('DiagTrack', 'MapsBroker', 'Fax', 'RetailDemo', 'XblAuthManager',
    'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc', 'WerSvc', 'WSearch')
$ServiceSsdOnly = @('SysMain')
$ServiceStopNow = @('DiagTrack', 'WSearch')

# Registry. Type: DWord | String
$HKCU = 'HKCU:\Software\Microsoft\Windows\CurrentVersion'
$CDM = "$HKCU\ContentDeliveryManager"
$RegTargets = @(
    @{ P = "$HKCU\Explorer\VisualEffects"; N = 'VisualFXSetting'; T = 'DWord'; V = 2 },
    @{ P = "$HKCU\Themes\Personalize"; N = 'EnableTransparency'; T = 'DWord'; V = 0 },
    @{ P = 'HKCU:\Control Panel\Desktop\WindowMetrics'; N = 'MinAnimate'; T = 'String'; V = '0' },
    @{ P = "$HKCU\Explorer\Advanced"; N = 'TaskbarAnimations'; T = 'DWord'; V = 0 },
    @{ P = "$HKCU\Explorer\Advanced"; N = 'Start_IrisRecommendations'; T = 'DWord'; V = 0 },
    @{ P = "$HKCU\Feeds"; N = 'ShellFeedsTaskbarViewMode'; T = 'DWord'; V = 2 },
    @{ P = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Windows Feeds'; N = 'EnableFeeds'; T = 'DWord'; V = 0 },
    @{ P = "$HKCU\BackgroundAccessApplications"; N = 'GlobalUserDisabled'; T = 'DWord'; V = 1 },
    @{ P = "$HKCU\Search"; N = 'BackgroundAppGlobalToggle'; T = 'DWord'; V = 0 },
    @{ P = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\CloudContent'; N = 'DisableWindowsConsumerFeatures'; T = 'DWord'; V = 1 },
    @{ P = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization'; N = 'DODownloadMode'; T = 'DWord'; V = 0 },
    @{ P = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'; N = 'ActiveHoursStart'; T = 'DWord'; V = 6 },
    @{ P = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'; N = 'ActiveHoursEnd'; T = 'DWord'; V = 23 },
    @{ P = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'; N = 'NoAutoRebootWithLoggedOnUsers'; T = 'DWord'; V = 1 }
)
foreach ($n in 'SubscribedContent-338387Enabled', 'SubscribedContent-338388Enabled',
    'SubscribedContent-338389Enabled', 'SubscribedContent-338393Enabled',
    'SubscribedContent-353694Enabled', 'SubscribedContent-353696Enabled',
    'SubscribedContent-310093Enabled', 'SystemPaneSuggestionsEnabled',
    'SoftLandingEnabled', 'ContentDeliveryAllowed', 'OemPreInstalledAppsEnabled',
    'PreInstalledAppsEnabled', 'SilentInstalledAppsEnabled') {
    $RegTargets += @{ P = $CDM; N = $n; T = 'DWord'; V = 0 }
}

# Power (AC saja, desktop). Id: sub-group GUID, setting GUID. Nilai dalam detik / 0 = tidak pernah.
$PowerTargets = @(
    @{ Name = 'sleep-after'; Sub = '238c9fa8-0aad-41ed-83f4-97be242c8f20'; Set = '29f6c1db-86da-48c5-9fdb-f2b67b1f44da'; V = 0 },
    @{ Name = 'hibernate-after'; Sub = '238c9fa8-0aad-41ed-83f4-97be242c8f20'; Set = '9d7815a6-7ee4-497e-8888-515a05f02364'; V = 0 },
    @{ Name = 'disk-off-after'; Sub = '0012ee47-9041-4b5d-9b77-535fba8b1442'; Set = '6738e2c4-e8a5-4a42-b16a-e040e769756e'; V = 0 },
    @{ Name = 'usb-selective-suspend'; Sub = '2a737441-1930-4402-8d77-b2bebba308a3'; Set = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'; V = 0 },
    @{ Name = 'display-off-after'; Sub = '7516b95f-f776-4464-8c53-06167f40cc99'; Set = '3c0bc021-c8a8-4e07-a973-6b14cbcb2b7e'; V = $DisplayIdleSec; Sane = $true }
)

# ---------------------------------------------------------------- util

function Write-Log([string]$Tag, [string]$Msg) {
    $line = '[{0}] {1}' -f $Tag, $Msg
    Write-Host $line
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $line -Encoding UTF8 }
}

function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-RegValue([string]$Path, [string]$Name) {
    $out = @{ Exists = $false; Value = $null; Kind = $null }
    if (-not (Test-Path -LiteralPath $Path)) { return $out }
    $key = Get-Item -LiteralPath $Path
    if ($key.GetValueNames() -notcontains $Name) { return $out }
    $out.Exists = $true
    $out.Value = $key.GetValue($Name, $null, 'DoNotExpandEnvironmentNames')
    $out.Kind = [string]$key.GetValueKind($Name)
    $out
}

function Set-RegValue([string]$Path, [string]$Name, [string]$Type, $Value) {
    if (-not (Test-Path -LiteralPath $Path)) { New-Item -Path $Path -Force | Out-Null }
    New-ItemProperty -LiteralPath $Path -Name $Name -PropertyType $Type -Value $Value -Force | Out-Null
}

function Get-PowerValue([string]$Scheme, [string]$Sub, [string]$Set) {
    $hex = @(powercfg /q $Scheme $Sub $Set | Where-Object { $_ -match '0x[0-9a-fA-F]{8}' })
    if ($hex.Count -lt 2) { return $null }
    $ac = [Convert]::ToInt64(([regex]::Match($hex[-2], '0x[0-9a-fA-F]{8}').Value), 16)
    [int]$ac
}

function Get-ActiveScheme { ([regex]::Match((powercfg /getactivescheme), '[0-9a-fA-F-]{36}')).Value }

function Test-SystemDiskIsSsd {
    try {
        $part = Get-Partition -DriveLetter C
        $disk = Get-PhysicalDisk | Where-Object { $_.DeviceId -eq [string]$part.DiskNumber } | Select-Object -First 1
        return ($disk.MediaType -eq 'SSD')
    } catch { return $false }
}

# ---------------------------------------------------------------- rencana

function Get-Plan {
    $plan = New-Object System.Collections.ArrayList

    foreach ($t in $StartupTargets) {
        if (-not (& $t.Source)) { continue }
        $cur = Get-RegValue $t.Approved $t.Name
        $disabled = $cur.Exists -and (($cur.Value[0] -band 1) -eq 1)
        [void]$plan.Add(@{ Kind = 'startup'; Id = $t.Name; Path = $t.Approved; Existed = $cur.Exists
                Bytes = $(if ($cur.Exists) { [int[]]$cur.Value } else { @() }); Pending = (-not $disabled) })
    }

    foreach ($t in $TaskTargets) {
        $task = Get-ScheduledTask -TaskPath $t.Path -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like $t.Name } | Select-Object -First 1
        if (-not $task) { continue }
        [void]$plan.Add(@{ Kind = 'task'; Id = $task.TaskName; Path = $task.TaskPath
                WasEnabled = ($task.State -ne 'Disabled'); Pending = ($task.State -ne 'Disabled') })
    }

    $names = @($ServiceTargets)
    if (Test-SystemDiskIsSsd) { $names += $ServiceSsdOnly }
    foreach ($n in $names) {
        $svc = Get-CimInstance Win32_Service -Filter "Name='$n'" -ErrorAction SilentlyContinue
        if (-not $svc) { continue }
        $delayed = (Get-RegValue "HKLM:\SYSTEM\CurrentControlSet\Services\$n" 'DelayedAutostart')
        $mode = $svc.StartMode
        if ($mode -eq 'Auto' -and $delayed.Exists -and $delayed.Value -eq 1) { $mode = 'DelayedAuto' }
        [void]$plan.Add(@{ Kind = 'service'; Id = $n; StartMode = $mode; WasRunning = ($svc.State -eq 'Running')
                Pending = ($mode -notin @('Manual', 'Disabled')) -or (($ServiceStopNow -contains $n) -and $svc.State -eq 'Running') })
    }

    foreach ($r in $RegTargets) {
        $cur = Get-RegValue $r.P $r.N
        [void]$plan.Add(@{ Kind = 'reg'; Id = "$($r.P)\$($r.N)"; Path = $r.P; Name = $r.N; Type = $r.T; New = $r.V
                Existed = $cur.Exists; OldKind = $cur.Kind; Old = $cur.Value
                Pending = (-not $cur.Exists) -or ("$($cur.Value)" -ne "$($r.V)") })
    }

    $scheme = Get-ActiveScheme
    foreach ($p in $PowerTargets) {
        $cur = Get-PowerValue $scheme $p.Sub $p.Set
        if ($null -eq $cur) { continue }
        $want = $p.V
        if ($p.Sane -and $cur -gt 0 -and $cur -le 1800) { $want = $cur }
        [void]$plan.Add(@{ Kind = 'power'; Id = $p.Name; Scheme = $scheme; Sub = $p.Sub; Set = $p.Set
                Old = $cur; New = $want; Pending = ($cur -ne $want) })
    }

    $hib = Get-RegValue 'HKLM:\SYSTEM\CurrentControlSet\Control\Power' 'HibernateEnabled'
    [void]$plan.Add(@{ Kind = 'hibernate'; Id = 'hiberfil.sys'; WasEnabled = ($hib.Value -eq 1); Pending = ($hib.Value -eq 1) })

    $excl = @((Get-MpPreference).ExclusionPath)
    foreach ($p in $LokerPaths) {
        $has = $excl -contains $p
        [void]$plan.Add(@{ Kind = 'defender'; Id = $p; Path = $p; Existed = $has; Pending = (-not $has) })
    }
    , $plan
}

# ---------------------------------------------------------------- terapkan

function Invoke-PlanItem([hashtable]$i) {
    switch ($i.Kind) {
        'startup' {
            $b = [byte[]](3, 0, 0, 0) + [BitConverter]::GetBytes([DateTime]::UtcNow.ToFileTimeUtc())
            Set-RegValue $i.Path $i.Id 'Binary' $b
        }
        'task' { Disable-ScheduledTask -TaskPath $i.Path -TaskName $i.Id | Out-Null }
        'service' {
            & sc.exe config $i.Id start= demand | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "sc config $($i.Id) gagal ($LASTEXITCODE)" }
            if ($ServiceStopNow -contains $i.Id) { Stop-Service -Name $i.Id -Force -ErrorAction SilentlyContinue }
        }
        'reg' { Set-RegValue $i.Path $i.Name $i.Type $i.New }
        'power' {
            & powercfg /setacvalueindex $i.Scheme $i.Sub $i.Set $i.New
            & powercfg /setactive $i.Scheme
        }
        'hibernate' { & powercfg /h off }
        'defender' { Add-MpPreference -ExclusionPath $i.Path }
    }
}

function Invoke-Cleanup {
    $cut = (Get-Date).AddDays(-$TempMaxAgeDays)
    $freed = 0L; $count = 0
    foreach ($dir in @($env:TEMP, (Join-Path $env:SystemRoot 'Temp'))) {
        foreach ($f in Get-ChildItem -LiteralPath $dir -Recurse -Force -File -ErrorAction SilentlyContinue) {
            if ($f.LastWriteTime -gt $cut -or $f.LastAccessTime -gt $cut) { continue }
            try { $len = $f.Length; Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop; $freed += $len; $count++ } catch { }
        }
        Get-ChildItem -LiteralPath $dir -Recurse -Force -Directory -ErrorAction SilentlyContinue |
            Sort-Object { $_.FullName.Length } -Descending |
            Where-Object { -not (Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue) -and $_.LastWriteTime -lt $cut } |
            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
    }
    @{ Files = $count; FreedMB = [math]::Round($freed / 1MB, 1) }
}

function Show-Item([hashtable]$i) {
    $state = if ($i.Pending) { 'UBAH ' } else { 'sudah' }
    '{0} {1,-9} {2}' -f $state, $i.Kind, $i.Id
}

function Start-AuditMode([System.Collections.ArrayList]$plan) {
    $os = Get-CimInstance Win32_OperatingSystem
    $usedMb = [int](($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / 1024)
    Write-Host ('RAM terpakai : {0} MB dari {1} MB' -f $usedMb, [int]($os.TotalVisibleMemorySize / 1024))
    Write-Host ('Proses       : {0}' -f (Get-Process).Count)
    Write-Host ('Service jalan: {0}' -f (@(Get-Service | Where-Object Status -eq 'Running')).Count)
    Get-PhysicalDisk | ForEach-Object { Write-Host ('Disk         : {0} {1} {2}' -f $_.FriendlyName, $_.MediaType, $_.HealthStatus) }
    Write-Host ('Free C:      : {0} GB' -f [math]::Round((Get-PSDrive C).Free / 1GB, 1))
    Write-Host 'Rencana (UBAH = akan diubah oleh -Apply):'
    $plan | ForEach-Object { Write-Host ('  ' + (Show-Item $_)) }
}

function Start-ApplyMode([System.Collections.ArrayList]$plan) {
    $pending = @($plan | Where-Object { $_.Pending })
    if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Path $StateDir -Force | Out-Null }
    $before = Join-Path $StateDir "before-$script:Stamp.json"
    $script:LogFile = Join-Path $StateDir "apply-$script:Stamp.log"
    if (-not $WhatIfPreference -and $pending.Count -gt 0) {
        $doc = @{ Created = (Get-Date).ToString('s'); Host = $env:COMPUTERNAME
            Note = 'Pulihkan dengan: tune-host.ps1 -Undo <file ini>'; Items = @($pending) }
        ConvertTo-Json -InputObject $doc -Depth 6 | Set-Content -Path $before -Encoding UTF8
        Write-Log 'STATE' "tersimpan $before"
    }
    foreach ($i in $pending) {
        if ($PSCmdlet.ShouldProcess("$($i.Kind) $($i.Id)", 'apply')) {
            try { Invoke-PlanItem $i; Write-Log 'OK' "$($i.Kind) $($i.Id)" }
            catch { Write-Log 'GAGAL' "$($i.Kind) $($i.Id): $($_.Exception.Message)" }
        } else { Write-Log 'RENCANA' "$($i.Kind) $($i.Id)" }
    }
    if ($pending.Count -eq 0) { Write-Log 'INFO' 'tidak ada yang perlu diubah' }
    if ($PSCmdlet.ShouldProcess('temp user dan C:\Windows\Temp', "hapus file > $TempMaxAgeDays hari")) {
        $c = Invoke-Cleanup
        Write-Log 'OK' ("cleanup temp: {0} file, {1} MB" -f $c.Files, $c.FreedMB)
    }
}

# ---------------------------------------------------------------- undo

function Undo-Item($i) {
    switch ($i.Kind) {
        'startup' {
            if ($i.Existed) { Set-RegValue $i.Path $i.Id 'Binary' ([byte[]]$i.Bytes) }
            else { Remove-ItemProperty -LiteralPath $i.Path -Name $i.Id -ErrorAction SilentlyContinue }
        }
        'task' { if ($i.WasEnabled) { Enable-ScheduledTask -TaskPath $i.Path -TaskName $i.Id | Out-Null } }
        'service' {
            $mode = switch ($i.StartMode) { 'Auto' { 'auto' } 'DelayedAuto' { 'delayed-auto' } 'Manual' { 'demand' } 'Disabled' { 'disabled' } default { 'demand' } }
            & sc.exe config $i.Id start= $mode | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "sc config $($i.Id) gagal ($LASTEXITCODE)" }
            if ($i.WasRunning) { Start-Service -Name $i.Id -ErrorAction SilentlyContinue }
        }
        'reg' {
            if ($i.Existed) {
                $v = if ($i.Type -eq 'DWord') { [int]$i.Old } else { [string]$i.Old }
                Set-RegValue $i.Path $i.Name $i.OldKind $v
            } else { Remove-ItemProperty -LiteralPath $i.Path -Name $i.Name -ErrorAction SilentlyContinue }
        }
        'power' {
            & powercfg /setacvalueindex $i.Scheme $i.Sub $i.Set ([int]$i.Old)
            & powercfg /setactive $i.Scheme
        }
        'hibernate' { if ($i.WasEnabled) { & powercfg /h on } }
        'defender' { if (-not $i.Existed) { Remove-MpPreference -ExclusionPath $i.Path } }
    }
}

function Start-UndoMode([string]$File) {
    if (-not (Test-Path $File)) { throw "File tidak ada: $File" }
    $doc = Get-Content -Raw -Path $File | ConvertFrom-Json
    $script:LogFile = Join-Path (Split-Path $File) "undo-$script:Stamp.log"
    foreach ($i in @($doc.Items)) {
        if ($Only -and ($Only -notcontains $i.Kind)) { continue }
        if ($PSCmdlet.ShouldProcess("$($i.Kind) $($i.Id)", 'undo')) {
            try { Undo-Item $i; Write-Log 'UNDO-OK' "$($i.Kind) $($i.Id)" }
            catch { Write-Log 'UNDO-GAGAL' "$($i.Kind) $($i.Id): $($_.Exception.Message)" }
        }
    }
}

# ---------------------------------------------------------------- main

if (-not (Test-Admin)) { throw 'Jalankan sebagai Administrator.' }

if ($Undo) { Start-UndoMode $Undo; return }

$planList = Get-Plan
if ($Apply) { Start-ApplyMode $planList } else { Start-AuditMode $planList }
