/**
 * src/deck/layout.ts — the session board's columns: auto by the count and the board's shape, or 1–3 fixed;
 * a tile never narrower than MIN_W (fewer columns then) — past MIN_H the board scrolls.
 */
import { describe, expect, it } from 'vitest'
import { deckGrid, MIN_W } from '../src/deck/layout'

describe('deckGrid', () => {
  it('auto: 1 full; 2 side by side when wide, stacked when tall; 3–4 two columns; 5+ three', () => {
    expect(deckGrid(1, 'auto', 800, 600)).toEqual({ cols: 1, rows: 1 })
    expect(deckGrid(2, 'auto', 800, 600)).toEqual({ cols: 2, rows: 1 })
    expect(deckGrid(2, 'auto', 420, 700)).toEqual({ cols: 1, rows: 2 })
    expect(deckGrid(3, 'auto', 1000, 800)).toEqual({ cols: 2, rows: 2 })
    expect(deckGrid(4, 'auto', 1000, 800)).toEqual({ cols: 2, rows: 2 })
    expect(deckGrid(5, 'auto', 1200, 800)).toEqual({ cols: 3, rows: 2 })
    expect(deckGrid(9, 'auto', 1200, 900)).toEqual({ cols: 3, rows: 3 })
  })
  it('fixed columns, never more than the tiles; no tile narrower than MIN_W', () => {
    expect(deckGrid(4, '1', 1000, 800)).toEqual({ cols: 1, rows: 4 })
    expect(deckGrid(5, '2', 1000, 800)).toEqual({ cols: 2, rows: 3 })
    expect(deckGrid(2, '3', 1000, 800)).toEqual({ cols: 2, rows: 1 })
    expect(deckGrid(6, '3', MIN_W * 2 + 20, 800)).toEqual({ cols: 2, rows: 3 })
  })
  it('none: no grid', () => {
    expect(deckGrid(0, 'auto', 800, 600)).toEqual({ cols: 1, rows: 0 })
  })
})
