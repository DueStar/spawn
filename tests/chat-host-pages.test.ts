/**
 * electron/chatHost.cjs and two app windows (the main one and the session board): each window's chat views are its
 * own (one closing never ends the other's), each window's chats count as seen while that window is shown.
 */

import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createChatHost } = require('../electron/chatHost.cjs')
const { chatHookEntries } = require('../electron/chatHooks.cjs')

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const TERMS = [
  { id: A, tool: 'claude', status: 'running', chat: 'armed', createdAt: 100 },
  { id: B, tool: 'claude', status: 'running', chat: 'armed', createdAt: 200 },
]

class FakeWorker extends EventEmitter {
  posted: any[] = []
  postMessage(m: any) { this.posted.push(m) }
  terminate() { queueMicrotask(() => this.emit('exit', 1)); return Promise.resolve(1) }
  send(m: any) { this.emit('message', m) }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

async function setup(version = '2.1.325 (Claude Code)') {
  const workers: FakeWorker[] = []
  const endpoints: any[] = []
  let list = [...TERMS]
  const clearAsking = vi.fn()
  const typed: any[] = []
  const host = createChatHost({
    terminals: {
      list: () => list, refreshSettings: () => {}, armedCount: () => list.length,
      typeForChat: (id: string, data: string) => { typed.push({ id, data }); return true }, clearAsking,
    },
    send: () => {},
    userDataDir: 'C:\\Users\\user\\AppData\\Roaming\\spawn',
    claudeVersion: async () => version,
    makeWorker: () => { const w = new FakeWorker(); workers.push(w); return w },
    makeEndpoint: (opts: any) => {
      const e = { opts, draining: false, listen: async () => ({ port: 4321, token: 'ab'.repeat(24) }), setDraining: (on: boolean) => { e.draining = on }, close: vi.fn(async () => {}) }
      endpoints.push(e)
      return e
    },
    log: () => {},
  })
  await host.enable()
  const worker = () => workers.at(-1)!
  /** A held request as the endpoint opens it: its responses, its hold id (null: not held) */
  const request = (kind: 'permission' | 'question', id: string) => {
    const got: (string | null)[] = []
    const registry = endpoints[0].opts.holds?.() ?? null
    const holdId = registry ? registry.open(kind, (b: string | null) => got.push(b), { id }) : null
    if (holdId) endpoints[0].opts.onHook(kind === 'question' ? 'PreToolUse' : 'PermissionRequest', new Uint8Array([123, 125]), Date.now(), id, holdId)
    return { got, holdId }
  }
  const bind = (holdId: string, id: string, kind: 'permission' | 'question') => worker().send({ t: 'hold-bind', holdId, id, kind, key: 'k', data: kind === 'question' ? { questions: [{ question: 'Q?', options: [{ label: 'Yes' }, { label: 'No' }] }], labels: ['Yes', 'No'] } : { rules: [{ toolName: 'Bash', ruleContent: 'ls' }] } })
  const ipc = new Map<string, (...a: any[]) => any>()
  host.registerIpc({ handle: (n: string, f: any) => ipc.set(n, f), on: (n: string, f: any) => ipc.set(n, f) }, (fn: any) => (e: any, arg: any) => fn(arg, e))
  const call = (n: string, arg?: any, page = 1) => ipc.get(n)!({ sender: { id: page } }, arg)
  return { host, worker, workers, endpoints, request, bind, call, clearAsking, typed, setList: (l: any[]) => { list = l } }
}


describe('two app windows (main.cjs: the main window is page 1, the board page 2)', () => {
  it('views are counted per window: one closing never ends the other\'s; a window gone closes only its own', async () => {
    const s = await setup()
    const opens = () => s.worker().posted.filter(m => m.t === 'open' && m.id === A).length
    const closes = () => s.worker().posted.filter(m => m.t === 'close' && m.id === A).length
    s.call('chat:open', A, 1)
    s.call('chat:open', A, 2)
    expect(opens()).toBe(1)
    s.call('chat:close', A, 1)
    expect(closes()).toBe(0)
    s.call('chat:open', A, 1)
    s.host.pageGone(2)
    expect(closes()).toBe(0)
    s.call('chat:close', A, 1)
    expect(closes()).toBe(1)
  })

  it('a second window opening a view another window has open: the worker sends it again (it gets it too)', async () => {
    const s = await setup()
    s.call('chat:open', A, 1)
    const before = s.worker().posted.filter(m => m.t === 'resync' || (m.t === 'req' && m.kind === 'resync')).length
    s.call('chat:open', A, 2)
    const posted = s.worker().posted.slice(-1)[0]
    expect(JSON.stringify(posted)).toContain('resync')
    expect(s.worker().posted.filter(m => m.t === 'open' && m.id === A).length).toBe(1)
    // the same window again: nothing more
    const n = s.worker().posted.length
    s.call('chat:open', A, 2)
    expect(s.worker().posted.length).toBe(n)
    void before
  })

  it('a question shown by the board stays while the main window is hidden; hidden board: it goes back', async () => {
    const s = await setup()
    s.call('chat:visible', { id: A }, 2)
    s.host.setWindowVisible(false, 1)
    const q = s.request('question', A)
    s.bind(q.holdId!, A, 'question')
    expect(q.got).toEqual([])
    s.host.setWindowVisible(false, 2)
    expect(q.got).toEqual([null])
  })

  it('an answer from the board for its shown chat passes while the main window is hidden', async () => {
    const s = await setup()
    s.call('chat:visible', { id: A }, 2)
    s.host.setWindowVisible(false, 1)
    const p = s.request('permission', A)
    s.bind(p.holdId!, A, 'permission')
    expect(s.call('chat:answer', { id: A, holdId: p.holdId, choice: 'allow' }, 1)).toEqual({ ok: false, reason: 'hidden' })
    expect(s.call('chat:answer', { id: A, holdId: p.holdId, choice: 'allow' }, 2)).toEqual({ ok: true })
  })

  it('setWindowVisible with no page is the main window, as before', async () => {
    const s = await setup()
    s.call('chat:visible', { id: A }, 1)
    s.host.setWindowVisible(false)
    const q = s.request('question', A)
    s.bind(q.holdId!, A, 'question')
    expect(q.got).toEqual([null])
  })
})
