/**
 * usageLive.cjs — Claude's usage limits straight from its usage endpoint, the numbers `/usage` shows.
 *
 * The status line (hooks/status-line.cjs) only speaks when an answer finishes, now and then leaves a window out, and
 * rounds down; this asks `GET https://api.anthropic.com/api/oauth/usage` for each account with the token Claude Code
 * saved in that account's config dir (`.credentials.json` → claudeAiOauth.accessToken) and hands the numbers to the
 * server (`POST /status` usage_limits, server/status.js ingestLimits).
 *
 * The token is only read: never refreshed (that would log Claude Code out), never written, never logged, sent only in
 * the Authorization header to the endpoint. No file, no token or an expired one (macOS keeps it in the Keychain):
 * the account is skipped and the status line stays its source. A failure (not 2xx, offline, a shape this does not
 * know) rests the account FAIL_REST_MS, so a changed endpoint costs one request every five minutes.
 */
const path = require('path')

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const TIMEOUT_MS = 5_000
/** an ask within this long of the last request is dropped (unless forced) */
const MIN_GAP_MS = 5_000
const FAIL_REST_MS = 5 * 60_000

const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(999, Math.max(0, v)) : null)
const epoch = (iso) => {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

/** The endpoint's reply as the status store's rateLimits, or null for a shape this does not know */
function parseUsage(json) {
  if (!json || typeof json !== 'object') return null
  const out = {}
  for (const [src, dst] of [['five_hour', 'fiveHour'], ['seven_day', 'sevenDay']]) {
    const w = json[src]
    if (!w || typeof w !== 'object') continue
    const p = pct(w.utilization)
    if (p === null) continue
    out[dst] = p
    const r = epoch(w.resets_at)
    if (r !== null) out[`${dst}ResetsAt`] = r
  }
  if (out.fiveHour === undefined && out.sevenDay === undefined) return null
  const extra = json.extra_usage && typeof json.extra_usage === 'object' ? pct(json.extra_usage.utilization) : null
  if (extra !== null) out.spendLimit = extra
  return out
}

/**
 * `dirOf(id)`: the account's Claude config dir. `post(body)`: to the server. Returns { refresh(ids, { force }) },
 * which never throws.
 */
function createUsageLive({ fetch = globalThis.fetch, readFile = (p) => require('fs').readFileSync(p, 'utf8'), now = Date.now, dirOf, post, log = console.log }) {
  /** per account: { busy, lastAt, restUntil } */
  const state = new Map()

  function token(id) {
    try {
      const o = JSON.parse(readFile(path.join(dirOf(id), '.credentials.json')))?.claudeAiOauth
      const tok = o && typeof o.accessToken === 'string' ? o.accessToken : ''
      if (!tok) return null
      if (typeof o.expiresAt === 'number' && o.expiresAt <= now()) return null
      return tok
    } catch { return null }
  }

  async function one(id, force) {
    const s = state.get(id) ?? { busy: false, lastAt: -Infinity, restUntil: -Infinity }
    state.set(id, s)
    const t = now()
    if (s.busy || t < s.restUntil || (!force && t - s.lastAt < MIN_GAP_MS)) return
    const tok = token(id)
    if (!tok) return
    s.busy = true
    s.lastAt = t
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    timer.unref?.()
    try {
      const res = await fetch(USAGE_URL, { headers: { Authorization: `Bearer ${tok}`, 'anthropic-beta': 'oauth-2025-04-20', 'Content-Type': 'application/json' }, signal: ctl.signal })
      const limits = res.ok ? parseUsage(await res.json().catch(() => null)) : null
      if (!limits) {
        s.restUntil = now() + FAIL_REST_MS
        log(`[usage] ${id}: ${res.ok ? 'a reply it does not know' : res.status}, the status line until ${Math.round(FAIL_REST_MS / 60_000)} min from now`)
        return
      }
      await post({ type: 'usage_limits', accountId: id, rateLimits: limits })
    } catch (e) {
      s.restUntil = now() + FAIL_REST_MS
      // (the name only: a message could carry anything)
      log(`[usage] ${id}: ${e?.name === 'AbortError' ? 'timed out' : 'could not reach it'} (${e?.name ?? 'error'})`)
    } finally {
      clearTimeout(timer)
      s.busy = false
    }
  }

  return {
    /** every account at once (one waiting on another doubled the wait); one failing never stops the rest */
    async refresh(ids, { force = false } = {}) {
      await Promise.all([...new Set(ids)].map(id => one(id, force).catch(() => {})))
    },
  }
}

module.exports = { USAGE_URL, parseUsage, createUsageLive }
