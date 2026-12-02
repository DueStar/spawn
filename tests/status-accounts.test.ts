/**
 * Usage limits per account: the status line says which account its session runs under (SPAWN_ACCOUNT_ID, else main),
 * the server keeps each account's last limits apart (rateLimitsByAccount; rateLimits stays the main one's for older
 * pages), and an old usage-limits.json is read as the main account's.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStatusStore } from '../server/status.js'

const require = createRequire(import.meta.url)
const { buildStatus } = require('../hooks/status-line.cjs')

const SID = '11111111-2222-4333-8444-555555555555'
const line = (fiveHour: number) => ({ session_id: SID, model: { display_name: 'Opus' }, context_window: { used_percentage: 10 }, rate_limits: { five_hour: { used_percentage: fiveHour, resets_at: 1000 }, seven_day: { used_percentage: 5 } } })
const body = (accountId: string | undefined, fiveHour: number, sid = SID) => ({ type: 'session_status', sessionId: sid, context: { used: 10 }, rateLimits: { fiveHour, sevenDay: 5 }, ...(accountId ? { accountId } : {}) })

describe('the status line says the account', () => {
  it('SPAWN_ACCOUNT_ID when it is an id, else main', () => {
    expect(buildStatus(line(40), { SPAWN_ACCOUNT_ID: 'a1b2c3d4' }).event.accountId).toBe('a1b2c3d4')
    expect(buildStatus(line(40), {}).event.accountId).toBe('main')
    expect(buildStatus(line(40), { SPAWN_ACCOUNT_ID: '../x' }).event.accountId).toBe('main')
    expect(buildStatus(line(40), { SPAWN_ACCOUNT_ID: 'a'.repeat(80) }).event.accountId).toBe('main')
  })
  it('nothing like an email in the event', () => {
    expect(JSON.stringify(buildStatus(line(40), { SPAWN_ACCOUNT_ID: 'a1b2c3d4' }).event)).not.toContain('@')
  })
})

describe('the server keeps each account\'s limits', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'spawn-status-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('main then an extra account: each its own; rateLimits stays the main one\'s (Review Focus 4)', () => {
    const s = createStatusStore({ now: () => 1 })
    s.ingest(body(undefined, 40))
    const e = s.ingest(body('a1b2c3d4', 90, '22222222-2222-4333-8444-555555555555'))
    expect(e.rateLimitsByAccount.main.fiveHour).toBe(40)
    expect(e.rateLimitsByAccount.a1b2c3d4.fiveHour).toBe(90)
    expect(e.rateLimits.fiveHour).toBe(40)
    const sum = s.summary()
    expect(sum.rateLimitsByAccount.a1b2c3d4.fiveHour).toBe(90)
    expect(sum.rateLimits.fiveHour).toBe(40)
    expect(sum.sessions.find((x: { sessionId: string }) => x.sessionId !== SID).accountId).toBe('a1b2c3d4')
  })
  it('an account id that is not one is main', () => {
    const s = createStatusStore({ now: () => 1 })
    s.ingest(body('../../x', 70))
    expect(s.summary().rateLimitsByAccount.main.fiveHour).toBe(70)
  })
  it('an old usage-limits.json is the main account\'s; written back in the new shape', () => {
    const f = join(dir, 'usage-limits.json')
    writeFileSync(f, JSON.stringify({ fiveHour: 12, at: 1 }))
    const s = createStatusStore({ now: () => 2, limitsFile: f })
    expect(s.summary().rateLimitsByAccount.main.fiveHour).toBe(12)
    expect(s.summary().rateLimits.fiveHour).toBe(12)
    s.ingest(body('a1b2c3d4', 33))
    const saved = JSON.parse(readFileSync(f, 'utf8'))
    expect(saved.byAccount.main.fiveHour).toBe(12)
    expect(saved.byAccount.a1b2c3d4.fiveHour).toBe(33)
    const again = createStatusStore({ now: () => 3, limitsFile: f })
    expect(again.summary().rateLimitsByAccount.a1b2c3d4.fiveHour).toBe(33)
  })
  it('only the main account seen: no other account appears', () => {
    const s = createStatusStore({ now: () => 1 })
    s.ingest(body(undefined, 40))
    expect(Object.keys(s.summary().rateLimitsByAccount)).toEqual(['main'])
  })
})

describe('the page keeps each account\'s limits (src/meters.ts)', async () => {
  const { reduceMeters } = await import('../src/meters')
  const s = (sessionId: string, accountId: string) => ({ sessionId, accountId, context: { used: 1, size: 1, input: 1, output: 1 }, updatedAt: 1 })
  it('the snapshot and each event bring limitsByAccount; one without it keeps what was there', () => {
    let st = reduceMeters({ sessions: [] }, { type: 'session_status', statuses: [], rateLimits: { fiveHour: 40, at: 1 }, rateLimitsByAccount: { main: { fiveHour: 40, at: 1 }, a1b2c3d4: { fiveHour: 90, at: 1 } } } as any)
    expect(st.limitsByAccount?.a1b2c3d4.fiveHour).toBe(90)
    st = reduceMeters(st, { type: 'session_status', sessionId: 's2', session: s('s2', 'a1b2c3d4'), rateLimits: { fiveHour: 40, at: 2 }, rateLimitsByAccount: { main: { fiveHour: 40, at: 1 }, a1b2c3d4: { fiveHour: 95, at: 2 } } } as any)
    expect(st.limitsByAccount?.a1b2c3d4.fiveHour).toBe(95)
    expect(st.sessions[0].accountId).toBe('a1b2c3d4')
    st = reduceMeters(st, { type: 'session_status', sessionId: 's3', session: s('s3', 'main') } as any)
    expect(st.limitsByAccount?.a1b2c3d4.fiveHour).toBe(95)
  })
})
