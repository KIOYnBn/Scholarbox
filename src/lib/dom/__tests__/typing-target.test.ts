import { describe, expect, it } from 'vitest'
import { isTypingTarget } from '@/lib/dom/typing-target'

/**
 * 全局快捷键（`/` 聚焦搜索）必须先判断是否在输入区。
 * 回归背景：只看 INPUT/TEXTAREA 时，笔记编辑器（contenteditable）里打不出 `/`，
 * 一按就被抢去搜索框。
 */
describe('isTypingTarget', () => {
  it('表单控件算输入区', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'textarea' })).toBe(true)
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true)
  })

  it('contenteditable（笔记编辑器）算输入区', () => {
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it('普通元素不算', () => {
    expect(isTypingTarget({ tagName: 'DIV' })).toBe(false)
    expect(isTypingTarget({ tagName: 'BODY' })).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
    expect(isTypingTarget(undefined)).toBe(false)
  })

  it('isContentEditable 不可靠时回退到 closest', () => {
    const child = { tagName: 'SPAN', closest: (selector: string) => (selector.includes('contenteditable') ? {} : null) }
    expect(isTypingTarget(child)).toBe(true)
  })

  it('closest 抛错按非输入区处理，不影响快捷键', () => {
    const broken = {
      tagName: 'SPAN',
      closest: () => {
        throw new Error('boom')
      },
    }
    expect(isTypingTarget(broken)).toBe(false)
  })
})
