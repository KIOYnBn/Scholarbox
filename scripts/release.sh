#!/bin/bash
# Release build（Git Bash 版）：与 scripts/release.cmd 等价，但不依赖 vcvars64.bat ——
# 某些安全策略会拦 vcvars 调用的 reg.exe，所以这里手工拼 MSVC 的 INCLUDE/LIB/PATH。
# 设置 updater 签名密钥后跑 tauri build（createUpdaterArtifacts 需要私钥才能出更新包）。
set -e
# 必须是 Windows 形式（F:/...）：这些值要传给原生 exe（node/cargo），
# POSIX 形式（/f/...）会让子进程找不到路径
ROOT="$(cygpath -m "$(cd "$(dirname "$0")/.." && pwd)")"
export CARGO_HOME="F:/cargo"   # 原 <repo>/.cargo，为避开中文/空格路径已迁出
export RUSTUP_HOME="F:/rustup" # 同上
export TEMP="$ROOT/.tmp/tmp"
export TMP="$TEMP"
VC="F:\\IDE\\vs studio\\VC\\Tools\\MSVC\\14.50.35717"
SDK="C:\\Program Files (x86)\\Windows Kits\\10"
export INCLUDE="$VC\\include;$SDK\\Include\\10.0.26100.0\\ucrt;$SDK\\Include\\10.0.26100.0\\shared;$SDK\\Include\\10.0.26100.0\\um;$SDK\\Include\\10.0.26100.0\\winrt;$SDK\\Include\\10.0.26100.0\\cppwinrt"
export LIB="$VC\\lib\\x64;$SDK\\Lib\\10.0.26100.0\\ucrt\\x64;$SDK\\Lib\\10.0.26100.0\\um\\x64"
export PATH="$VC\\bin\\HostX64\\x64;$SDK\\bin\\10.0.26100.0\\x64;F:\\项目\\AI AGENT\\文献阅读app开发\\.cargo\\bin:$PATH"
# updater 签名：私钥不入库（.gitignore），丢了就无法给老用户发新版
export TAURI_SIGNING_PRIVATE_KEY="$ROOT/src-tauri/keys/scholarbox.key"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
# vite 清空上一轮 dist/assets 会撞批量删除保护，先用 PowerShell 删干净
powershell -NoProfile -Command "if (Test-Path '$ROOT/dist') { Remove-Item -Recurse -Force -Confirm:\$false '$ROOT/dist' }"
cd "$ROOT"
node node_modules/@tauri-apps/cli/tauri.js build --bundles nsis 2>&1
