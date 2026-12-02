// lldwrap.c — ld.lld.exe 前置包装器（真正的 lld 已重命名为 lld-real.exe）。
//
// 为什么需要：clang 在参数过长时会自己写一个中间响应文件再调 lld，而它写出的
// 路径是 ANSI（中文系统 = GBK）；lld 读响应文件按 UTF-8 解释 → 中文路径变乱码
// → "cannot open ... unspecified system_category error"。
// 本包装器把 @file 读出来 GBK→UTF-8 转码到 ASCII 路径的新文件，再交给真正的 lld。
//
// 编译：cl /nologo /O2 /utf-8 lldwrap.c /Fe:ld.lld.exe
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

#define MAX_CMD 32768

static WCHAR g_dir[MAX_CMD];

static char *read_file_bytes(const WCHAR *path, DWORD *out_len) {
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return NULL;
    LARGE_INTEGER size;
    if (!GetFileSizeEx(h, &size) || size.QuadPart > 64 * 1024 * 1024) { CloseHandle(h); return NULL; }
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

static char *ansi_to_utf8(const char *src, DWORD len) {
    int wlen = MultiByteToWideChar(936, 0, src, (int)len, NULL, 0);
    if (wlen <= 0) return NULL;
    WCHAR *wbuf = (WCHAR *)malloc((size_t)wlen * sizeof(WCHAR));
    if (!wbuf) return NULL;
    MultiByteToWideChar(936, 0, src, (int)len, wbuf, wlen);
    int ulen = WideCharToMultiByte(CP_UTF8, 0, wbuf, wlen, NULL, 0, NULL, NULL);
    if (ulen <= 0) { free(wbuf); return NULL; }
    char *ubuf = (char *)malloc((size_t)ulen + 1);
    if (!ubuf) { free(wbuf); return NULL; }
    WideCharToMultiByte(CP_UTF8, 0, wbuf, wlen, ubuf, ulen, NULL, NULL);
    ubuf[ulen] = '\0';
    free(wbuf);
    return ubuf;
}

/* @file → 转码后的新文件（ASCII 路径）；失败返回 NULL */
static const WCHAR *fixup_response(const WCHAR *path) {
    static WCHAR cache[4][MAX_CMD];
    static int idx = 0;

    DWORD len = 0;
    char *bytes = read_file_bytes(path, &len);
    if (!bytes) return NULL;

    int non_ascii = 0;
    for (DWORD i = 0; i < len; i++) {
        if ((unsigned char)bytes[i] >= 0x80) { non_ascii = 1; break; }
    }
    if (!non_ascii) { free(bytes); return NULL; }

    char *utf8 = ansi_to_utf8(bytes, len);
    free(bytes);
    if (!utf8) return NULL;

    WCHAR *slot = cache[idx++ % 4];
    _snwprintf(slot, MAX_CMD - 1, L"%slld-rsp-%lu-%d.txt", g_dir, GetCurrentProcessId(), idx);
    HANDLE h = CreateFileW(slot, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) { free(utf8); return NULL; }
    DWORD w = 0;
    WriteFile(h, utf8, (DWORD)strlen(utf8), &w, NULL);
    CloseHandle(h);
    free(utf8);
    return slot;
}

static void rewrite_args(const WCHAR *rest, WCHAR *out, size_t cap) {
    size_t o = 0;
    const WCHAR *p = rest;
    while (*p && o + 8 < cap) {
        int outer_quoted = (p != rest && p[-1] == L'"');
        if (*p == L'@') {
            const WCHAR *start = p + 1;
            const WCHAR *end;
            if (*start == L'"') { start++; end = wcschr(start, L'"'); if (!end) end = start + wcslen(start); }
            else if (outer_quoted) { end = wcschr(start, L'"'); if (!end) end = start + wcslen(start); }
            else { end = start; while (*end && *end != L' ' && *end != L'\t') end++; }
            WCHAR path[MAX_CMD];
            size_t n = (size_t)(end - start);
            if (n >= MAX_CMD) n = MAX_CMD - 1;
            wcsncpy(path, start, n);
            path[n] = L'\0';

            const WCHAR *replacement = fixup_response(path);
            if (replacement) {
                int w = _snwprintf(out + o, cap - o - 1, L"@%s", replacement);
                if (w > 0) o += (size_t)w;
            } else {
                size_t seg = (size_t)(end - p);
                if (o + seg + 1 < cap) { wcsncpy(out + o, p, seg); o += seg; }
            }
            p = end;
            if (*p == L'"') p++;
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
    wcsncpy(g_dir, self, MAX_CMD - 1);

    WCHAR real[MAX_CMD];
    _snwprintf(real, MAX_CMD - 1, L"%s.lldreal\\ld.lld.exe", self);

    LPWSTR cmd = GetCommandLineW();
    if (*cmd == L'"') { cmd++; while (*cmd && *cmd != L'"') cmd++; if (*cmd) cmd++; }
    else { while (*cmd && *cmd != L' ' && *cmd != L'\t') cmd++; }
    while (*cmd == L' ' || *cmd == L'\t') cmd++;

    WCHAR rewritten[MAX_CMD];
    rewrite_args(cmd, rewritten, MAX_CMD);

    WCHAR launch[MAX_CMD];
    int n = _snwprintf(launch, MAX_CMD - 1, L"\"%s\" %s", real, rewritten);
    if (n < 0) return 2;

    STARTUPINFOW si = { sizeof(si) };
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(NULL, launch, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        fwprintf(stderr, L"lldwrap: CreateProcess failed: %lu\n", GetLastError());
        return 3;
    }
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return (int)code;
}
