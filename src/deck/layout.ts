/**
 * The session board's grid (src/deck/DeckApp.tsx): how many columns for n tiles in a board w × h (its tiles'
 * area, px). 자동: 1 full; 2 side by side when the board is wider than tall, else stacked; 3–4 two columns; 5 and
 * more three. 1×n / 2×n / 3×n fix the columns. Never more columns than tiles, nor a tile narrower than MIN_W:
 * fewer columns then. Rows are as many as needed; a tile under MIN_H tall makes the board scroll (the CSS).
 */
import type { BoardLayout } from '../desktop'

export const MIN_W = 260
export const MIN_H = 200
const GAP = 6

export function deckGrid(n: number, layout: BoardLayout, w: number, h: number): { cols: number; rows: number } {
  if (n <= 0) return { cols: 1, rows: 0 }
  let cols = layout === 'auto'
    ? (n === 1 ? 1 : n === 2 ? (w >= h ? 2 : 1) : n <= 4 ? 2 : 3)
    : Number(layout)
  cols = Math.min(cols, n)
  const fit = Math.max(1, Math.floor((w + GAP) / (MIN_W + GAP)))
  cols = Math.max(1, Math.min(cols, fit))
  return { cols, rows: Math.ceil(n / cols) }
}
