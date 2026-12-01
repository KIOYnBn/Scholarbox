@echo off
REM Release build: same MSVC + TEMP fixes as tauri-build.cmd, plus the updater
REM signing key (TAURI_SIGNING_PRIVATE_KEY). Without it, `createUpdaterArtifacts`
REM makes tauri build fail — updater packages must be signed with minisign.
REM
REM Key: src-tauri/keys/scholarbox.key (empty password, NOT in git — back it up!)
setlocal
call "F:\IDE\vs studio\VC\Auxiliary\Build\vcvars64.bat" >nul
set "TEMP=%~dp0..\.tmp\tmp"
set "TMP=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%" >nul 2>&1
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
set "TAURI_SIGNING_PRIVATE_KEY=%~dp0..\src-tauri\keys\scholarbox.key"
set "TAURI_SIGNING_PRIVATE_KEY_PASSWORD="
REM dist must be cleaned before vite writes to it; PowerShell Remove-Item
REM bypasses the file-delete protection that node's rmSync hits.
powershell -NoProfile -Command "if (Test-Path '%~dp0..\dist') { Remove-Item -Recurse -Force -Confirm:$false '%~dp0..\dist' }"
node "%~dp0..\node_modules\@tauri-apps\cli\tauri.js" build --bundles nsis %*
