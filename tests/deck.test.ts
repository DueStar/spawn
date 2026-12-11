/**
 * electron/deck.cjs — the session board's state: which sessions are out on it (by terminal id, kept with their
 * session id so a restart's reopened terminals find their place again), its layout, its window opened and closed
 * with its first and last tile, a tile dropped back on the main window going back.
 */
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createBoard, LAYOUTS } = require('../electron/deck.cjs')

const T = (id: string, sessionId = `s-${id}`) => ({ id, sessionId })

function setup(saved: any = null, t0 = 0) {
  let clock = t0
  const wins: any[] = []
  const sent: any[] = []
  let kept: any = saved
  const main = { bounds: { x: 0, y: 0, width: 1000, height: 800 } }
  const board = createBoard({
    load: () => kept,
    save: (s: any) => { kept = s },
    makeWindow: (bounds: any) => {
      const w = { bounds, closed: false, shown: 0, minimized: false, isMinimized() { return this.minimized }, restore() { this.minimized = false }, show() {}, close() { this.closed = true; board.windowClosed(this) }, focus() { this.shown++ } }
      wins.push(w)
      return w
    },
    mainBounds: () => main.bounds,
    workArea: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
    send: (channel: string, payload: any) => sent.push({ channel, payload }),
    now: () => clock,
  })
  return { board, wins, sent, kept: () => kept, tick: (ms: number) => { clock += ms } }
}

describe('the session board', () => {
  it('a session dragged out opens the board where it was let go; a second joins it; the state is told and kept', () => {
    const s = setup()
    s.board.terminals([T('a'), T('b')])
    expect(s.board.add('a', { x: 1500, y: 300 })).toEqual({ ok: true })
    expect(s.wins.length).toBe(1)
    expect(s.wins[0].bounds).toEqual({ x: 1290, y: 284, width: 420, height: 560 })
    s.board.add('b', { x: 10, y: 10 })
    expect(s.wins.length).toBe(1)
    expect(s.board.state()).toEqual({ ids: ['a', 'b'], layout: 'auto' })
    expect(s.sent.at(-1)).toEqual({ channel: 'deck:state', payload: { ids: ['a', 'b'], layout: 'auto' } })
    expect(s.kept().entries).toEqual([{ id: 'a', sessionId: 's-a' }, { id: 'b', sessionId: 's-b' }])
  })

  it('an unknown terminal is refused; one already out brings the board forward', () => {
    const s = setup()
    s.board.terminals([T('a')])
    expect(s.board.add('zz', { x: 0, y: 0 })).toEqual({ ok: false, reason: 'unknown' })
    s.board.add('a', { x: 500, y: 500 })
    s.board.add('a', { x: 500, y: 500 })
    expect(s.board.state().ids).toEqual(['a'])
    expect(s.wins[0].shown).toBe(1)
  })

  it('focus brings a minimised board back', () => {
    const s = setup()
    s.board.terminals([T('a')])
    s.board.add('a', { x: 1500, y: 300 })
    s.wins[0].minimized = true
    s.board.focus()
    expect(s.wins[0].minimized).toBe(false)
    expect(s.wins[0].shown).toBe(1)
  })

  it('the last tile going closes the board; closing the board puts every tile back', () => {
    const s = setup()
    s.board.terminals([T('a'), T('b')])
    s.board.add('a', { x: 1500, y: 300 })
    s.board.remove('a')
    expect(s.wins[0].closed).toBe(true)
    s.board.add('a', { x: 1500, y: 300 })
    s.board.add('b', { x: 1500, y: 300 })
    s.wins[1].close()
    expect(s.board.state().ids).toEqual([])
  })

  it('the app quitting closes the window but keeps the tiles for the next start', () => {
    const s = setup()
    s.board.terminals([T('a')])
    s.board.add('a', { x: 1500, y: 300 })
    s.board.quitting()
    s.wins[0].close()
    expect(s.kept().entries).toEqual([{ id: 'a', sessionId: 's-a' }])
  })

  it('a restart: entries find their reopened terminals by session id; the board opens with the first; unfound ones go after a minute', () => {
    const s = setup({ entries: [{ id: 'old-a', sessionId: 's-a' }, { id: 'old-b', sessionId: 's-b' }], layout: '2', bounds: { x: 100, y: 100, width: 600, height: 500 } })
    expect(s.wins.length).toBe(0)
    s.board.terminals([T('new-a', 's-a')])
    expect(s.wins.length).toBe(1)
    expect(s.wins[0].bounds).toEqual({ x: 100, y: 100, width: 600, height: 500 })
    expect(s.board.state()).toEqual({ ids: ['new-a'], layout: '2' })
    s.tick(61_000)
    s.board.terminals([T('new-a', 's-a')])
    expect(s.kept().entries).toEqual([{ id: 'new-a', sessionId: 's-a' }])
  })

  it('a terminal that closes leaves the board', () => {
    const s = setup()
    s.board.terminals([T('a'), T('b')])
    s.board.add('a', { x: 1500, y: 300 })
    s.board.add('b', { x: 1500, y: 300 })
    s.board.terminals([T('b')])
    expect(s.board.state().ids).toEqual(['b'])
  })

  it('layouts: auto and 1–3 columns only', () => {
    const s = setup()
    expect(LAYOUTS).toEqual(['auto', '1', '2', '3'])
    s.board.setLayout('2')
    expect(s.board.state().layout).toBe('2')
    s.board.setLayout('9')
    expect(s.board.state().layout).toBe('2')
  })

  it('a tile let go over the main window goes back; elsewhere it stays', () => {
    const s = setup()
    s.board.terminals([T('a'), T('b')])
    s.board.add('a', { x: 1500, y: 300 })
    s.board.add('b', { x: 1500, y: 300 })
    expect(s.board.dropped('a', { x: 1500, y: 300 })).toBe(false)
    expect(s.board.dropped('a', { x: 400, y: 300 })).toBe(true)
    expect(s.board.state().ids).toEqual(['b'])
  })

  it('the window moved or sized: its bounds kept', () => {
    const s = setup()
    s.board.terminals([T('a')])
    s.board.add('a', { x: 1500, y: 300 })
    s.board.moved({ x: 5, y: 6, width: 700, height: 400 })
    expect(s.kept().bounds).toEqual({ x: 5, y: 6, width: 700, height: 400 })
  })

  it('the main page\'s tile facts reach the board, the last kept for a board that loads later', () => {
    const s = setup()
    const send = vi.fn()
    s.board.setTiles({ a: { name: 'x' } })
    expect(s.board.tiles()).toEqual({ a: { name: 'x' } })
    expect(s.sent.at(-1)).toEqual({ channel: 'deck:tiles', payload: { a: { name: 'x' } } })
    void send
  })
  it('the saved board read after the module was made (main reads its state later): restore() takes it, and the restarted sessions find their tiles', () => {
    const s = setup(null)
    s.board.terminals([])
    s.board.restore({ entries: [{ id: 'a', sessionId: 'sa' }], layout: '2', bounds: { x: 10, y: 20, width: 500, height: 600 } })
    expect(s.wins.length).toBe(0)
    s.board.terminals([T('a')])
    expect(s.board.state()).toEqual({ ids: ['a'], layout: '2' })
    expect(s.wins.length).toBe(1)
    expect(s.wins[0].bounds).toMatchObject({ x: 10, y: 20, width: 500, height: 600 })
    // once tiles are there (or a window is open), a late restore changes nothing
    s.board.restore({ entries: [{ id: 'z', sessionId: 'sz' }], layout: '3' })
    expect(s.board.state()).toEqual({ ids: ['a'], layout: '2' })
  })
  it('main hands the board its saved state once the window state is read', () => {
    const main = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')
    expect(main).toMatch(/state = readWindowState\(stateFile\(\)\)\n\s*board\?\.restore\(state\.board\)/)
  })
})
