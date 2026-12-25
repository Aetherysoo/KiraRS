param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
try {
    if (!$SkipBuild) {
        $llvm = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\MartinStorsjo.LLVM-MinGW.UCRT*\llvm-*\bin" -Directory | Select-Object -First 1
        $env:Path = "$HOME\.cargo\bin;$($llvm.FullName);$env:Path"
        npm.cmd run tauri build -- --no-bundle
        if ($LASTEXITCODE) { throw 'Tauri build failed' }
    }
    $cab = 'src-tauri\target\portable\webview.cab'
    $url = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/79919857-ef64-47b5-8809-78bb08e2e537/Microsoft.WebView2.FixedVersionRuntime.159.0.4402.72.x64.cab'
    if (!(Test-Path $cab)) {
        New-Item -ItemType Directory -Force (Split-Path $cab) | Out-Null
        curl.exe -fsSL --retry 2 $url -o "$cab.part"
        if ($LASTEXITCODE) { throw 'WebView2 download failed' }
        Move-Item "$cab.part" $cab
    }
    if ((Get-FileHash $cab).Hash -ne '6B8A580170CDF6E49D984178564AB298D95069D57165627F623DA4B5A2D80192') {
        throw 'Unexpected WebView2 package checksum'
    }
    $csc = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    New-Item -ItemType Directory -Force PortableRelease | Out-Null

    # 1. Main single-file EXE (~14.5 MB): embeds KiraRS-app.exe + WebView2Loader.dll (uses system WebView2)
    & $csc /nologo /target:winexe /platform:x64 /optimize+ /win32icon:src-tauri\icons\icon.ico /out:PortableRelease\KiraRS.exe /resource:src-tauri\target\release\KiraRS.exe,KiraRS-app.exe /resource:src-tauri\target\release\WebView2Loader.dll,WebView2Loader.dll portable\Launcher.cs
    if ($LASTEXITCODE) { throw 'Main launcher compilation failed' }

    # 2. Full offline portable EXE (~431 MB): also embeds WebView2 Fixed Version Runtime for older Windows 10 PCs
    & $csc /nologo /target:winexe /platform:x64 /optimize+ /win32icon:src-tauri\icons\icon.ico /out:PortableRelease\KiraRS-Portable-With-WebView2.exe /resource:src-tauri\target\release\KiraRS.exe,KiraRS-app.exe /resource:src-tauri\target\release\WebView2Loader.dll,WebView2Loader.dll "/resource:$cab,webview.cab" portable\Launcher.cs
    if ($LASTEXITCODE) { throw 'Full portable launcher compilation failed' }

    Get-Item PortableRelease\KiraRS.exe, PortableRelease\KiraRS-Portable-With-WebView2.exe | Select-Object FullName, Length
} finally {
    Pop-Location
}
