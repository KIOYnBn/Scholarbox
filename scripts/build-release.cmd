@echo off
REM ScholarBox release build. Run OUTSIDE WorkBuddy: the agent sandbox blocks
REM rustc temp-dir deletions (os error 5), so the build must run in a plain shell.
REM Success marker: "Finished 1 bundle at: ...ScholarBox_0.1.2_x64-setup.exe"
setlocal
cd /d "%~dp0.."
echo ==========================================================
echo  ScholarBox release build (about 15-25 minutes)
echo  Success: "Finished 1 bundle at" plus the setup.exe path
echo ==========================================================
echo.
call "F:\IDE\workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe" -c "bash scripts/release.sh"
echo.
echo ==========================================================
echo  Exit code: %ERRORLEVEL%
echo  Artifacts: src-tauri\target\release\bundle\nsis\
echo  Send this output back to WorkBuddy to finish publishing.
echo ==========================================================
pause
