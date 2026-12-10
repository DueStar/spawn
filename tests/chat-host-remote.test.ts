/**
 * electron/chatHost.cjs and a phone: its views counted apart from the page's, a phone watching a chat counts as
 * seeing it (its questions are kept with the PC window hidden), its answers checked by the same registry.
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
  host.registerIpc({ handle: (n: string, f: any) => ipc.set(n, f), on: (n: string, f: any) => ipc.set(n, f) }, (fn: any) => (_e: any, arg: any) => fn(arg))
  const call = (n: string, arg?: any) => ipc.get(n)!({}, arg)
  return { host, worker, workers, endpoints, request, bind, call, clearAsking, typed, setList: (l: any[]) => { list = l } }
}


describe('a phone watching a chat (electron/remoteServer.cjs through main)', () => {
  it('opens are counted per owner: the page closing its view never ends the phone\'s', async () => {
    const s = await setup()
    const opens = () => s.worker().posted.filter(m => m.t === 'open' && m.id === A).length
    const closes = () => s.worker().posted.filter(m => m.t === 'close' && m.id === A).length
    s.call('chat:open', A)
    expect(s.host.remoteOpen(A, 'remote:p1')).toEqual({ ok: true })
    expect(opens()).toBe(1)
    s.call('chat:close', A)
    expect(closes()).toBe(0)
    s.host.remoteClose(A, 'remote:p1')
    expect(closes()).toBe(1)
    // the phone alone: its own open and close
    expect(s.host.remoteOpen(B, 'remote:p1')).toEqual({ ok: true })
    expect(s.worker().posted.filter(m => m.t === 'open' && m.id === B).length).toBe(1)
    s.host.remoteClose(B, 'remote:p1')
    expect(s.worker().posted.filter(m => m.t === 'close' && m.id === B).length).toBe(1)
  })

  it('a question is seen while a phone watches its chat, the PC window hidden; it goes back when the phone leaves', async () => {
    const s = await setup()
    s.host.setWindowVisible(false)
    s.host.remoteOpen(A, 'remote:p1')
    const q = s.request('question', A)
    s.bind(q.holdId!, A, 'question')
    expect(q.got).toEqual([])
    s.host.remoteClose(A, 'remote:p1')
    expect(q.got).toEqual([null])
  })

  it('remoteAnswer: only the phone that watches that chat; the registry still checks the rest', async () => {
    const s = await setup()
    s.host.setWindowVisible(false)
    s.host.remoteOpen(A, 'remote:p1')
    const p = s.request('permission', A)
    s.bind(p.holdId!, A, 'permission')
    expect(s.host.remoteAnswer({ id: A, holdId: p.holdId, choice: 'allow' }, 'remote:p2')).toEqual({ ok: false, reason: 'hidden' })
    expect(s.host.remoteAnswer({ id: B, holdId: p.holdId, choice: 'allow' }, 'remote:p1')).toEqual({ ok: false, reason: 'hidden' })
    // (the page's chat:answer is unchanged: the window is hidden)
    expect(s.call('chat:answer', { id: A, holdId: p.holdId, choice: 'allow' })).toEqual({ ok: false, reason: 'hidden' })
    expect(s.host.remoteAnswer({ id: A, holdId: p.holdId, choice: 'allow' }, 'remote:p1')).toEqual({ ok: true })
    expect(JSON.parse(p.got[0]!).hookSpecificOutput.decision.behavior).toBe('allow')
    expect(s.clearAsking).toHaveBeenCalledWith(A)
  })

  it('onUpdate: every update the page gets, with its rev; off() stops it', async () => {
    const s = await setup()
    const got: any[] = []
    const off = s.host.onUpdate((u: any) => got.push(u))
    s.worker().send({ t: 'update', update: { id: A, ops: [{ op: 'status', status: { state: 'idle' } }] } })
    expect(got).toEqual([{ id: A, ops: [{ op: 'status', status: { state: 'idle' } }], rev: 1 }])
    off()
    s.worker().send({ t: 'update', update: { id: A, ops: [] } })
    expect(got.length).toBe(1)
  })

  it('a terminal gone: its phone views go too', async () => {
    const s = await setup()
    s.host.remoteOpen(A, 'remote:p1')
    s.setList([TERMS[1]])
    s.host.onTerminals([TERMS[1]])
    expect(s.host.remoteViewers(A)).toEqual([])
  })
})
