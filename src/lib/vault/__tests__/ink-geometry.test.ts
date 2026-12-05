import { describe, expect, it } from 'vitest'
import { inkPressureFactor, inkStrokeToOutline, inkStrokeBounds } from '@/lib/vault/annotations'
import type { InkPoint } from '@/lib/vault/schema'

/**
 * 手写笔迹的几何：笔压必须真正影响渲染宽度。
 *
 * 之前采集了 pressure 但渲染用固定 strokeWidth，「笔压变宽」是假的。
 * 现在渲染走 inkStrokeToOutline（变宽填充轮廓），这里锁住几何契约。
 */
describe('inkStrokeToOutline', () => {
  const line = (pressure: number): InkPoint[] => [
    { x: 0.2, y: 0.2, p: pressure },
    { x: 0.4, y: 0.2, p: pressure },
    { x: 0.6, y: 0.2, p: pressure },
  ]

  it('点数不足两点时返回 null（由调用方画圆点）', () => {
    expect(inkStrokeToOutline([])).toBeNull()
    expect(inkStrokeToOutline([{ x: 0.5, y: 0.5 }])).toBeNull()
  })

  it('生成闭合轮廓而不是描边路径', () => {
    const d = inkStrokeToOutline(line(0.5), 1000, 4)
    expect(d).toBeTruthy()
    expect(d!.startsWith('M ')).toBe(true)
    expect(d!.endsWith('Z')).toBe(true)
    // 轮廓由左右两条边 + 两个半圆帽组成
    expect(d!.match(/A /g)?.length).toBe(2)
  })

  it('笔压越大轮廓越宽', () => {
    const thin = inkStrokeToOutline(line(0.15), 1000, 4)!
    const thick = inkStrokeToOutline(line(0.95), 1000, 4)!
    // 同样一条水平线：提取所有 y 坐标的跨度作为宽度近似
    const span = (d: string) => {
      const ys = [...d.matchAll(/[ML]\s[\d.-]+\s([\d.-]+)/g)].map((m) => Number(m[1]))
      return Math.max(...ys) - Math.min(...ys)
    }
    expect(span(thick)).toBeGreaterThan(span(thin))
  })

  it('y 单位随页高比缩放（横纵等比）', () => {
    const points: InkPoint[] = [
      { x: 0.5, y: 0, p: 0.5 },
      { x: 0.5, y: 1, p: 0.5 },
    ]
    const d = inkStrokeToOutline(points, 1414, 4)!
    const ys = [...d.matchAll(/[ML]\s[\d.-]+\s([\d.-]+)/g)].map((m) => Number(m[1]))
    expect(Math.max(...ys)).toBeCloseTo(1414, 0)
  })
})

describe('inkPressureFactor', () => {
  it('无压感（鼠标）按 0.5 基准，宽度系数为 1', () => {
    expect(inkPressureFactor(undefined)).toBeCloseTo(1, 5)
    expect(inkPressureFactor(0.5)).toBeCloseTo(1, 5)
  })

  it('夹紧到 [0.45, 1.55] 区间', () => {
    expect(inkPressureFactor(0)).toBeCloseTo(0.45, 5)
    expect(inkPressureFactor(1)).toBeCloseTo(1.55, 5)
    expect(inkPressureFactor(2)).toBeCloseTo(1.55, 5)
  })
})

describe('inkStrokeBounds', () => {
  it('返回笔迹外接框', () => {
    const bounds = inkStrokeBounds([
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.3 },
      { x: 0.3, y: 0.8 },
    ])
    expect(bounds).toEqual({ x: 0.1, y: 0.2, w: 0.4, h: 0.6000000000000001 })
  })
})
