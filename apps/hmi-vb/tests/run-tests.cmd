@echo off
rem Compiles the UI-free sources with tests\FlowTests.vb into a console exe
rem and runs it. Exit code 0 = all checks passed.
setlocal
cd /d "%~dp0.."

set "VBC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\vbc.exe"
if not exist "%VBC%" set "VBC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\vbc.exe"
if not exist obj mkdir obj

"%VBC%" /nologo /target:exe /out:obj\FlowTests.exe /main:FlowTests ^
  /optionstrict+ /optionexplicit+ /optioninfer+ ^
  /imports:System,Microsoft.VisualBasic ^
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll ^
  src\Models.vb src\HmiFlow.vb src\Input.vb src\AppConfig.vb src\ApiClient.vb ^
  tests\FlowTests.vb
if errorlevel 1 exit /b 1

obj\FlowTests.exe
