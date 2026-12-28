/** The picture viewer's zoom (src/chat/zoom.ts) */
import { describe, expect, it } from 'vitest'
import { clickZoom, FIT, maxZoom, moveTo, percent, zoomAt } from '../src/chat/zoom'

const f = { w: 800, h: 600, cx: 500, cy: 380, vw: 1000, vh: 800, own: 1600 }

describe('zooming a picture', () => {
  it('keeps the point under the pointer where it is', () => {
    const a = zoomAt(FIT, 2, 600, 400, f)
    expect(a.z).toBe(2)
    expect((600 - f.cx - a.x) / a.z).toBeCloseTo(100)
    expect((400 - f.cy - a.y) / a.z).toBeCloseTo(20)
    const b = zoomAt(a, 3, 600, 400, f)
    expect((600 - f.cx - b.x) / b.z).toBeCloseTo(100)
  })
  it('goes back to as it opened at the bottom, and stops at the top', () => {
    expect(zoomAt({ z: 2, x: 90, y: 40 }, 0.5, 0, 0, f)).toEqual(FIT)
    expect(zoomAt(FIT, 99, 500, 400, f).z).toBe(maxZoom(f))
  })
  it('dragging never leaves an empty edge; a side that fits stays put', () => {
    const s = moveTo({ z: 2, x: 0, y: 0 }, 9999, -9999, f)
    expect(f.cx + s.x - 800).toBe(0)
    expect(f.cy + s.y + 600).toBe(f.vh)
    expect(moveTo({ z: 1.1, x: 0, y: 0 }, 50, 50, f)).toEqual({ z: 1.1, x: 0, y: 0 })
  })
  it('a click goes to its own size, or double when it is already there; the percent is of its own size', () => {
    expect([clickZoom(f), percent(1, f), percent(2, f)]).toEqual([2, 50, 100])
    expect(clickZoom({ ...f, own: 800 })).toBe(2)
    expect(clickZoom({ ...f, own: 4000 })).toBe(5)
  })
})
