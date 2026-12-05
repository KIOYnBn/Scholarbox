@echo off
chcp 65001 >nul
REM 双击运行即可：在 WorkBuddy 之外构建 0.1.2 安装包。
REM 为什么需要它：agent 沙箱会拦截 cargo/rustc 的删除操作（os error 5 / LNK1104），
REM 在普通终端里没有这个限制。
setlocal
cd /d "%~dp0.."
echo ============================================
echo  ScholarBox 发版构建（约 15-25 分钟）
echo  成功标志：出现 "Finished 1 bundle at" 和 setup.exe 路径
echo ============================================
echo.
call "F:\IDE\workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe" -lc "cd \"$(pwd -W)\" && bash scripts/release.sh"
echo.
echo ============================================
echo  构建结束（exit=%ERRORLEVEL%）
echo  产物目录: src-tauri\target\release\bundle\nsis\
echo  请把上面的输出发给 WorkBuddy 继续发布
echo ============================================
pause
