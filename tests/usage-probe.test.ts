/**
 * electron/usageProbe.cjs — Claude Code's /usage read off a hidden terminal: the rows it draws (Current session,
 * Current week (all models), Current week (Fable) …) with their percent and reset words, the last drawing of each.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { parseUsage } = require('../electron/usageProbe.cjs')

const raw = readFileSync(join(__dirname, 'fixtures', 'usage', 'raw-usage.txt'), 'utf8')

describe('parseUsage', () => {
  it('reads the session, the week and the per-model weeks from a real /usage drawing (Claude Code 2.1.341)', () => {
    const u = parseUsage(raw)
    expect(u.rows).toEqual([
      { key: 'session', label: 'Current session', pct: 5, resets: '8:40pm (Asia/Seoul)' },
      { key: 'week', label: 'Current week (all models)', pct: 83, resets: 'Dec 11, 5pm (Asia/Seoul)' },
      { key: 'model', label: 'Current week (Fable)', model: 'Fable', pct: 100, resets: 'Dec 11, 5pm (Asia/Seoul)' },
    ])
  })
  it('the last drawing of a row wins; nothing readable: no rows', () => {
    const two = 'Current week (Fable)\n██\n40%\nused\nResets Dec 1\nCurrent week (Fable)\n██\n41%\nused\nResets Dec 2'
    expect(parseUsage(two).rows).toEqual([{ key: 'model', label: 'Current week (Fable)', model: 'Fable', pct: 41, resets: 'Dec 2' }])
    expect(parseUsage('hello').rows).toEqual([])
  })
  it('"Sonnet only" is the model Sonnet', () => {
    expect(parseUsage('Current week (Sonnet only)\n10% used').rows[0]).toMatchObject({ model: 'Sonnet', pct: 10 })
  })
})
