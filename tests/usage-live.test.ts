/**
 * electron/usageLive.cjs: Claude's usage numbers straight from its usage endpoint (what /usage shows), per account,
 * with the token Claude Code saved: read only, never refreshed or logged, sent only to the endpoint
 * (docs/superpowers/specs/2026-12-14-usage-live-design.md).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { parseUsage, createUsageLive, USAGE_URL } = require('../electron/usageLive.cjs')

const ISO = '2026-12-14T10:00:00.000Z'
const EPOCH = Date.parse(ISO) / 1000
const GOOD = { five_hour: { utilization: 19, utilization_precise: 18.8, resets_at: ISO }, seven_day: { utilization: 51, resets_at: ISO }, extra_usage: { utilization: null } }

function rig({ creds = { main: { accessToken: 'tok', expiresAt: 10_000_000 } } as Record<string, object | null>, status = 200, json = GOOD as unknown } = {}) {
  let t = 1_000_000
  const fetched: { url: string; init: { headers: Record<string, string> } }[] = []
  const posted: object[] = []
  const logs: string[] = []
  const live = createUsageLive({
    now: () => t,
    dirOf: (id: string) => `/dirs/${id}`,
    readFile: (p: string) => {
      const id = p.replace(/\\/g, '/').split('/')[2]
      const c = creds[id]
      if (!c) throw new Error('ENOENT')
      return JSON.stringify({ claudeAiOauth: c })
    },
    fetch: async (url: string, init: never) => { fetched.push({ url, init }); return { ok: status >= 200 && status < 300, status, json: async () => json } },
    post: async (body: object) => { posted.push(body) },
    log: (...a: unknown[]) => { logs.push(a.join(' ')) },
  })
  return { live, fetched, posted, logs, at: (ms: number) => { t = ms } }
}

describe('parseUsage', () => {
  it('maps utilization and resets_at (epoch seconds)', () => {
    expect(parseUsage(GOOD)).toEqual({ fiveHour: 19, fiveHourResetsAt: EPOCH, sevenDay: 51, sevenDayResetsAt: EPOCH })
  })
  it('takes extra_usage.utilization when it is a number', () => {
    expect(parseUsage({ ...GOOD, extra_usage: { utilization: 12 } })).toMatchObject({ spendLimit: 12 })
  })
  it('null for a shape it does not know', () => {
    expect(parseUsage({})).toBeNull()
    expect(parseUsage('x')).toBeNull()
    expect(parseUsage(null)).toBeNull()
    expect(parseUsage({ five_hour: { utilization: 'a lot' } })).toBeNull()
  })
})

describe('refresh', () => {
  it('posts usage_limits; the token only in the Authorization header', async () => {
    const r = rig()
    await r.live.refresh(['main'])
    expect(r.fetched).toHaveLength(1)
    expect(r.fetched[0].url).toBe(USAGE_URL)
    expect(USAGE_URL).toBe('https://api.anthropic.com/api/oauth/usage')
    expect(r.fetched[0].init.headers.Authorization).toBe('Bearer tok')
    expect(r.fetched[0].init.headers['anthropic-beta']).toBe('oauth-2025-04-20')
    expect(r.posted).toEqual([{ type: 'usage_limits', accountId: 'main', rateLimits: parseUsage(GOOD) }])
    expect(JSON.stringify(r.posted) + r.logs.join('\n')).not.toContain('tok')
  })

  it('skips an expired or missing token: no request (Review Focus 1)', async () => {
    const r = rig({ creds: { main: { accessToken: 'tok', expiresAt: 5 }, a1: null } })
    await r.live.refresh(['main', 'a1'])
    expect(r.fetched).toHaveLength(0)
    expect(r.posted).toHaveLength(0)
  })

  it('an account with no login does not stop the next (Review Focus 5)', async () => {
    const r = rig({ creds: { a1: null, main: { accessToken: 'tok', expiresAt: 10_000_000 } } })
    await r.live.refresh(['a1', 'main'])
    expect(r.posted).toHaveLength(1)
  })

  it('drops a second ask within 5 s; force does not wait', async () => {
    const r = rig()
    await r.live.refresh(['main'])
    r.at(1_000_000 + 4_000)
    await r.live.refresh(['main'])
    expect(r.fetched).toHaveLength(1)
    r.at(1_000_000 + 6_000)
    await r.live.refresh(['main'])
    expect(r.fetched).toHaveLength(2)
    await r.live.refresh(['main'], { force: true })
    expect(r.fetched).toHaveLength(3)
  })

  it('after a 401 or a strange reply waits 5 min, even when forced (Review Focus 2)', async () => {
    for (const bad of [{ status: 401 }, { json: { nope: 1 } }]) {
      const r = rig(bad)
      await r.live.refresh(['main'])
      expect(r.posted).toHaveLength(0)
      r.at(1_000_000 + 60_000)
      await r.live.refresh(['main'], { force: true })
      expect(r.fetched).toHaveLength(1)
      r.at(1_000_000 + 301_000)
      await r.live.refresh(['main'])
      expect(r.fetched).toHaveLength(2)
    }
  })

  it('a request that throws counts as a failure and never throws out', async () => {
    const r = rig()
    const live = createUsageLive({ now: () => 1, dirOf: () => '/d', readFile: () => JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt: 99 } }), fetch: async () => { throw new Error('offline tok') }, post: async () => {}, log: (...a: unknown[]) => r.logs.push(a.join(' ')) })
    await expect(live.refresh(['main'])).resolves.toBeUndefined()
    expect(r.logs.join('\n')).not.toContain('tok')
  })

  it('one request at a time per account', async () => {
    const r = rig()
    await Promise.all([r.live.refresh(['main'], { force: true }), r.live.refresh(['main'], { force: true })])
    expect(r.fetched).toHaveLength(1)
  })
})

describe('wiring', () => {
  const main = readFileSync('electron/main.cjs', 'utf8')
  const widget = readFileSync('src/Widget.tsx', 'utf8')
  it('main refreshes on start, focus, the page\'s ask and while a Claude session runs', () => {
    expect(main).toMatch(/require\('\.\/usageLive\.cjs'\)/)
    expect(main).toMatch(/app\.on\('browser-window-focus'/)
    expect(main).toMatch(/ipcMain\.on\('usage:refresh'/)
  })
  it('the page asks after a session reports, never after a limits-only event (no loop)', () => {
    expect(widget).toMatch(/e\.type === 'session_status' && e\.session[^\n]*bridge\?\.usage\?\.refresh\?\.\(\)/)
  })
})
