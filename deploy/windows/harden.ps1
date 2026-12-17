#Requires -RunAsAdministrator
<#
  Pengerasan PC lokasi (Fase 8). Jalankan sekali setelah Windows terpasang.
  Setiap langkah bisa diulang tanpa efek samping.

    .\deploy\windows\harden.ps1 -WebPort 3000 -ActiveStart 6 -ActiveEnd 23

  Bila gateway memakai DRIVER=modbus-server (PLC menyambung ke PC), tambahkan
  port server Modbus dan IP PLC supaya hanya PLC yang bisa masuk:

    .\deploy\windows\harden.ps1 -ModbusServerPort 502 -PlcAddress 192.168.20.5
#>
param(
  [int]$WebPort = 3000,
  [int]$ActiveStart = 6,
  [int]$ActiveEnd = 23,
  [int]$ModbusServerPort = 0,
  [string]$PlcAddress = ""
)

$ErrorActionPreference = "Stop"

Write-Host "1. Windows Update: jangan restart otomatis saat ada user login, jam aktif $ActiveStart-$ActiveEnd"
$au = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU"
New-Item -Path $au -Force | Out-Null
Set-ItemProperty -Path $au -Name NoAutoRebootWithLoggedOnUsers -Type DWord -Value 1
$ux = "HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings"
New-Item -Path $ux -Force | Out-Null
Set-ItemProperty -Path $ux -Name ActiveHoursStart -Type DWord -Value $ActiveStart
Set-ItemProperty -Path $ux -Name ActiveHoursEnd -Type DWord -Value $ActiveEnd

Write-Host "2. Jam sistem: sinkron NTP"
Set-Service -Name w32time -StartupType Automatic
Start-Service w32time
w32tm /config /manualpeerlist:"time.windows.com,0x9 id.pool.ntp.org,0x9" /syncfromflags:manual /update | Out-Null
w32tm /resync /nowait | Out-Null

Write-Host "3. Daya: tidak tidur, layar kiosk tetap menyala, nyala lagi setelah listrik kembali (atur juga di BIOS)"
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host "4. Firewall: buka port $WebPort hanya untuk jaringan Private (Wi-Fi lokasi)"
$rule = "Loker Web $WebPort"
if (-not (Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP `
    -LocalPort $WebPort -Action Allow -Profile Private | Out-Null
}

if ($ModbusServerPort -gt 0) {
  Write-Host "4b. Firewall: port server Modbus $ModbusServerPort (DRIVER=modbus-server), hanya Private"
  $mbRule = "Loker Modbus Server $ModbusServerPort"
  if (-not (Get-NetFirewallRule -DisplayName $mbRule -ErrorAction SilentlyContinue)) {
    $remote = if ($PlcAddress) { $PlcAddress } else { "LocalSubnet" }
    New-NetFirewallRule -DisplayName $mbRule -Direction Inbound -Protocol TCP `
      -LocalPort $ModbusServerPort -RemoteAddress $remote -Action Allow -Profile Private | Out-Null
  }
}

Write-Host "5. Pastikan profil jaringan Wi-Fi lokasi = Private"
Get-NetConnectionProfile | Format-Table Name, InterfaceAlias, NetworkCategory

Write-Host ""
Write-Host "Langkah manual (lihat docs/operasional.md bagian Deployment):"
Write-Host "- Auto-login akun kiosk (netplwiz) dan kiosk Flutter di Startup."
Write-Host "- BIOS: Restore on AC power loss = Power On."
Write-Host "- PLC di NIC atau subnet terpisah, tidak terjangkau dari Wi-Fi pengguna."
