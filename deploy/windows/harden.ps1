#Requires -RunAsAdministrator
<#
  Pengerasan PC lokasi (Fase 8). Jalankan sekali setelah Windows terpasang.
  Setiap langkah bisa diulang tanpa efek samping.

    .\deploy\windows\harden.ps1 -WebPort 3000 -ActiveStart 6 -ActiveEnd 23

  Hanya bila apps\web\.env memakai DRIVER=modbus-server (PLC menyambung ke
  service loker-web): buka port server Modbus untuk IP PLC saja. -PlcAddress
  wajib; tidak ada aturan untuk "semua alamat" atau satu subnet.

    .\deploy\windows\harden.ps1 -ModbusServerPort 502 -PlcAddress 192.168.20.5

  DRIVER=simulated atau DRIVER=modbus tidak membuka port; jangan isi
  -ModbusServerPort. Jangan pernah forward port ini di router.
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
  $ip = $null
  if (-not $PlcAddress -or -not [System.Net.IPAddress]::TryParse($PlcAddress, [ref]$ip)) {
    throw "-PlcAddress wajib berisi satu alamat IP PLC bila -ModbusServerPort diisi."
  }
  Write-Host "4b. Firewall: port Modbus $ModbusServerPort service loker-web (DRIVER=modbus-server), hanya dari PLC $PlcAddress"
  $mbRule = "Loker Web Modbus $ModbusServerPort"
  # Nama aturan versi lama, yang masih bisa mengizinkan seluruh subnet.
  Remove-NetFirewallRule -DisplayName "Loker Modbus Server $ModbusServerPort" -ErrorAction SilentlyContinue
  if (Get-NetFirewallRule -DisplayName $mbRule -ErrorAction SilentlyContinue) {
    # Diulang dengan IP PLC lain: aturan lama dipersempit ke IP baru.
    Set-NetFirewallRule -DisplayName $mbRule -RemoteAddress $PlcAddress -Profile Private
  } else {
    New-NetFirewallRule -DisplayName $mbRule -Direction Inbound -Protocol TCP `
      -LocalPort $ModbusServerPort -RemoteAddress $PlcAddress -Action Allow -Profile Private | Out-Null
  }
}

Write-Host "4c. Firewall: matikan aturan izin per program untuk node.exe (dibuat Windows saat Node pertama kali listen)"
# Aturan program mengizinkan semua port node.exe dari semua alamat, termasuk
# port Modbus. Akses masuk hanya lewat aturan port di atas.
Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue |
  Where-Object { $_.Program -like "*\node.exe" } |
  Get-NetFirewallRule |
  Where-Object { $_.Direction -eq "Inbound" -and $_.Action -eq "Allow" -and $_.Enabled -eq "True" } |
  Disable-NetFirewallRule

Write-Host "5. Pastikan profil jaringan Wi-Fi lokasi = Private"
Get-NetConnectionProfile | Format-Table Name, InterfaceAlias, NetworkCategory

Write-Host ""
Write-Host "Langkah manual (lihat docs/operasional.md bagian Deployment):"
Write-Host "- Auto-login akun kiosk (netplwiz) dan kiosk Flutter di Startup."
Write-Host "- BIOS: Restore on AC power loss = Power On."
Write-Host "- PLC di NIC atau subnet terpisah, tidak terjangkau dari Wi-Fi pengguna."
