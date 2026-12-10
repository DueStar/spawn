/**
 * The session board (electron/deck.cjs), from the main window's side: which terminals are out on it, a session
 * let go outside the window sent there, and the facts each tile shows (src/deck/DeckApp.tsx) sent along.
 *
 *   useDeck        the board's state ({ ids: terminal ids, layout }), live
 *   outsideWindow  a pointer (client coordinates) off this window
 *   sendOut        a session let go off the window: to the board, at that screen point
 *   pushTiles      the tiles' facts, sent only when they changed
 */
import { useEffect, useState } from 'react'
import { bridge, type BoardState, type BoardTile } from '../desktop'

const EMPTY: BoardState = { ids: [], layout: 'auto' }

export function useDeck(): BoardState {
  const [st, setSt] = useState<BoardState>(EMPTY)
  useEffect(() => {
    const d = bridge?.deck
    if (!d) return
    let gone = false
    void d.get().then(s => { if (!gone) setSt({ ids: s.ids, layout: s.layout }) }).catch(() => {})
    const off = d.onState(s => setSt(s))
    return () => { gone = true; off() }
  }, [])
  return st
}

export function outsideWindow(p: { x: number; y: number }, w: { innerWidth: number; innerHeight: number } = window): boolean {
  return p.x < 0 || p.y < 0 || p.x >= w.innerWidth || p.y >= w.innerHeight
}

/** The screen point of a client point (Electron: window.screenX/Y are the window's place in DIPs, as its bounds) */
export function screenPoint(p: { x: number; y: number }, w: { screenX: number; screenY: number } = window): { x: number; y: number } {
  return { x: Math.round(w.screenX + p.x), y: Math.round(w.screenY + p.y) }
}

export function sendOut(terminalId: string, p: { x: number; y: number }): void {
  const s = screenPoint(p)
  void bridge?.deck?.add(terminalId, s.x, s.y)
}

let lastSent = ''
export function pushTiles(tiles: Record<string, BoardTile>): void {
  const text = JSON.stringify(tiles)
  if (text === lastSent) return
  lastSent = text
  bridge?.deck?.tiles(tiles)
}
