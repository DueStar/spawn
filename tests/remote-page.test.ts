/**
 * The phone page (remote.html, src/remote/): its SSE reader, the gap → reopen decision of a stream, the
 * answer payload, and a static guard that the page never reaches for the desktop app's own powers.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createSseParser, type SseEvent } from '../src/remote/sse'
import { freshStream, stepStream } from '../src/remote/chatState'
import { backoff, stream, TOKEN_KEY } from '../src/remote/api'
import { shortDeviceName } from '../src/remote/words'
import { parseBlocks } from '../src/remote/markdown'
import type { AskCard, ChatUpdate, LensStatus } from '../src/chat/types'

const ROOT = join(__dirname, '..')

describe('SSE parser', () => {
  const collect = () => {
    const got: SseEvent[] = []
    return { got, p: createSseParser(e => got.push(e)) }
  }

  it('joins an event split across chunks', () => {
    const { got, p } = collect()
    p.push('event: upd')
    p.push('ate\ndata: {"a"')
    expect(got).toEqual([])
    p.push(':1}\n')
    expect(got).toEqual([])
    p.push('\n')
    expect(got).toEqual([{ event: 'update', data: '{"a":1}' }])
  })

  it('gives several events from one chunk, skipping comments', () => {
    const { got, p } = collect()
    p.push(': hello\n\nevent: ping\ndata: \n\nevent: update\ndata: 1\n\ndata: x\n\n')
    expect(got).toEqual([
      { event: 'ping', data: '' },
      { event: 'update', data: '1' },
      { event: 'message', data: 'x' },
    ])
  })

  it('takes CRLF (also split between chunks) and joins several data lines', () => {
    const { got, p } = collect()
    p.push('event: update\r')
    p.push('\ndata: a\r\ndata: b\r\n\r')
    p.push('\n')
    expect(got).toEqual([{ event: 'update', data: 'a\nb' }])
  })

  it('keeps Korean text whole when the bytes split mid-character (TextDecoder stream)', () => {
    const { got, p } = collect()
    const bytes = new TextEncoder().encode('event: update\ndata: "안녕"\n\n')
    const dec = new TextDecoder()
    for (let i = 0; i < bytes.length; i += 3) p.push(dec.decode(bytes.subarray(i, i + 3), { stream: true }))
    expect(got).toEqual([{ event: 'update', data: '"안녕"' }])
  })
})

describe('stream state: gap → reopen', () => {
  const status = (state: LensStatus['state']): LensStatus => ({ state, since: null, label: null, banner: null, note: null, version: null, hasOlder: false, empty: false })
  const text = (id: string, order: number) => ({ id, order, at: null, kind: 'text' as const, text: id })
  const reset = (rev: number): ChatUpdate => ({ id: 't1', rev, ops: [{ op: 'reset', items: [text('a', 1)], status: status('idle') }] })
  const upsert = (rev: number, id: string, order: number): ChatUpdate => ({ id: 't1', rev, ops: [{ op: 'upsert', items: [text(id, order)] }] })

  it('before the reset, a status is taken alone and nothing is a gap', () => {
    const s0 = freshStream()
    const { next, reopen } = stepStream(s0, { id: 't1', rev: 40, ops: [{ op: 'status', status: status('working') }] }, 't1')
    expect(reopen).toBe(false)
    expect(next.awaiting).toBe(true)
    expect(next.chat.status?.state).toBe('working')
    expect(stepStream(next, upsert(41, 'b', 2), 't1').reopen).toBe(false)
  })

  it('a reset starts it; following revs apply; a skipped rev reopens', () => {
    let s = stepStream(freshStream(), reset(5), 't1').next
    expect(s.awaiting).toBe(false)
    expect(s.chat.items.map(i => i.id)).toEqual(['a'])
    const r1 = stepStream(s, upsert(6, 'b', 2), 't1')
    expect(r1.reopen).toBe(false)
    s = r1.next
    expect(s.chat.items.map(i => i.id)).toEqual(['a', 'b'])
    // an old rev is dropped quietly
    expect(stepStream(s, upsert(6, 'c', 3), 't1')).toEqual({ next: s, reopen: false })
    // rev 8 after 6: a gap
    const r2 = stepStream(s, upsert(8, 'c', 3), 't1')
    expect(r2.reopen).toBe(true)
    expect(r2.next).toBe(s)
  })

  it('after a reopen the old items stay until the new reset replaces them', () => {
    const s = stepStream(freshStream(), reset(5), 't1').next
    const again = freshStream(s.chat)
    expect(again.chat.items.length).toBe(1)
    expect(stepStream(again, upsert(99, 'z', 9), 't1').reopen).toBe(false)
    const r = stepStream(again, reset(100), 't1')
    expect(r.next.awaiting).toBe(false)
    expect(r.next.chat.rev).toBe(100)
  })

  it('ignores an update for another terminal', () => {
    const s = freshStream()
    expect(stepStream(s, { ...reset(1), id: 'other' }, 't1')).toEqual({ next: s, reopen: false })
  })
})

describe('stream()', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const body = (text: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close() } }), { status: 200 })
  const withToken = () => {
    const store = new Map([[TOKEN_KEY, 'tok']])
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
  }

  it('sends the token in the header, hands over updates, and stops for good on a refused event', async () => {
    withToken()
    const fetchMock = vi.fn(async () => body('event: update\ndata: {"id":"t1","rev":1,"ops":[]}\n\nevent: refused\ndata: {"reason":"off"}\n\n'))
    vi.stubGlobal('fetch', fetchMock)
    const got: unknown[] = []
    const states: [string, string | undefined][] = []
    await stream('t1', u => got.push(u), new AbortController().signal, (st, r) => states.push([st, r]))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/stream?id=t1')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    expect(got).toEqual([{ id: 't1', rev: 1, ops: [] }])
    expect(states.at(-1)).toEqual(['refused', 'off'])
  })

  it('opens again after a drop, and drops the token on a 401', async () => {
    withToken()
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async () => (++n === 1 ? body('event: ping\ndata: {}\n\n') : new Response('{}', { status: 401 }))))
    vi.useFakeTimers()
    const done = stream('t1', () => {}, new AbortController().signal)
    await vi.advanceTimersByTimeAsync(1000)
    await done
    vi.useRealTimers()
    expect(n).toBe(2)
    expect(localStorage.getItem(TOKEN_KEY)).toBe(null)
  })
})

describe('the rest of the page', () => {
  it('backs off 1s doubling to 10s', () => {
    expect([0, 1, 2, 3, 4, 9].map(backoff)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000])
  })

  it('names the device shortly', () => {
    expect(shortDeviceName('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('Android · Chrome')
    expect(shortDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari')
    expect(shortDeviceName('')).toBe('Phone')
  })

  it('reads markdown simply: code blocks, lists, links as words', () => {
    expect(parseBlocks('Hi [doc](https://x.y) **b**\n\n- one\n- two\n\n```\n<b>x</b>\n```')).toEqual([
      { kind: 'p', text: 'Hi doc (https://x.y) b' },
      { kind: 'list', ordered: false, items: ['one', 'two'] },
      { kind: 'code', text: '<b>x</b>' },
    ])
  })

  it('answers with the PC cards\' payload shape', async () => {
    const { answerPayload } = await import('../src/remote/Asks')
    const card = { holdId: 'h1' } as AskCard
    expect(answerPayload('t1', card, 'option', 2)).toEqual({ id: 't1', holdId: 'h1', choice: 'option', option: 2 })
    expect(answerPayload('t1', card, 'options', undefined, [[0, 1], []], [null, 'mine'])).toEqual({ id: 't1', holdId: 'h1', choice: 'options', picks: [[0, 1], []], other: [null, 'mine'] })
    expect(answerPayload('t1', card, 'options', undefined, [[1]], [null])).toEqual({ id: 't1', holdId: 'h1', choice: 'options', picks: [[1]] })
    expect(answerPayload('t1', card, 'deny')).toEqual({ id: 't1', holdId: 'h1', choice: 'deny' })
  })
})

describe('static guard: the phone page never reaches the desktop app', () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(tsx?|css)$/.test(f)) files.push(p)
    }
  }
  walk(join(ROOT, 'src', 'remote'))

  it('has its files', () => {
    expect(files.length).toBeGreaterThan(5)
  })

  it.each(['window.claudex', 'window.spawn', 'bridge', 'terminals', '.write(', 'dangerouslySetInnerHTML', 'innerHTML'])('no %s in src/remote', word => {
    const hits = files.filter(f => readFileSync(f, 'utf8').includes(word))
    expect(hits).toEqual([])
  })

  it('remote.html loads only its own entry, nothing from public/', () => {
    const html = readFileSync(join(ROOT, 'remote.html'), 'utf8')
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(r => !r.startsWith('data:'))
    expect(refs).toEqual(['/src/remote/main.tsx'])
  })

  it('vite builds both pages', () => {
    const cfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8')
    expect(cfg).toMatch(/index:\s*fileURLToPath\(new URL\('\.\/index\.html'/)
    expect(cfg).toMatch(/remote:\s*fileURLToPath\(new URL\('\.\/remote\.html'/)
  })
})
