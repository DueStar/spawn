/** A session's folder changed from its header: `/cd` (src/chat/folder.ts), the tab (terminals.cjs moved), the past list (history.cjs) */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { movedTo, moveFolder } from '../src/chat/folder'

const require = createRequire(import.meta.url)
const { createTerminalManager } = require('../electron/terminals.cjs')
const { listHistory } = require('../electron/history.cjs')

describe('reading "Moved to" on the screen', () => {
  const dir = 'C:\\work\\b dir'
  it('after the last /cd to that folder, a wrapped path too', () => {
    expect(movedTo('❯ /cd C:\\work\\b\n  dir\n  ⎿  Moved to C:\\work\\b dir', dir)).toBe(true)
    expect(movedTo('❯ /cd C:\\work\\b dir\n Trust this folder?', dir)).toBe(false)
    expect(movedTo('⎿ Moved to C:\\work\\b dir\n❯ /cd C:\\work\\a\n ⎿ Moved to C:\\work\\a\n❯ /cd C:\\work\\b dir', dir)).toBe(false)
    expect(movedTo(null, dir)).toBe(false)
  })
  it('waits through the trust question; a refused send and a closed tab end it', async () => {
    const screens = ['❯ /cd /a/b', 'Trust this folder?', '❯ /cd /a/b\n⎿ Moved to /a/b']
    const sent: string[] = []
    const d = { send: async (t: string) => { sent.push(t); return { ok: true as const } }, read: () => screens.shift() ?? '', sleep: async () => {}, alive: () => true }
    expect(await moveFolder('/a/b', d)).toEqual({ ok: true })
    expect(sent).toEqual(['/cd /a/b'])
    expect(await moveFolder('/a/b', { ...d, send: async () => ({ ok: false, reason: 'waiting' }) })).toEqual({ ok: false, why: 'send', reason: 'waiting' })
    expect(await moveFolder('/a/b', { ...d, alive: () => false })).toEqual({ ok: false, why: 'wait' })
  })
})

describe('the tab and the past list', () => {
  let root: string
  const was = process.env.CLAUDE_CONFIG_DIR
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'spawn-folder-')) })
  afterEach(() => { if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = was; rmSync(root, { recursive: true, force: true }) })

  it('the tab reopens in the new folder and the server hears it; a folder that is not there is refused', () => {
    const events: object[] = []
    const pty = { spawn: () => ({ pid: 1, onData() {}, onExit() {}, kill() {}, write() {}, resize() {} }) }
    const terms = createTerminalManager({ repoRoot: join(__dirname, '..'), userDataDir: root, defaultCwd: root, send: () => {}, pty, killTree: () => {}, emit: (e: object) => events.push(e) })
    const to = join(root, 'next'); mkdirSync(to)
    const t = terms.create({ cwd: root })
    expect(terms.moved(t.id, join(root, 'gone'))).toBe(false)
    expect(terms.moved(t.id, to)).toBe(true)
    expect(terms.list()[0]).toMatchObject({ cwd: to, project: 'next' })
    expect(JSON.parse(readFileSync(join(root, 'open-sessions.json'), 'utf8'))[0].cwd).toBe(to)
    expect(events).toContainEqual({ type: 'session_cwd', sessionId: t.sessionId, cwd: to, project: 'next', oldCwd: root })
  })
  it('a conversation moved is listed in the folder it is in now, another in its first', () => {
    process.env.CLAUDE_CONFIG_DIR = root
    const line = (cwd: string, text: string) => JSON.stringify({ type: 'user', cwd, message: { content: text } })
    const put = (project: string, n: number, lines: string[]) => { mkdirSync(join(root, 'projects', project), { recursive: true }); writeFileSync(join(root, 'projects', project, `00000000-0000-4000-8000-00000000000${n}.jsonl`), lines.join('\n') + '\n') }
    put('C--w-b-dir', 1, [line('C:\\w\\a', 'hi'), line('C:\\w\\b dir', 'x'), line('C:\\w\\b dir\\sub', 'y')])
    put('C--w-a', 2, [line('C:\\w\\a', 'hi'), line('C:\\w\\a\\sub', 'x')])
    const by = Object.fromEntries(listHistory({ running: new Set() }).map((h: { id: string; cwd: string }) => [h.id.slice(-1), h.cwd]))
    expect(by).toEqual({ 1: 'C:\\w\\b dir', 2: 'C:\\w\\a' })
  })
})
