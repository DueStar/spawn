/**
 * Usage limits, live (docs/superpowers/specs/2026-12-14-usage-live-design.md): the store merges each account's limits
 * per window (a report without a window keeps its last value: no loading pulse after a reset), takes the numbers
 * Claude's usage endpoint gives (usage_limits, electron/usageLive.cjs), and while those are fresh ignores the status
 * line's (which round differently: 50 against /usage's 51).
 */
import { describe, expect, it } from 'vitest'
import { createStatusStore, validateStatus } from '../server/status.js'
import { reduceMeters } from '../src/meters'

const SID = '11111111-2222-4333-8444-555555555555'
const line = (rateLimits: object) => ({ type: 'session_status', sessionId: SID, context: { used: 10 }, rateLimits })
const api = (rateLimits: object, accountId = 'main') => ({ type: 'usage_limits', accountId, rateLimits })

describe('limits merge per window', () => {
  it('keeps a window a report left out (Review Focus 3)', () => {
    let t = 1
    const s = createStatusStore({ now: () => t })
    s.ingest(line({ fiveHour: 19, fiveHourResetsAt: 500, sevenDay: 50 }))
    t = 2
    s.ingest(line({ sevenDay: 51 }))
    expect(s.summary().rateLimits).toMatchObject({ fiveHour: 19, fiveHourResetsAt: 500, sevenDay: 51 })
  })
})

describe('limits from the usage endpoint', () => {
  it('validateStatus takes usage_limits without a session id', () => {
    expect(validateStatus(api({ fiveHour: 1 }))).toBeNull()
  })

  it('win over the status line while fresh, not after two minutes (Review Focus 4)', () => {
    const s = createStatusStore({ now: () => 0 })
    expect(s.ingestLimits(api({ fiveHour: 19, sevenDay: 51 }), 1000)).not.toBeNull()
    s.ingest(line({ fiveHour: 18, sevenDay: 50 }), 1000 + 60_000)
    expect(s.summary().rateLimits).toMatchObject({ fiveHour: 19, sevenDay: 51 })
    s.ingest(line({ fiveHour: 18, sevenDay: 50 }), 1000 + 121_000)
    expect(s.summary().rateLimits).toMatchObject({ fiveHour: 18, sevenDay: 50 })
  })

  it('an extra account\'s go to that account only', () => {
    const s = createStatusStore({ now: () => 0 })
    s.ingestLimits(api({ fiveHour: 74 }, 'a1b2c3d4'), 5)
    expect(s.summary().rateLimitsByAccount.a1b2c3d4).toMatchObject({ fiveHour: 74 })
    expect(s.summary().rateLimits).toBeUndefined()
  })

  it('returns null when nothing changed, an event when something did', () => {
    const s = createStatusStore({ now: () => 0 })
    const e = s.ingestLimits(api({ fiveHour: 19, sevenDay: 51 }), 1)
    expect(e).toMatchObject({ type: 'session_status', limitsOnly: true, rateLimits: { fiveHour: 19, sevenDay: 51 } })
    expect(s.ingestLimits(api({ fiveHour: 19, sevenDay: 51 }), 2)).toBeNull()
    expect(s.ingestLimits(api({ fiveHour: 20, sevenDay: 51 }), 3)).not.toBeNull()
  })

  it('ignores a body without usable limits', () => {
    const s = createStatusStore({ now: () => 0 })
    expect(s.ingestLimits(api({}), 1)).toBeNull()
    expect(s.ingestLimits({ type: 'usage_limits', accountId: 'main' }, 1)).toBeNull()
  })

  it('the page takes a limits-only event: limits change, sessions do not', () => {
    const prev = { sessions: [], limits: undefined, limitsByAccount: undefined, codexLimits: undefined }
    const next = reduceMeters(prev as never, { type: 'session_status', limitsOnly: true, rateLimits: { fiveHour: 19 }, rateLimitsByAccount: { main: { fiveHour: 19 } }, timestamp: 1 } as never)
    expect(next.limits).toMatchObject({ fiveHour: 19 })
    expect(next.limitsByAccount).toMatchObject({ main: { fiveHour: 19 } })
    expect(next.sessions).toEqual([])
  })
})
