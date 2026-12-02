#!/bin/bash
# 安卓 APK 一键构建（Windows + Git Bash）。
#
# 为什么这么绕：这台机器的项目目录含中文和空格（"AI AGENT"/"文献阅读app开发"），
# 而 Android 工具链在这个环境里有三处硬伤，本脚本逐个绕开：
#   1. rustc → NDK 的 *.cmd 链接器经 cmd /C 会被空格打断 → 用 NDK bin 里的
#      *.exe 包装器（从自身文件名解析 --target，见 .tmp/tmp/clang24.c）
#   2. clang 的中间响应文件是 ANSI(GBK) 编码而 lld 按 UTF-8 读 → 不用 rustc 的
#      .so 链接：cargo 只产静态库，再用 lld 手工在 ASCII 目录（F:/atbin/apklink）
#      链接 .so
#   3. gradle 的临时目录/用户目录默认在系统盘（被沙箱拒写） → GRADLE_USER_HOME
#      与 java.io.tmpdir 指到工作区内（gradle.properties 里用 \u 转义）
#
# 环境布局（2026-12-02 注意）：Rust 工具链已回迁仓库内（.rustup/.cargo，见 release.sh），
# 但 JDK/Android SDK 原在 F:/android-jdk、F:/android-sdk —— 被误删，跑本脚本前需重装：
#   JDK17 zip（华为镜像 openjdk）+ SDK 各包（腾讯镜像 platform-tools/build-tools 34/platform 34+36）
#   解压到仓库 .android/jdk、.android/sdk，并把下面 JAVA_HOME/ANDROID_HOME 改过去。
#   NDK r27c 仍在 F:/ndk/android-ndk-r27c（bin 里的 clang/lld 补丁件完好）。
#   F:/cargo、F:/rustup、F:/android-sdk、F:/android-jdk、F:/atbin 已不存在。
# 用法：bash scripts/build-android.sh [arm64|arm|x86|x86_64|universal]
set -e
ROOT="$(dirname "$0")/.."
ROOT="$(cd "$ROOT" && pwd)"
ABI="${1:-arm64}"
RUST_TARGET="aarch64-linux-android"
case "$ABI" in
  arm64)   RUST_TARGET="aarch64-linux-android"; GRADLE_TASK="assembleArm64Release" ;;
  arm)     RUST_TARGET="armv7-linux-androideabi"; GRADLE_TASK="assembleArmRelease" ;;
  x86)     RUST_TARGET="i686-linux-android"; GRADLE_TASK="assembleX86Release" ;;
  x86_64)  RUST_TARGET="x86_64-linux-android"; GRADLE_TASK="assembleX86_64Release" ;;
  *)       echo "unknown abi: $ABI"; exit 1 ;;
esac
JNI_ABI="$ABI"
[ "$ABI" = "arm64" ] && JNI_ABI="arm64-v8a"
[ "$ABI" = "arm" ] && JNI_ABI="armeabi-v7a"
[ "$ABI" = "x86_64" ] && JNI_ABI="x86_64"

NDK="F:/ndk/android-ndk-r27c"  # 幸存，完好
NDKBIN="$NDK/toolchains/llvm/prebuilt/windows-x86_64/bin"
export NODE_OPTIONS=""
export JAVA_HOME="$ROOT/.android/jdk"      # 需重装，见上
export ANDROID_HOME="$ROOT/.android/sdk"     # 需重装，见上
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export CARGO_HOME="$ROOT/.cargo"
export RUSTUP_HOME="$ROOT/.rustup"
export GRADLE_USER_HOME="$ROOT/.tmp/gradle-home"
export TEMP="$ROOT/.tmp/tmp"
export TMP="$TEMP"
mkdir -p "$TEMP"
export PATH="$(cygpath -u "$ROOT")/.cargo/bin:/f/android-jdk/bin:$NDKBIN:$PATH"

# 1) 前端 → dist → 安卓 assets
cd "$ROOT"
npm run build
ASSETS="$ROOT/src-tauri/gen/android/app/src/main/assets"
rm -rf "$ASSETS"
mkdir -p "$ASSETS"
cp -r dist/* "$ASSETS/"

# 2) Rust 静态库（cargo 只编 staticlib，不触发 .so 链接）
CC_VAR="CC_${RUST_TARGET//-/_}"
CXX_VAR="CXX_${RUST_TARGET//-/_}"
AR_VAR="AR_${RUST_TARGET//-/_}"
# 包装器名与 rust triple 对应：aarch64-linux-android24 → aarch64-linux-android24-clang.exe
API_SUFFIX="24"
case "$RUST_TARGET" in
  aarch64-linux-android)   WRAP="aarch64-linux-android$API_SUFFIX-clang.exe" ;;
  armv7-linux-androideabi) WRAP="armv7a-linux-androideabi$API_SUFFIX-clang.exe" ;;
  i686-linux-android)      WRAP="i686-linux-android$API_SUFFIX-clang.exe" ;;
  x86_64-linux-android)    WRAP="x86_64-linux-android$API_SUFFIX-clang.exe" ;;
esac
export "$CC_VAR=$NDKBIN/$WRAP"
export "$CXX_VAR=${NDKBIN}/${WRAP/-clang.exe/-clang++.exe}"
export "$AR_VAR=$NDKBIN/llvm-ar.exe"
cargo rustc --package scholarbox --manifest-path src-tauri/Cargo.toml \
  --target "$RUST_TARGET" --features tauri/custom-protocol --lib --release \
  --crate-type staticlib

# 3) 手工链接 .so（ASCII 目录，避免 lld 的编码问题）
LINK="$ROOT/.tmp/apklink"
mkdir -p "$LINK"
cp "src-tauri/target/$RUST_TARGET/release/libscholarbox_lib.a" "$LINK/"
(
  cd "$LINK"
  "$NDK/bin/.lldreal/ld.lld.exe" -shared -o libscholarbox_lib.so \
    --whole-archive libscholarbox_lib.a --no-whole-archive \
    -L "$NDK/toolchains/llvm/prebuilt/windows-x86_64/sysroot/usr/lib/$RUST_TARGET/$API_SUFFIX" \
    -landroid -llog -ldl -lm -lc
)
JNI_DIR="$ROOT/src-tauri/gen/android/app/src/main/jniLibs/$JNI_ABI"
mkdir -p "$JNI_DIR"
cp "$LINK/libscholarbox_lib.so" "$JNI_DIR/"

# 4) gradle 打包（跳过它的 rust 任务，Rust 部分上面已手工完成）
cd "$ROOT/src-tauri/gen/android"
./gradlew ":app:$GRADLE_TASK" -x "rustBuild${GRADLE_TASK#assemble}" --no-daemon

APK="$ROOT/src-tauri/gen/android/app/build/outputs/apk/$ABI/release/app-$ABI-release.apk"
OUT="$ROOT/ScholarBox-$(node -p "require('$ROOT/src-tauri/tauri.conf.json').version")-$ABI.apk"
cp "$APK" "$OUT"
echo "APK: $OUT"
ls -la "$OUT"
