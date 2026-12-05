import { describe, expect, it, beforeEach } from 'vitest'
import { useReaderStore } from '@/stores/reader'

/**
 * 标注浏览模式与精确滚动。
 *
 * 背景：reviewMode 会把 annotateMode 清成 'none' 让指针归标注点击，
 * 但退出时必须把用户原来的画笔/框选模式还回去 —— 曾经直接用当前值恢复，
 * 结果「进浏览 → 退出」会把正在用的手写笔静默关掉。
 */
describe('标注浏览模式', () => {
  beforeEach(() => {
    useReaderStore.setState({
      reviewMode: false,
      reviewPrevMode: 'none',
      annotateMode: 'none',
      scrollTarget: null,
    })
  })

  it('进入时清空标注模式，退出时恢复原模式', () => {
    useReaderStore.getState().setAnnotateMode('pen')
    useReaderStore.getState().toggleReviewMode()

    expect(useReaderStore.getState().reviewMode).toBe(true)
    expect(useReaderStore.getState().annotateMode).toBe('none')

    useReaderStore.getState().toggleReviewMode()

    expect(useReaderStore.getState().reviewMode).toBe(false)
    expect(useReaderStore.getState().annotateMode).toBe('pen')
  })

  it('从框选模式进入也能恢复', () => {
    useReaderStore.getState().setAnnotateMode('rect')
    useReaderStore.getState().toggleReviewMode()
    useReaderStore.getState().toggleReviewMode()
    expect(useReaderStore.getState().annotateMode).toBe('rect')
  })

  it('原本没有标注模式时退出仍是 none', () => {
    useReaderStore.getState().toggleReviewMode()
    useReaderStore.getState().toggleReviewMode()
    expect(useReaderStore.getState().annotateMode).toBe('none')
  })
})

describe('精确滚动目标', () => {
  beforeEach(() => {
    useReaderStore.setState({ scrollTarget: null })
  })

  it('记录页码与页内比例，消费后清除', () => {
    useReaderStore.getState().requestScrollTo(7, 0.42)
    expect(useReaderStore.getState().scrollTarget).toEqual({ page: 7, yRatio: 0.42 })

    useReaderStore.getState().clearScrollTarget()
    expect(useReaderStore.getState().scrollTarget).toBeNull()
  })

  it('不传页内比例时默认页顶', () => {
    useReaderStore.getState().requestScrollTo(3)
    expect(useReaderStore.getState().scrollTarget).toEqual({ page: 3, yRatio: 0 })
  })
})
