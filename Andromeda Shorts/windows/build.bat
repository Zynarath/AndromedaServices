@echo off
rem Builds "Andromeda Shorts.exe" (in the Andromeda Shorts folder) from windows\AndromedaShorts.cs
rem with the C# compiler that comes with Windows (.NET Framework 4). Nothing to install.
setlocal
cd /d "%~dp0.."
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo The .NET Framework 4 C# compiler wasn't found. It comes with Windows 10 and 11;
  echo on older Windows install .NET Framework 4.8 from Microsoft and run this again.
  exit /b 1
)
tasklist /FI "IMAGENAME eq Andromeda Shorts.exe" 2>nul | find /I "Andromeda Shorts.exe" >nul
if not errorlevel 1 (
  echo Andromeda Shorts is open. Close it first, then run this again.
  exit /b 1
)
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /win32icon:windows\shorts.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Security.dll "/out:Andromeda Shorts.exe" windows\AndromedaShorts.cs
if errorlevel 1 (
  echo Building Andromeda Shorts failed - see the message above.
  exit /b 1
)
echo Built "Andromeda Shorts.exe".
exit /b 0
