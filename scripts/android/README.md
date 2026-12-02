# 安卓交叉编译的三个 Windows 补丁

这个目录里的两个 C 文件是 `scripts/build-android.sh` 依赖的 Windows 补丁件，
针对本机环境（项目路径含中文 + 空格）的 Android 工具链问题：

| 文件 | 编译产物 | 放在哪 | 作用 |
| --- | --- | --- | --- |
| `clang-shim.c` | 4 个 `<triple><api>-clang.exe` | `F:/ndk/android-ndk-r27c/toolchains/llvm/prebuilt/windows-x86_64/bin/` | rustc 调 `.cmd` 链接器会经过一次 cmd 解析，空格路径下引号断裂；换成 .exe 直通，并从自身文件名解析 `--target` |
| `lld-wrapper.c` | `ld.lld.exe`（真 lld 改名到 `.lldreal/ld.lld.exe`） | 同上 | clang 写出的中间响应文件是 ANSI(GBK)，lld 按 UTF-8 读 → 中文路径乱码；包装器把 `@file` 转成 UTF-8 再交给真 lld |

编译（MSVC，静态 CRT 避免 vcruntime 依赖）：

```bat
cl -nologo -O2 -utf-8 -MT clang-shim.c -Fe:clang-shim.exe
cl -nologo -O2 -utf-8 -MT lld-wrapper.c -Fe:ld.lld.exe
```

注意：tauri CLI 的 `node_modules/@tauri-apps/cli-win32-x64-msvc/cli.win32-x64-msvc.node`
里 `clang.cmd` 字符串已二进制补丁为 `clang.exe`（等长替换），否则 CLI 会强行指定
.cmd 链接器并覆盖我们的环境变量。
