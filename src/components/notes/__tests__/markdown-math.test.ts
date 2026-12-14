// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { blockDecorationsField, buildPlugin } from '@/components/notes/MarkdownEditor'

/**
 * 实时预览里的公式渲染（回归测试）。
 *
 * 曾经的 bug：按「整行」判断光标是否在公式里 —— Markdown 的段落通常就是一行，
 * 于是段落里的 `$…$` / `$$…$$` 永远露源码、永远渲染不出来。
 * 现在只有光标真的落在公式区间内才露源码。
 */

function mount(doc: string, anchor: number) {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [buildPlugin('live'), blockDecorationsField],
    }),
  })
  // 编辑器挂载后会 dispatch 一次配置 effect；这里补一次选区事务触发同样重算
  view.dispatch({ selection: { anchor } })
  return { view, parent }
}

describe('实时预览：段落内公式', () => {
  it('光标在同一段落但不在公式内 → 渲染', () => {
    const doc = '研究表明，$E=mc^2$ 是质能方程。'
    const { view, parent } = mount(doc, doc.length)
    expect(parent.querySelectorAll('.katex').length).toBe(1)
    view.destroy()
  })

  it('光标在公式内部 → 露源码，便于修改', () => {
    const doc = '研究表明，$E=mc^2$ 是质能方程。'
    const { view, parent } = mount(doc, doc.indexOf('$E') + 4)
    expect(parent.querySelectorAll('.katex').length).toBe(0)
    expect(parent.querySelector('.cm-content')?.textContent).toContain('$E=mc^2$')
    view.destroy()
  })

  it('段落内的 $$…$$ 也渲染（不是只在独立成块时）', () => {
    const doc = '段落 $$x^2$$ 段落'
    const { view, parent } = mount(doc, doc.length)
    expect(parent.querySelectorAll('.katex').length).toBe(1)
    view.destroy()
  })

  it('跨行 $$ 块渲染成块级公式', () => {
    const doc = '段落\n\n$$\n\\int_0^1 x dx\n$$\n\n结尾'
    const { view, parent } = mount(doc, doc.length)
    expect(parent.querySelectorAll('.katex').length).toBe(1)
    expect(parent.querySelector('.katex-display')).not.toBeNull()
    view.destroy()
  })

  it('多个公式各渲染一次，不吞正文', () => {
    const doc = '设 $a$ 与 $b$，其中 $c$ 是常数。'
    const { view, parent } = mount(doc, doc.length)
    expect(parent.querySelectorAll('.katex').length).toBe(3)
    const text = parent.querySelector('.cm-content')?.textContent ?? ''
    expect(text).toContain('设')
    expect(text).toContain('是常数')
    view.destroy()
  })
})
