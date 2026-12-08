/**
 * electron/codexLens.cjs — a Codex tab's chat view, read only: its rollout log (only inside the Codex sessions folder)
 * becomes the same updates Claude's lens sends, with `source: 'codex'` on the status. Hand-written log lines only.
 */
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createCodexLens, codexFileAllowed } = require('../electron/codexLens.cjs')

const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
const tempDir = () => { const d = mkdtempSync(join(tmpdir(), 'spawn-codex-lens-')); dirs.push(d); return d }

const TS = '2026-12-01T10:00:00.000Z'
const line = (o: object) => JSON.stringify(o) + '\n'
const user = (text: string) => line({ timestamp: TS, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
const asst = (text: string) => line({ timestamp: TS, type: 'response_item', payload: { type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text }] } })
const started = line({ timestamp: TS, type: 'event_msg', payload: { type: 'task_started' } })
const complete = line({ timestamp: TS, type: 'event_msg', payload: { type: 'task_complete', duration_ms: 1200 } })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
/** until `ok()` holds (a loaded machine reads slower), at most 5 s */
async function until(ok: () => boolean) { for (let i = 0; i < 250 && !ok(); i++) await wait(20) }

function setup() {
  const root = tempDir()
  const sessions = join(root, 'sessions')
  mkdirSync(join(sessions, '2026', '12', '01'), { recursive: true })
  const file = join(sessions, '2026', '12', '01', 'rollout-2026-12-01T10-00-00-x.jsonl')
  const updates: any[] = []
  const lens = createCodexLens({ emit: (u: any) => updates.push(u), sessionsDir: sessions, pollMs: 20 })
  const last = (op: string) => { for (let i = updates.length - 1; i >= 0; i--) for (const o of updates[i].ops) if (o.op === op) return o; return null }
  const status = () => { let st: any = null; for (const u of updates) for (const o of u.ops) if (o.op === 'reset' || o.op === 'status') st = o.status; return st }
  return { root, sessions, file, updates, lens, last, status }
}

describe('createCodexLens', () => {
  it('opens a paired tab: a reset with its items and a codex status, then follows what is appended', async () => {
    const s = setup()
    writeFileSync(s.file, user('hello') + started + asst('hi there'))
    s.lens.setTerminals([{ id: 'T1', file: s.file, cwd: 'C:\proj', status: 'running', createdAt: 1 }])
    s.lens.open('T1')
    await until(() => (s.last('reset')?.items.length ?? 0) > 0)
    const reset = s.last('reset')
    expect(reset.items.map((i: any) => [i.kind, i.text])).toEqual([['user', 'hello'], ['text', 'hi there']])
    expect(reset.status.source).toBe('codex')
    expect(s.status().state).toBe('working')
    appendFileSync(s.file, complete)
    await until(() => s.status().state === 'idle')
    expect(s.status().state).toBe('idle')
    expect(s.last('upsert').items.map((i: any) => i.kind)).toEqual(['turn-end'])
    s.lens.dispose()
  })

  it('a tab not yet paired opens empty and loads once its log is known', async () => {
    const s = setup()
    writeFileSync(s.file, user('later'))
    s.lens.setTerminals([{ id: 'T1', file: null, cwd: 'C:\proj', status: 'running', createdAt: 1 }])
    s.lens.open('T1')
    expect(s.last('reset').items).toEqual([])
    s.lens.setTerminals([{ id: 'T1', file: s.file, cwd: 'C:\proj', status: 'running', createdAt: 1 }])
    await until(() => (s.last('reset')?.items.length ?? 0) > 0)
    expect(s.last('reset').items.map((i: any) => i.text)).toEqual(['later'])
    s.lens.dispose()
  })

  it('an exited tab is ended, and reading its log never makes it idle', async () => {
    const s = setup()
    writeFileSync(s.file, user('x') + started + complete)
    s.lens.setTerminals([{ id: 'T1', file: s.file, cwd: 'C:\proj', status: 'exited', createdAt: 1 }])
    s.lens.open('T1')
    await wait(120)
    expect(s.status().state).toBe('ended')
    s.lens.dispose()
  })

  it('a log outside the sessions folder is never read: the view says the pairing is off', async () => {
    const s = setup()
    const outside = join(s.root, 'elsewhere.jsonl')
    writeFileSync(outside, user('secret'))
    s.lens.setTerminals([{ id: 'T1', file: outside, cwd: 'C:\proj', status: 'running', createdAt: 1 }])
    s.lens.open('T1')
    await until(() => !!s.status()?.banner)
    expect(s.last('reset').items).toEqual([])
    expect(s.status().banner).toEqual({ reason: 'mapping' })
    expect(await codexFileAllowed(outside, s.sessions)).toBe(false)
    writeFileSync(s.file, user('ok'))
    expect(await codexFileAllowed(s.file, s.sessions)).toBe(true)
    expect(await codexFileAllowed(join(s.sessions, '..', 'elsewhere.jsonl'), s.sessions)).toBe(false)
    s.lens.dispose()
  })

  it('what only Claude Code has is refused, not faked', () => {
    const s = setup()
    expect(s.lens.unsupported()).toEqual({ ok: false, loaded: 0, reason: 'codex' })
    s.lens.dispose()
  })
})
