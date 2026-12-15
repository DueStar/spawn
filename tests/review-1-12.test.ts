/**
 * The 1.12.0 self-review's findings, each pinned (main.cjs wiring is read as text, the rest run).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const main = readFileSync(join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')

describe('chat host wiring', () => {
  it('the chat host is handed codexFile, so a Codex tab gets its log', () => {
    const at = main.indexOf("require('./chatHost.cjs').createChatHost({")
    const block = main.slice(at, main.indexOf('send: sendToWindows', at))
    expect(block).toMatch(/codexFile: \(id\) => terminals\?\.codexFile\(id\) \?\? null/)
  })
})

describe('design mode picks', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const D = require('../electron/designPick.cjs')
  it('control characters (ESC, the bracketed-paste end) never reach the text', () => {
    const p = D.sanitizePick({ url: 'http://localhost:3000/\x1b[201~', selector: 'div\x1b', size: { w: 1, h: 1 }, styles: { color: 'red\x1b[201~\r' }, html: '<b>\x1b[201~\x03hi</b>\n', text: 'a\x1b[201~\x9bb' })
    const all = JSON.stringify(p) + D.pickText(p, 'en')
    expect(all).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/)
    expect(p.html).toBe('<b>[201~hi</b>\n')
  })
  it('the picker takes real clicks only (a page script cannot click for the user)', () => {
    const src = readFileSync(join(__dirname, '..', 'electron', 'designPreload.cjs'), 'utf8')
    expect(src).toMatch(/doc\.addEventListener\('click', \(e\) => \{\s*if \(!e\.isTrusted\) return/)
  })
})

describe('phone server', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createRemoteHost } = require('../electron/remoteHost.cjs')
  const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const dev = { id: 'd1', name: 'Phone' }
  function setup(listenResults: { ok: boolean; reason?: string }[] = []) {
    const owners = new Set<string>()
    const chatHost = {
      remoteOpen: vi.fn((id: string, o: string) => { owners.add(`${id} ${o}`); return { ok: true } }),
      remoteClose: vi.fn((id: string, o: string) => { owners.delete(`${id} ${o}`) }),
      remoteViewers: (id: string) => [...owners].filter(k => k.startsWith(id + ' ')).map(k => k.slice(id.length + 1)),
      remoteAnswer: vi.fn(() => ({ ok: true })), onUpdate: () => () => {}, resync: vi.fn(async () => ({ ok: true })), interrupt: vi.fn(() => ({ ok: true })),
    }
    const servers: any[] = []
    const makeServer = (opts: any) => { const s = { opts, listen: vi.fn(async () => listenResults.shift() ?? { ok: true }), close: vi.fn(async () => {}), newCode: () => ({ code: '1', expiresAt: 1 }), revoked: vi.fn() }; servers.push(s); return s }
    const host = createRemoteHost({ userDataDir: '.', pageDir: '.', chatHost, terminals: { list: () => [{ id: T, status: 'running', chat: 'armed' }] }, toPage: () => true, makeServer, devices: { list: () => [], remove: () => true } })
    return { host, chatHost, servers }
  }
  it('a reconnect: the old stream closing late leaves the new one watching', async () => {
    const s = setup()
    const offOld = s.host.api.watch({ id: T, device: dev, emit: () => {}, end: () => {} })
    const offNew = s.host.api.watch({ id: T, device: dev, emit: () => {}, end: () => {} })
    offOld()
    expect(s.chatHost.remoteClose).not.toHaveBeenCalled()
    expect(await s.host.api.interrupt({ id: T, device: dev })).toEqual({ ok: true })
    offNew()
    expect(s.chatHost.remoteClose).toHaveBeenCalledWith(T, 'remote:d1')
    expect(await s.host.api.interrupt({ id: T, device: dev })).toEqual({ ok: false, reason: 'not-watching' })
  })
  it('a listen that failed (port taken) is tried again on the next apply with the same settings', async () => {
    const s = setup([{ ok: false, reason: 'EADDRINUSE' }, { ok: true }])
    const on = { remote: { on: true, port: 47613 }, session: { chatView: true } }
    await s.host.apply(on)
    expect(s.host.state().listening).toBe(false)
    await s.host.apply(on)
    expect(s.servers.length).toBe(2)
    expect(s.host.state().listening).toBe(true)
    await s.host.apply(on)
    expect(s.servers.length).toBe(2)
  })
  it('quit waits for the phone server to close before the lock goes', () => {
    expect(main).toMatch(/remoteHost \? Promise\.race\(\[remoteHost\.stop\(\)/)
    expect(main).not.toMatch(/void remoteHost\?\.stop\(\)/)
  })
})

describe('오늘 할 일', () => {
  it('a removed account (run on main instead): today\'s result counts, no new paid run on every tab open', async () => {
    const { shouldAutoRun } = await import('../src/today')
    const last = { ok: true, date: '2026-12-11', account: 'main', asked: 'a1b2c3d4', model: 'sonnet' }
    expect(shouldAutoRun({ on: true, running: false, today: '2026-12-11', last, accounts: ['a1b2c3d4'], model: 'sonnet' })).toBe(false)
    expect(shouldAutoRun({ on: true, running: false, today: '2026-12-11', last, accounts: ['main'], model: 'sonnet' })).toBe(true)
    // (1.13.6: asked is the list the run was for)
    expect(main).toMatch(/const saved = \{ date, account: first\.account, asked,/)
  })
})
