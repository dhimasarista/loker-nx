#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Pasang (atau lepas) pengaman service Cloudflared. Idempoten.
  Layer 1: pengaturan service (delayed start, restart saat gagal, dependency).
  Layer 2: scheduled task "Loker Cloudflared Guard" (SYSTEM) yang menjalankan ensure-cloudflared.ps1.
.PARAMETER Uninstall
  Hapus task dan folder guard. Pengaturan service tetap (aman).
.PARAMETER WhatIf
  Tampilkan apa yang akan dilakukan tanpa mengubah apa pun.
#>
[CmdletBinding(SupportsShouldProcess)]
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$ServiceName = 'Cloudflared'
$TaskName    = 'Loker Cloudflared Guard'
$GuardDir    = 'C:\ProgramData\LokerGuard'
$GuardScript = Join-Path $GuardDir 'ensure-cloudflared.ps1'
$Sc          = Join-Path $env:SystemRoot 'System32\sc.exe'
$Source      = Join-Path $PSScriptRoot 'ensure-cloudflared.ps1'

if ($Uninstall) {
    if ($PSCmdlet.ShouldProcess($TaskName, 'Unregister scheduled task')) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    }
    if ($PSCmdlet.ShouldProcess($GuardDir, 'Remove folder')) {
        Remove-Item $GuardDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Host 'Guard dilepas. Pengaturan service Cloudflared tidak diubah.'
    return
}

if (-not (Get-Service $ServiceName -ErrorAction SilentlyContinue)) { throw "Service $ServiceName tidak ditemukan." }
if (-not (Test-Path $Source)) { throw "ensure-cloudflared.ps1 tidak ada di $PSScriptRoot." }

# Layer 1
if ($PSCmdlet.ShouldProcess($ServiceName, 'delayed auto start, failure actions, failureflag')) {
    & $Sc config $ServiceName start= delayed-auto | Out-Null
    & $Sc failure $ServiceName reset= 86400 actions= restart/20000/restart/60000/restart/120000 | Out-Null
    & $Sc failureflag $ServiceName 1 | Out-Null
}
$deps = (Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName").DependOnService
if (($deps -notcontains 'Dnscache') -or ($deps -notcontains 'Tcpip')) {
    if ($PSCmdlet.ShouldProcess($ServiceName, 'depend= Tcpip/Dnscache (berlaku di start berikutnya)')) {
        & $Sc config $ServiceName depend= Tcpip/Dnscache | Out-Null
    }
}

# Layer 2
if ($PSCmdlet.ShouldProcess($GuardDir, 'copy ensure-cloudflared.ps1')) {
    New-Item -ItemType Directory -Path $GuardDir -Force | Out-Null
    Copy-Item $Source $GuardScript -Force
}

$psExe  = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$psArgs = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$GuardScript`""
$action = New-ScheduledTaskAction -Execute $psExe -Argument $psArgs
$boot = New-ScheduledTaskTrigger -AtStartup
$boot.Delay = 'PT2M'
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 2)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 1)

if ($PSCmdlet.ShouldProcess($TaskName, 'Register scheduled task')) {
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($boot, $repeat) `
        -Principal $principal -Settings $settings -Force | Out-Null
    Write-Host "Terpasang: task '$TaskName' dan pengaturan service $ServiceName."
}
