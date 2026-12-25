@echo off
setlocal
set "PATH=%USERPROFILE%\.cargo\bin;%LOCALAPPDATA%\Microsoft\WinGet\Packages\MartinStorsjo.LLVM-MinGW.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe\llvm-mingw-20261202-ucrt-x86_64\bin;%PATH%"
cd /d "%~dp0"
npm.cmd run tauri dev
