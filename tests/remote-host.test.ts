/**
 * electron/remoteHost.cjs — the phone's calls wired to the chat host and the page: a send only for a chat that phone
 * watches and only through the page; an answer under that phone's own name; the server on with both switches.
 */
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createRemoteHost, PAGE_WAIT_MS } = require('../electron/remoteHost.cjs')

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const dev = { id: 'd1', name: 'Phone' }

function setup(o: { toPage?: (c: string, p: any) => boolean } = {}) {
  const viewers = new Map<string, string[]>()
  const taps = new Set<(u: any) => void>()
  const chatHost = {
    remoteOpen: vi.fn((id: string, owner: string) => { viewers.set(id, [...(viewers.get(id) ?? []), owner]); return { ok: true } }),
    remoteClose: vi.fn((id: string, owner: string) => { viewers.set(id, (viewers.get(id) ?? []).filter(x => x !== owner)) }),
    remoteViewers: (id: string) => viewers.get(id) ?? [],
    remoteAnswer: vi.fn(() => ({ ok: true })),
    onUpdate: (f: any) => { taps.add(f); return () => taps.delete(f) },
    resync: vi.fn(async () => ({ ok: true })),
    interrupt: vi.fn(() => ({ ok: true })),
  }
  const sent: any[] = []
  const toPage = o.toPage ?? ((c: string, p: any) => { sent.push([c, p]); return true })
  const servers: any[] = []
  const makeServer = (opts: any) => { const s = { opts, listen: vi.fn(async () => ({ ok: true, port: opts.port })), close: vi.fn(async () => {}), newCode: () => ({ code: '123456', expiresAt: 1 }), revoked: vi.fn() }; servers.push(s); return s }
  const devices = { list: () => [], remove: vi.fn(() => true), add: vi.fn(), check: vi.fn() }
  const throttle = vi.fn()
  const host = createRemoteHost({ userDataDir: '.', pageDir: '.', chatHost, terminals: { list: () => [{ id: T, status: 'running', title: 'Spawn', tool: 'claude', chat: 'armed' }] }, toPage, setThrottle: throttle, makeServer, devices })
  return { host, chatHost, sent, servers, throttle, taps, devices }
}

describe('remoteHost', () => {
  it('watch: the chat opened under the phone\'s name, its updates only, a resync first; the end closes it', () => {
    const s = setup()
    const got: any[] = []
    const off = s.host.api.watch({ id: T, device: dev, emit: (e: string, d: any) => got.push([e, d]), end: () => {} })
    expect(s.chatHost.remoteOpen).toHaveBeenCalledWith(T, 'remote:d1')
    expect(s.chatHost.resync).toHaveBeenCalledWith(T)
    for (const f of s.taps) { f({ id: 'other', ops: [], rev: 1 }); f({ id: T, ops: [], rev: 2 }) }
    expect(got).toEqual([['update', { id: T, ops: [], rev: 2 }]])
    off()
    expect(s.chatHost.remoteClose).toHaveBeenCalledWith(T, 'remote:d1')
    expect(s.taps.size).toBe(0)
  })
  it('send: refused unless that phone watches the chat; else asked of the page and its answer returned', async () => {
    const s = setup()
    expect(await s.host.api.send({ id: T, text: 'hi', device: dev })).toEqual({ ok: false, reason: 'not-watching' })
    expect(s.sent).toEqual([])
    s.host.api.watch({ id: T, device: dev, emit: () => {}, end: () => {} })
    const p = s.host.api.send({ id: T, text: 'hi', device: dev })
    expect(s.sent[0][0]).toBe('remote:send')
    expect(s.sent[0][1]).toMatchObject({ id: T, text: 'hi' })
    s.host.onPageReply({ reqId: s.sent[0][1].reqId, result: { ok: false, reason: 'prompt-busy' } })
    expect(await p).toEqual({ ok: false, reason: 'prompt-busy' })
  })
  it('send: no page, or no answer in time → page', async () => {
    vi.useFakeTimers()
    try {
      const s = setup()
      s.host.api.watch({ id: T, device: dev, emit: () => {}, end: () => {} })
      const p = s.host.api.send({ id: T, text: 'hi', device: dev })
      vi.advanceTimersByTime(PAGE_WAIT_MS + 1)
      expect(await p).toEqual({ ok: false, reason: 'page' })
      const s2 = setup({ toPage: () => false })
      s2.host.api.watch({ id: T, device: dev, emit: () => {}, end: () => {} })
      expect(await s2.host.api.send({ id: T, text: 'hi', device: dev })).toEqual({ ok: false, reason: 'page' })
    } finally { vi.useRealTimers() }
  })
  it('answer: under that phone\'s own name, a device field in the body never counts', () => {
    const s = setup()
    s.host.api.answer({ id: T, holdId: 'h', choice: 'allow', device: dev })
    expect(s.chatHost.remoteAnswer).toHaveBeenCalledWith({ id: T, holdId: 'h', choice: 'allow' }, 'remote:d1')
  })
  it('interrupt: only a chat that phone watches', () => {
    const s = setup()
    expect(s.host.api.interrupt({ id: T, device: dev })).toEqual({ ok: false, reason: 'not-watching' })
    expect(s.chatHost.interrupt).not.toHaveBeenCalled()
  })
  it('apply: on only with both switches; the page unthrottled while it listens; off closes it', async () => {
    const s = setup()
    await s.host.apply({ remote: { on: true, port: 47613 }, session: { chatView: false } })
    expect(s.servers.length).toBe(0)
    await s.host.apply({ remote: { on: true, port: 47613 }, session: { chatView: true } })
    expect(s.servers[0].opts.port).toBe(47613)
    expect(s.throttle).toHaveBeenLastCalledWith(true)
    expect(s.host.state()).toMatchObject({ on: true, listening: true, url: 'http://127.0.0.1:47613' })
    await s.host.apply({ remote: { on: false, port: 47613 }, session: { chatView: true } })
    expect(s.servers[0].close).toHaveBeenCalled()
    expect(s.throttle).toHaveBeenLastCalledWith(false)
    expect(s.host.newCode()).toEqual({ ok: false, reason: 'off' })
  })
  it('remove: the device goes and its streams end', async () => {
    const s = setup()
    await s.host.apply({ remote: { on: true, port: 47613 }, session: { chatView: true } })
    expect(s.host.remove('d1')).toBe(true)
    expect(s.servers[0].revoked).toHaveBeenCalledWith('d1')
  })
})
