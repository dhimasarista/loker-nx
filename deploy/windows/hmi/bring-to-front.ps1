<#
.SYNOPSIS
  Brings the Loker HMI window to the front: restored, topmost, foreground.

.DESCRIPTION
  LokerHmi.exe --kiosk is already topmost and pulls the focus back by itself.
  This helper is the safety net for the moments in between (a program that
  opened over it, the window launched behind a Windows dialog). It only touches
  the window of the LokerHmi process in THIS Windows session. Exit code 0 when
  the HMI window was found, 1 when not.
#>
[CmdletBinding()]
param([string]$ProcessName = 'LokerHmi')

if (-not ('LokerNative.Win' -as [type])) {
    Add-Type -Namespace LokerNative -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
'@
}

$sid = (Get-Process -Id $PID).SessionId
$proc = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue |
    Where-Object { $_.SessionId -eq $sid -and $_.MainWindowHandle -ne [IntPtr]::Zero } |
    Select-Object -First 1
if (-not $proc) { exit 1 }

$h = $proc.MainWindowHandle
$HWND_TOPMOST = [IntPtr](-1)
$SWP_NOMOVE_NOSIZE_SHOW = 0x0001 -bor 0x0002 -bor 0x0040
[void][LokerNative.Win]::ShowWindow($h, 9)   # SW_RESTORE
[void][LokerNative.Win]::SetWindowPos($h, $HWND_TOPMOST, 0, 0, 0, 0, $SWP_NOMOVE_NOSIZE_SHOW)

# Windows only lets the foreground thread hand over the foreground: attach to it first.
$fg = [LokerNative.Win]::GetForegroundWindow()
[uint32]$fgPid = 0
$fgThread = [LokerNative.Win]::GetWindowThreadProcessId($fg, [ref]$fgPid)
$me = [LokerNative.Win]::GetCurrentThreadId()
$attached = $false
if ($fgThread -ne 0 -and $fgThread -ne $me) { $attached = [LokerNative.Win]::AttachThreadInput($me, $fgThread, $true) }
[void][LokerNative.Win]::BringWindowToTop($h)
[void][LokerNative.Win]::SetForegroundWindow($h)
if ($attached) { [void][LokerNative.Win]::AttachThreadInput($me, $fgThread, $false) }
exit 0
