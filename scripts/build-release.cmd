@echo off
REM ScholarBox release build, self-contained (no bash needed).
REM Run OUTSIDE WorkBuddy: the agent sandbox blocks rustc temp-dir deletions.
REM Success marker: "Finished 1 bundle at: ...ScholarBox_0.1.2_x64-setup.exe"
setlocal
for %%i in ("%~dp0..") do set "ROOT=%%~fi"
cd /d "%ROOT%"

set "CARGO_HOME=%ROOT%\.cargo"
set "RUSTUP_HOME=%ROOT%\.rustup"
set "TEMP=%ROOT%\.tmp\tmp"
set "TMP=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%"
set "TAURI_SIGNING_PRIVATE_KEY=%ROOT%\src-tauri\keys\scholarbox.key"
set "TAURI_SIGNING_PRIVATE_KEY_PASSWORD="

set "VC=F:\IDE\vs studio\VC\Tools\MSVC\14.50.35717"
set "SDK=C:\Program Files (x86)\Windows Kits\10"
set "INCLUDE=%VC%\include;%SDK%\Include\10.0.26100.0\ucrt;%SDK%\Include\10.0.26100.0\shared;%SDK%\Include\10.0.26100.0\um;%SDK%\Include\10.0.26100.0\winrt;%SDK%\Include\10.0.26100.0\cppwinrt"
set "LIB=%VC%\lib\x64;%SDK%\Lib\10.0.26100.0\ucrt\x64;%SDK%\Lib\10.0.26100.0\um\x64"
set "PATH=%ROOT%\.cargo\bin;%VC%\bin\HostX64\x64;%SDK%\bin\10.0.26100.0\x64;%PATH%"

echo ==========================================================
echo  ScholarBox release build (about 15-25 minutes)
echo  Success: "Finished 1 bundle at" plus the setup.exe path
echo ==========================================================
echo.

if exist "%ROOT%\dist" rmdir /s /q "%ROOT%\dist"

node "%ROOT%\node_modules\@tauri-apps\cli\tauri.js" build --bundles nsis
set "CODE=%ERRORLEVEL%"

echo.
echo ==========================================================
echo  Exit code: %CODE%
echo  Artifacts: src-tauri\target\release\bundle\nsis\
echo  Send this output back to WorkBuddy to finish publishing.
echo ==========================================================
pause
