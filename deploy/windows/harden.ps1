#Requires -RunAsAdministrator
<#
  Pengerasan PC lokasi (Fase 8). Jalankan sekali setelah Windows terpasang.
  Setiap langkah bisa diulang tanpa efek samping.

    .\deploy\windows\harden.ps1 -WebPort 3000 -ActiveStart 6 -ActiveEnd 23

  Koneksi PLC (DRIVER=s7) adalah koneksi KELUAR dari PC ini ke PLC di TCP
  port 102; Windows mengizinkan koneksi keluar secara bawaan, jadi tidak ada
  port masuk yang dibuka untuk PLC. Aturan lama "Loker Web Modbus <port>" dari
  versi Modbus dihapus bila masih ada. Isolasi PLC (VLAN atau switch sendiri,
  hanya PC ini yang menjangkau port 102) diatur di jaringan, bukan di sini.
#>
param(
  [int]$WebPort = 3000,
  [int]$ActiveStart = 6,
  [int]$ActiveEnd = 23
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

Write-Host "3. Daya: tidak tidur, layar monitor tetap menyala, nyala lagi setelah listrik kembali (atur juga di BIOS)"
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host "4. Firewall: buka port $WebPort hanya untuk jaringan Private (Wi-Fi lokasi)"
$rule = "Loker Web $WebPort"
if (-not (Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP `
    -LocalPort $WebPort -Action Allow -Profile Private | Out-Null
}

Write-Host "4b. Firewall: hapus aturan masuk Modbus versi lama (PLC kini lewat S7, koneksi keluar)"
Get-NetFirewallRule -DisplayName "Loker Web Modbus *" -ErrorAction SilentlyContinue |
  Remove-NetFirewallRule
Get-NetFirewallRule -DisplayName "Loker Modbus Server *" -ErrorAction SilentlyContinue |
  Remove-NetFirewallRule

Write-Host "4c. Firewall: matikan aturan izin per program untuk node.exe (dibuat Windows saat Node pertama kali listen)"
# Aturan program mengizinkan semua port node.exe dari semua alamat. Akses
# masuk hanya lewat aturan port web di atas.
Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue |
  Where-Object { $_.Program -like "*\node.exe" } |
  Get-NetFirewallRule |
  Where-Object { $_.Direction -eq "Inbound" -and $_.Action -eq "Allow" -and $_.Enabled -eq "True" } |
  Disable-NetFirewallRule

Write-Host "5. Pastikan profil jaringan Wi-Fi lokasi = Private"
Get-NetConnectionProfile | Format-Table Name, InterfaceAlias, NetworkCategory

Write-Host ""
Write-Host "Langkah manual (lihat docs/operasional.md bagian Deployment):"
Write-Host "- BIOS: Restore on AC power loss = Power On."
Write-Host "- PLC di NIC atau subnet terpisah, tidak terjangkau dari Wi-Fi pengguna; hanya PC ini yang boleh menjangkau port 102 PLC."
