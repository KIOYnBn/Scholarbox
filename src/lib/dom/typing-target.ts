/**
 * 判断键盘事件是否发生在「可输入区域」。
 *
 * 全局快捷键（`/` 聚焦搜索、Esc 退出等）必须先问这个函数：
 * 编辑区不一定是 `<input>` —— 笔记编辑器是 CodeMirror，落在
 * `contenteditable` 的 div 上。只看 INPUT/TEXTAREA 会让用户在笔记里
 * 打不出 `/`：一按就被抢去搜索框。
 */
export interface TypingTargetLike {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

/** 输入控件或 contenteditable（含其子节点）时返回 true */
export function isTypingTarget(target: TypingTargetLike | null | undefined): boolean {
  if (!target) return false
  const tag = (target.tagName ?? '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  // 少数情况下事件目标落在 shadow/嵌套节点上，isContentEditable 不可靠
  if (typeof target.closest === 'function') {
    try {
      return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
    } catch {
      return false
    }
  }
  return false
}
