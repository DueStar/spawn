'use strict'

/**
 * deck.cjs — the session board: a floating, always-on-top window that holds the sessions dragged out of the main
 * window, as tiles (src/board/). This is its state, apart from Electron so it can be tested:
 *   - which sessions are out (entries: the terminal id, with its session id, so after a restart the reopened
 *     terminal of the same session takes its place; one never found again goes after a minute)
 *   - the layout (auto, or 1–3 columns) and the window's bounds, kept with the app's state
 *   - the window: opened with the first tile (where the session was let go, or where it was last), closed with
 *     the last; closed by the user, every tile goes back to the main window (the app quitting keeps them)
 * Every change is told to the windows as board:state { ids, layout }. The main page's facts about each tile
 * (name, picture, state; src/board/tiles.ts) pass through as board:tiles, the last kept for a board that loads later.
 */

const LAYOUTS = Object.freeze(['auto', '1', '2', '3'])
const SIZE = Object.freeze({ width: 420, height: 560 })
const PENDING_MS = 60_000
const MAX_TILES = 9

function createBoard({ load, save, makeWindow, mainBounds, workArea, send, now = Date.now }) {
  const savedEntries = (v) => (Array.isArray(v?.entries) ? v.entries.filter(e => e && typeof e.id === 'string' && typeof e.sessionId === 'string').map(e => ({ id: e.id, sessionId: e.sessionId, found: false })) : [])
  const savedBounds = (v) => (v?.bounds && Number.isFinite(v.bounds.width) ? { ...v.bounds } : null)
  const saved = (() => { try { return load() || {} } catch { return {} } })()
  let entries = savedEntries(saved)
  let layout = LAYOUTS.includes(saved.layout) ? saved.layout : 'auto'
  let bounds = savedBounds(saved)
  const started = now()
  let terms = []
  let win = null
  let quitting = false
  let lastTiles = {}

  const ids = () => entries.filter(e => e.found).map(e => e.id)
  const state = () => ({ ids: ids(), layout })
  function keep() {
    try { save({ entries: entries.map(({ id, sessionId }) => ({ id, sessionId })), layout, bounds }) } catch {}
  }
  function tell() { send('deck:state', state()); keep() }

  function clamp(b) {
    const a = workArea({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
    const width = Math.min(b.width, a.width)
    const height = Math.min(b.height, a.height)
    return { x: Math.max(a.x, Math.min(a.x + a.width - width, b.x)), y: Math.max(a.y, Math.min(a.y + a.height - height, b.y)), width, height }
  }
  function openAt(point) {
    if (win) return
    const b = point ? clamp({ x: Math.round(point.x - SIZE.width / 2), y: Math.round(point.y - 16), ...SIZE }) : clamp(bounds ?? { x: 100, y: 100, ...SIZE })
    bounds = b
    win = makeWindow(b)
  }
  let selfClose = false
  function closeWin() {
    const w = win
    win = null
    if (w && !w.closed) { selfClose = true; try { w.close() } catch {} selfClose = false }
  }

  /** A session let go outside the main window (point: the screen point) */
  function add(id, point) {
    const t = terms.find(x => x.id === id)
    if (!t) return { ok: false, reason: 'unknown' }
    if (entries.some(e => e.found && e.id === id)) {
      try { if (win?.isMinimized?.()) win.restore(); win?.show?.(); win?.focus() } catch {}
      return { ok: true }
    }
    if (ids().length >= MAX_TILES) return { ok: false, reason: 'full' }
    entries = entries.filter(e => e.sessionId !== t.sessionId || !t.sessionId)
    entries.push({ id, sessionId: t.sessionId ?? '', found: true })
    if (!win) openAt(bounds && !point ? null : point)
    tell()
    return { ok: true }
  }

  function remove(id) {
    const before = entries.length
    entries = entries.filter(e => e.id !== id)
    if (entries.length === before) return
    if (!ids().length) closeWin()
    tell()
  }

  function setLayout(l) {
    if (!LAYOUTS.includes(l)) return
    layout = l
    tell()
  }

  /** Every terminals:list: entries find their terminals; terminals gone leave */
  function terminals(list) {
    // (the app quitting ends every session: the tiles stay for the next start)
    if (quitting) return
    terms = (Array.isArray(list) ? list : []).filter(t => t && typeof t.id === 'string')
    let changed = false
    const next = []
    for (const e of entries) {
      const t = terms.find(x => x.id === e.id) ?? (e.sessionId ? terms.find(x => x.sessionId === e.sessionId) : undefined)
      if (t) {
        if (!e.found || e.id !== t.id) changed = true
        next.push({ id: t.id, sessionId: t.sessionId ?? e.sessionId, found: true })
      } else if (!e.found && now() - started < PENDING_MS) {
        next.push(e)
      } else changed = true
    }
    entries = next
    if (!changed) return
    if (ids().length && !win) openAt(null)
    if (!ids().length) closeWin()
    tell()
  }

  /** A tile let go at a screen point: over the main window, it goes back */
  function dropped(id, point) {
    const m = mainBounds()
    if (!m || !point) return false
    const inside = point.x >= m.x && point.x < m.x + m.width && point.y >= m.y && point.y < m.y + m.height
    if (inside) remove(id)
    return inside
  }

  /** The board window closed: by the user, every tile goes back; by the app quitting, they stay for the next start */
  /** The saved board, when main reads its state after this was made (the tiles wait for their sessions as at start) */
  function restore(v) {
    if (win || entries.some(e => e.found) || !v || typeof v !== 'object') return
    const got = savedEntries(v)
    if (!got.length && entries.length) return
    entries = got
    if (LAYOUTS.includes(v.layout)) layout = v.layout
    bounds = savedBounds(v) ?? bounds
    if (terms.length) terminals(terms)
  }

  function windowClosed(w) {
    // (a window this module closed itself, or an old one: not the user's close)
    if (w !== undefined && w !== win) return
    win = null
    if (quitting || selfClose) return
    if (entries.length) { entries = []; tell() }
  }

  function moved(b) { if (b && Number.isFinite(b.width)) { bounds = { x: b.x, y: b.y, width: b.width, height: b.height }; keep() } }

  function setTiles(t) { lastTiles = t && typeof t === 'object' ? t : {}; send('deck:tiles', lastTiles) }

  return {
    add, remove, setLayout, terminals, restore, dropped, windowClosed, moved, setTiles, state,
    tiles: () => lastTiles,
    quitting: () => { quitting = true },
    window: () => win,
    focus: () => { try { if (win?.isMinimized?.()) win.restore(); win?.show?.(); win?.focus() } catch {} },
  }
}

module.exports = { createBoard, LAYOUTS, MAX_TILES }
