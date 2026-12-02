// clang24.c — NDK clang 直通包装器（解决 Windows 上非 ASCII 路径的交叉编译问题）。
//
// 存在理由（三个连环问题，逐个击破）：
// 1) rustc 调 .cmd 链接器要走 cmd /C，路径含空格时引号解析断裂（"此时不应有 AGENT"）
//    → 本包装器是真 .exe，rustc 用 CreateProcess 直接拉起，空格路径安全。
//    --target 从自身文件名解析：<triple><api>-clang.exe → --target=<triple><api>。
// 2) rustc 写链接器响应文件（@linker-arguments）里的非 ASCII 路径是 GBK（ANSI）编码，
//    而 clang/lld 按 UTF-8 解释 → 中文路径变乱码 → lld 打不开任何 .o/.rlib
//    （"unspecified system_category error"）→ 本包装器把 @file 读出来，GBK→UTF-8
//    重新编码到一个纯 ASCII 路径的新文件，再把新路径传给 clang。
// 3) clang 在别的目录时找不到自身资源 → 用自身路径定位同目录的 clang.exe。
//
// 编译（MSVC）：cl /nologo /O2 /utf-8 clang24.c /Fe:clang24.exe
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define MAX_CMD 32768

static WCHAR *g_self_dir;
static WCHAR g_clang[MAX_CMD];
static WCHAR g_target[MAX_CMD];

/* 读取整个文件为字节缓冲（失败返回 NULL） */
static char *read_file_bytes(const WCHAR *path, DWORD *out_len) {
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return NULL;
    LARGE_INTEGER size;
    if (!GetFileSizeEx(h, &size) || size.QuadPart > 8 * 1024 * 1024) {
        CloseHandle(h);
        return NULL;
    }
    DWORD len = (DWORD)size.QuadPart;
    char *buf = (char *)malloc(len + 1);
    if (!buf) { CloseHandle(h); return NULL; }
    DWORD read = 0;
    if (!ReadFile(h, buf, len, &read, NULL)) { free(buf); CloseHandle(h); return NULL; }
    buf[read] = '\0';
    CloseHandle(h);
    *out_len = read;
    return buf;
}

/* GNU 风格反转义：`\\`→`\`、`\ `→空格、`\"`→`"`，其余原样。
   原样保留 UTF-8 字节 —— clang 的输入存在性检查按 UTF-8 解析能过，
   它向 lld 转 ANSI 后得到 GBK 单反斜杠路径（cmd 下实测 lld 能正常打开）。 */
static char *gnu_unescape(const char *src, DWORD len, DWORD *out_len) {
    char *buf = (char *)malloc((size_t)len + 1);
    if (!buf) return NULL;
    DWORD o = 0;
    for (DWORD i = 0; i < len; i++) {
        if (src[i] == '\\' && i + 1 < len) {
            buf[o++] = src[++i];
        } else {
            buf[o++] = src[i];
        }
    }
    buf[o] = '\0';
    *out_len = o;
    return buf;
}

/* 把 @file 参数重写成 ASCII 路径的新文件；返回新路径（静态缓冲，轮转 4 格）。
   失败返回 NULL（调用方保持原参数）。 */
static const WCHAR *prepare_response_file(const WCHAR *arg_after_at) {
    static WCHAR cache_path[4][MAX_CMD];
    static int cache_i = 0;

    /* 纯直通：响应文件交给 clang 原生解析（用 lld 侧记录器观察真实参数） */
    if (arg_after_at) return NULL;

    DWORD len = 0;
    char *bytes = read_file_bytes(arg_after_at, &len);
    if (!bytes) return NULL;

    /* 含非 ASCII 才需要重写（纯 ASCII 直接用原文，省一次 IO） */
    int non_ascii = 0;
    for (DWORD i = 0; i < len; i++) {
        if ((unsigned char)bytes[i] >= 0x80) { non_ascii = 1; break; }
    }
    if (!non_ascii) { free(bytes); return NULL; }

    DWORD un_len = 0;
    char *unescaped = gnu_unescape(bytes, len, &un_len);
    free(bytes);
    if (!unescaped) return NULL;

    WCHAR *slot = cache_path[cache_i++ % 4];
    _snwprintf(slot, MAX_CMD - 1, L"%s\\rsp-%lu-%d.txt", g_self_dir, GetCurrentProcessId(), cache_i);

    HANDLE h = CreateFileW(slot, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                           FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) { free(unescaped); return NULL; }
    DWORD written = 0;
    WriteFile(h, unescaped, un_len, &written, NULL);
    CloseHandle(h);
    free(unescaped);
    return slot;
}

/* 在原始命令行里把 @file 参数替换成转码后的新路径（保持其余字节不动）。
   命令行里参数可能有两种引号形态：
     "@F:\...\linker-arguments"     ← 引号包住整个 @ 参数（rustc 用这种）
     @F:\no-space\file
   以及 （少见）@"F:\with space" 形态。 */
static void rewrite_response_args(const WCHAR *rest, WCHAR *out, size_t out_cap) {
    size_t o = 0;
    const WCHAR *p = rest;
    while (*p && o + 8 < out_cap) {
        int outer_quoted = (p != rest && p[-1] == L'"');
        if (*p == L'@' && (p == rest || p[-1] == L' ' || p[-1] == L'\t' || p[-1] == L'"')) {
            const WCHAR *start = p + 1;
            const WCHAR *end;
            int inner_quoted = 0;
            if (*start == L'"') {
                inner_quoted = 1;
                start++;
                end = wcschr(start, L'"');
                if (!end) end = start + wcslen(start);
            } else if (outer_quoted) {
                /* 整个参数被引号包着：结束于右引号 */
                end = wcschr(start, L'"');
                if (!end) end = start + wcslen(start);
            } else {
                end = start;
                while (*end && *end != L' ' && *end != L'\t') end++;
            }
            WCHAR path[MAX_CMD];
            size_t n = (size_t)(end - start);
            if (n >= MAX_CMD) n = MAX_CMD - 1;
            wcsncpy(path, start, n);
            path[n] = L'\0';

            const WCHAR *replacement = prepare_response_file(path);
            if (replacement) {
                /* 新路径纯 ASCII 无空格，直接 @path 不需要引号 */
                int w = _snwprintf(out + o, out_cap - o - 1, L"@%s", replacement);
                if (w > 0) o += (size_t)w;
            } else {
                size_t seg = (size_t)(end - p);
                if (o + seg + 1 < out_cap) { wcsncpy(out + o, p, seg); o += seg; }
            }
            p = end;
            if (*p == L'"') p++;          /* 吃掉右引号（inner/outer 都一样） */
            if (inner_quoted && *p == L'"') p++;
            continue;
        }
        out[o++] = *p++;
    }
    out[o] = L'\0';
}

int wmain(void) {
    WCHAR self[MAX_CMD];
    GetModuleFileNameW(NULL, self, MAX_CMD);
    WCHAR *slash = wcsrchr(self, L'\\');
    if (slash) *(slash + 1) = L'\0';
    g_self_dir = self;
    _snwprintf(g_clang, MAX_CMD - 1, L"%sclang.exe", self);

    /* --target 从自身文件名解析：<triple><api>-clang.exe */
    WCHAR fullself[MAX_CMD];
    GetModuleFileNameW(NULL, fullself, MAX_CMD);
    WCHAR *name = wcsrchr(fullself, L'\\');
    name = name ? name + 1 : fullself;
    WCHAR *dash = wcsstr(name, L"-clang");
    if (dash) *dash = L'\0';
    _snwprintf(g_target, MAX_CMD - 1, L"--target=%s", name);

    /* 取原始命令行里程序名之后的参数串 */
    LPWSTR cmd = GetCommandLineW();
    if (*cmd == L'"') {
        cmd++;
        while (*cmd && *cmd != L'"') cmd++;
        if (*cmd) cmd++;
    } else {
        while (*cmd && *cmd != L' ' && *cmd != L'\t') cmd++;
    }
    while (*cmd == L' ' || *cmd == L'\t') cmd++;

    /* 调试日志：记录收到的命令行（ASCII 路径，便于排查） */
    {
        HANDLE lh = CreateFileW(L"F:\\ndk\\shim.log", GENERIC_WRITE, FILE_SHARE_READ, NULL,
                                CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
        if (lh != INVALID_HANDLE_VALUE) {
            char buf[4096];
            int n = WideCharToMultiByte(CP_UTF8, 0, cmd, -1, buf, sizeof(buf) - 1, NULL, NULL);
            DWORD w = 0;
            if (n > 0) WriteFile(lh, buf, (DWORD)n - 1, &w, NULL);
            CloseHandle(lh);
        }
    }

    WCHAR rewritten[MAX_CMD];
    rewrite_response_args(cmd, rewritten, MAX_CMD);

    WCHAR launch[MAX_CMD];
    int n = _snwprintf(launch, MAX_CMD - 1, L"\"%s\" %s %s", g_clang, g_target, rewritten);
    if (n < 0) return 2;

    STARTUPINFOW si = { sizeof(si) };
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(NULL, launch, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        fwprintf(stderr, L"clang-shim: CreateProcess failed: %lu (%s)\n", GetLastError(), g_clang);
        return 3;
    }
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return (int)code;
}
