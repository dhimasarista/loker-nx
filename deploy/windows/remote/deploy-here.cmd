@echo off
rem Deploy loker-nx ON THIS SERVER (no ssh, no dev PC). Double-click it.
rem   deploy-here.cmd             deploy origin/main (does nothing if already running)
rem   deploy-here.cmd -Force      rebuild even when that commit is running
rem   deploy-here.cmd -Ref v1.2   deploy a branch, tag or commit
rem   deploy-here.cmd -Rollback   go back to the previous release
rem Docs: docs/deploy-windows-remote.md
setlocal
set "PM2DIR=%~dp0..\pm2"
set "SCRIPT=deploy.ps1"
set "ARGS="
:next
if "%~1"=="" goto run
if /i "%~1"=="-Rollback" (set "SCRIPT=rollback.ps1") else (set "ARGS=%ARGS% %~1")
shift
goto next
:run
echo.
echo  Loker: menjalankan %SCRIPT% %ARGS%
echo  Jangan tutup jendela ini. Build butuh beberapa menit.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%PM2DIR%\%SCRIPT%" %ARGS%
set "RC=%ERRORLEVEL%"
echo.
if "%RC%"=="0" (
  echo  ======================================
  echo   BERHASIL. Aplikasi jalan di versi terbaru.
  echo  ======================================
) else (
  echo  ======================================
  echo   GAGAL ^(kode %RC%^). Baca pesan merah di atas.
  echo   Deploy otomatis mengembalikan versi sebelumnya bila sudah sempat berpindah.
  echo   Cek: pm2 status
  echo  ======================================
)
if not defined LOKER_NOPAUSE pause
exit /b %RC%
