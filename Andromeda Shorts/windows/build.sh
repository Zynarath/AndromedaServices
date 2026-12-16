#!/bin/sh
# Builds "Andromeda Shorts.exe" (in the Andromeda Shorts folder) from windows/AndromedaShorts.cs
# with Mono's C# compiler (apt install mono-mcs mono-devel). On Windows use windows\build.bat.
# -langversion:5 keeps it buildable by the compiler that comes with Windows.
set -e
cd "$(dirname "$0")/.."
mcs -nologo -langversion:5 -sdk:4.5 -target:winexe -optimize+ -codepage:utf8 \
  -win32icon:windows/shorts.ico \
  -r:System.Windows.Forms.dll -r:System.Drawing.dll -r:System.Security.dll \
  "-out:Andromeda Shorts.exe" windows/AndromedaShorts.cs
echo 'Built "Andromeda Shorts.exe".'
