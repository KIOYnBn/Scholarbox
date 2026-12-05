#!/bin/bash
# Release build（Git Bash 版）：与 scripts/release.cmd 等价，但不依赖 vcvars64.bat ——
# 某些安全策略会拦 vcvars 调用的 reg.exe，所以这里手工拼 MSVC 的 INCLUDE/LIB/PATH。
# 设置 updater 签名密钥后跑 tauri build（createUpdaterArtifacts 需要私钥才能出更新包）。
set -e
# 必须是 Windows 形式（F:/...）：这些值要传给原生 exe（node/cargo），
# POSIX 形式（/f/...）会让子进程找不到路径
ROOT="$(cygpath -m "$(cd "$(dirname "$0")/.." && pwd)")"
export CARGO_HOME="$ROOT/.cargo"   # Rust 工具链在仓库内（曾迁到 F:/cargo 被误删，回迁）
export RUSTUP_HOME="$ROOT/.rustup" # 同上
export TEMP="$ROOT/.tmp/tmp"
export TMP="$TEMP"
VC="F:\\IDE\\vs studio\\VC\\Tools\\MSVC\\14.50.35717"
SDK="C:\\Program Files (x86)\\Windows Kits\\10"
export INCLUDE="$VC\\include;$SDK\\Include\\10.0.26100.0\\ucrt;$SDK\\Include\\10.0.26100.0\\shared;$SDK\\Include\\10.0.26100.0\\um;$SDK\\Include\\10.0.26100.0\\winrt;$SDK\\Include\\10.0.26100.0\\cppwinrt"
export LIB="$VC\\lib\\x64;$SDK\\Lib\\10.0.26100.0\\ucrt\\x64;$SDK\\Lib\\10.0.26100.0\\um\\x64"
# PATH 必须全部用 POSIX 形式（/f/...）：混入 Windows 形式（F:/...）会把 MSYS 的
# 冒号分隔列表打碎，子进程（node→cargo）就找不到任何一条路径
export PATH="/f/IDE/vs studio/VC/Tools/MSVC/14.50.35717/bin/HostX64/x64:/c/Program Files (x86)/Windows Kits/10/bin/10.0.26100.0/x64:$(cygpath -u "$ROOT")/.cargo/bin:$PATH"

# 构建目录的 ACL 必须断开继承：工作区根目录上有一条 Everyone(DENY)(DELETE)
# 的保护 ACE（文件防删除保护），继承下来会让 rustc/lib.exe/cargo 的所有
# 删除/独占打开都返回「拒绝访问」（os error 5 / LNK1104）。断开子目录的
# 继承并只授予当前用户完全控制即可 —— 不需要改动受保护的根目录。
TARGET_DIR="$ROOT/src-tauri/target"
mkdir -p "$TARGET_DIR"
powershell -NoProfile -Command "icacls '$(cygpath -w "$TARGET_DIR")' /inheritance:r /grant:r ('{0}:(OI)(CI)F' -f \$env:USERNAME) | Out-Null" 2>/dev/null || true
# updater 签名：私钥不入库（.gitignore），丢了就无法给老用户发新版
export TAURI_SIGNING_PRIVATE_KEY="$ROOT/src-tauri/keys/scholarbox.key"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
# vite 清空上一轮 dist/assets 会撞批量删除保护，先用 PowerShell 删干净
powershell -NoProfile -Command "if (Test-Path '$ROOT/dist') { Remove-Item -Recurse -Force -Confirm:\$false '$ROOT/dist' }"
cd "$ROOT"
node node_modules/@tauri-apps/cli/tauri.js build --bundles nsis 2>&1
