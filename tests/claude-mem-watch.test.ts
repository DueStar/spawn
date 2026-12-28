/**
 * electron/claudeMemWatch.cjs — claude-mem's worker (bun) only grows (2026-12-28); spawn asks it to restart when it holds
 * more than LIMIT_MB, at most once in REST_MS, and leaves it alone otherwise.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const W = require('../electron/claudeMemWatch.cjs')

const health = { status: 'ok', version: '17.18.1', pid: 4242, initialized: true }
function fake(o: { healthOk?: boolean; body?: unknown; shutdownOk?: boolean; down?: boolean } = {}) {
  const calls: string[] = []
  const fetchImpl = async (url: string, init?: { method?: string }) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (o.down) throw new Error('ECONNREFUSED')
    if (url.endsWith('/api/health')) return { ok: o.healthOk ?? true, json: async () => o.body ?? health }
    return { ok: o.shutdownOk ?? true, json: async () => ({}) }
  }
  return { calls, fetchImpl }
}

describe('createClaudeMemWatch', () => {
  it('a worker over the limit is asked to restart, on its own port, and said', async () => {
    const f = fake(); const lines: string[] = []
    const w = W.createClaudeMemWatch({ fetchImpl: f.fetchImpl, port: () => 37777, memMb: async () => 1500, log: (l: string) => lines.push(l) })
    expect(await w.tick()).toBe('restarted')
    expect(f.calls).toEqual(['GET http://127.0.0.1:37777/api/health', 'POST http://127.0.0.1:37777/api/admin/restart'])
    expect(lines[0]).toMatch(/4242 held 1500 MB/)
  })

  it('under the limit, no claude-mem, no worker, or not claude-mem\'s answer: nothing sent', async () => {
    const small = fake()
    expect(await W.createClaudeMemWatch({ fetchImpl: small.fetchImpl, port: () => 37777, memMb: async () => 300 }).tick()).toBe('small')
    expect(small.calls).toHaveLength(1)
    const none = fake()
    expect(await W.createClaudeMemWatch({ fetchImpl: none.fetchImpl, port: () => null, memMb: async () => 5000 }).tick()).toBe('none')
    expect(none.calls).toHaveLength(0)
    const down = fake({ down: true })
    expect(await W.createClaudeMemWatch({ fetchImpl: down.fetchImpl, port: () => 37777, memMb: async () => 5000 }).tick()).toBe('none')
    const other = fake({ body: { ok: true } })
    expect(await W.createClaudeMemWatch({ fetchImpl: other.fetchImpl, port: () => 37777, memMb: async () => 5000 }).tick()).toBe('none')
    expect(other.calls).toHaveLength(1)
  })

  it('once restarted, it rests REST_MS before asking again', async () => {
    let t = 1_000_000
    const f = fake()
    const w = W.createClaudeMemWatch({ fetchImpl: f.fetchImpl, port: () => 37777, memMb: async () => 2000, now: () => t })
    expect(await w.tick()).toBe('restarted')
    t += W.REST_MS - 1
    expect(await w.tick()).toBe('resting')
    t += 2
    expect(await w.tick()).toBe('restarted')
    expect(f.calls.filter(c => c.startsWith('POST'))).toHaveLength(2)
  })

  it('a refused restart is said as failed', async () => {
    const f = fake({ shutdownOk: false })
    expect(await W.createClaudeMemWatch({ fetchImpl: f.fetchImpl, port: () => 37777, memMb: async () => 2000 }).tick()).toBe('failed')
  })
})

describe('reading', () => {
  it('tasklist and ps memory', () => {
    expect(W.parseMemMb('"bun.exe","22876","Console","1","151,600 K"\r\n', 'win32')).toBe(148)
    expect(W.parseMemMb('INFO: No tasks are running which match the specified criteria.', 'win32')).toBeNull()
    expect(W.parseMemMb('  194560\n', 'darwin')).toBe(190)
    expect(W.parseMemMb('', 'darwin')).toBeNull()
  })

  it('the port: claude-mem\'s setting, its default, or null without claude-mem', () => {
    const home = mkdtempSync(join(tmpdir(), 'spawn-cmw-'))
    try {
      const fs = require('fs')
      expect(W.workerPort(fs, home)).toBeNull()
      mkdirSync(join(home, '.claude-mem'))
      writeFileSync(join(home, '.claude-mem', 'settings.json'), JSON.stringify({ CLAUDE_MEM_WORKER_PORT: '38888' }))
      expect(W.workerPort(fs, home)).toBe(38888)
      writeFileSync(join(home, '.claude-mem', 'settings.json'), '{}')
      expect(W.workerPort(fs, home)).toBe(37777)
    } finally { rmSync(home, { recursive: true, force: true }) }
  })

  it('main.cjs starts it at launch', () => {
    const src = readFileSync(join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')
    expect(src).toMatch(/createClaudeMemWatch\([\s\S]{0,300}\.start\(\)/)
  })
})
