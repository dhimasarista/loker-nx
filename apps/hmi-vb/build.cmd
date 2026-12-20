@echo off
rem Builds bin\LokerHmi.exe with the VB compiler that ships with Windows
rem (.NET Framework 4.8). No Visual Studio, no NuGet.
setlocal
cd /d "%~dp0"

set "VBC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\vbc.exe"
if not exist "%VBC%" set "VBC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\vbc.exe"
if not exist "%VBC%" (
  echo vbc.exe tidak ditemukan. Pastikan .NET Framework 4.8 terpasang.
  exit /b 1
)

if not exist bin mkdir bin

"%VBC%" /nologo /target:winexe /out:bin\LokerHmi.exe /main:Program ^
  /optimize+ /optionstrict+ /optionexplicit+ /optioninfer+ ^
  /imports:System,Microsoft.VisualBasic ^
  /win32manifest:app.manifest ^
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll ^
  /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll ^
  src\*.vb
if errorlevel 1 (
  echo Build gagal.
  exit /b 1
)

if not exist bin\hmi.ini copy /y hmi.ini.example bin\hmi.ini >nul
echo OK: %~dp0bin\LokerHmi.exe
