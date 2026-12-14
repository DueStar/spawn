/**
 * status.js — each Claude Code session's context window and the
 * subscription's usage limits, live.
 *
 * Fed by hooks/status-line.cjs, the `statusLine` command Claude Code runs on
 * every state change of an interactive session (the app's sessions get it
 * through their --settings file, electron/terminals.cjs): the numbers are the
 * ones Claude Code hands its status line.
 *
 *   POST /status  { type: 'session_status', sessionId, project, model, modelId, effort?,
 *                   context: { used, size, input, output },
 *                   rateLimits?: { fiveHour, sevenDay, spendLimit, <window>ResetsAt } }
 *   GET  /status  → { sessions: [...] }
 *
 * Same token check as POST /event: server/index.js passes its `requireToken`
 * middleware in. Broadcasts `session_status` (one session); the WS snapshot
 * carries the whole summary as `statuses`. Memory only; a session nothing has
 * been heard from for `staleMs` and is no longer open (`isOpen`) is dropped (a `removed` session_status).
 * The usage limits are the subscription's, not a session's: the last ones heard
 * are kept apart (in `limitsFile` when given), so they still show with no
 * session open or after a restart (`rateLimits` on the summary and each event).
 */

import { readFileSync, writeFileSync } from 'node:fs'

const MAX_STRING_LEN = 200
/** How long numbers from the usage endpoint outrank the status line's (electron/usageLive.cjs asks every 30 s while a session runs) */
const API_FRESH_MS = 120_000

function clampString(val, max = MAX_STRING_LEN) {
  if (typeof val !== 'string') return undefined
  return val.slice(0, max)
}

/** A finite number clamped to [min, max], else null. */
function clampNumber(val, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null
  return Math.min(max, Math.max(min, val))
}

/** Body check for POST /status: an error string, or null when it can be ingested. */
export function validateStatus(body) {
  if (!body || typeof body !== 'object') return 'Missing body'
  if (!body.type || typeof body.type !== 'string') return 'Missing event type'
  // usage_limits: Claude's own numbers from its usage endpoint (electron/usageLive.cjs), an account's, no session
  if (body.type === 'usage_limits') return null
  if (body.type !== 'session_status') return `Unknown status type: ${body.type}`
  if (!body.sessionId || typeof body.sessionId !== 'string') return 'Missing sessionId'
  return null
}

/** An account id as the status line sends it (electron/accounts.cjs): 'main' or an extra account's; anything else is main */
function accountIdOf(raw) {
  return typeof raw === 'string' && /^[a-z0-9]{1,40}$/i.test(raw) ? raw : 'main'
}

function sanitiseRateLimits(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const out = {}
  for (const window of ['fiveHour', 'sevenDay', 'spendLimit']) {
    // used_percentage runs 0-100; spend_limit can run past 100 once exceeded
    const pct = clampNumber(raw[window], 0, 999)
    if (pct !== null) out[window] = pct
    const resets = clampNumber(raw[`${window}ResetsAt`])
    if (resets !== null) out[`${window}ResetsAt`] = resets
  }
  return Object.keys(out).length ? out : undefined
}

/**
 * Codex CLI's usage limits (from its session log, electron/codexWatch.cjs):
 * a primary and a secondary window (5 hours and a week on today's plans),
 * each { usedPercent 0-100, windowMinutes, resetsAt (epoch seconds) }.
 */
function sanitiseCodexLimits(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const one = (w) => {
    const usedPercent = w && typeof w === 'object' ? clampNumber(w.usedPercent, 0, 100) : null
    if (usedPercent === null || usedPercent !== w.usedPercent) return null
    return { usedPercent, windowMinutes: clampNumber(w.windowMinutes, 1, 1_000_000), resetsAt: clampNumber(w.resetsAt) }
  }
  const primary = one(raw.primary)
  const secondary = one(raw.secondary)
  return primary || secondary ? { primary, secondary } : undefined
}

/** Two records alike but for their times (firstSeenAt, updatedAt) */
function sameStatus(a, b) {
  const strip = ({ firstSeenAt, updatedAt, ...rest }) => rest
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b))
}

/** The store: statuses keyed by session id. `now` is injectable for tests. */
export function createStatusStore({ staleMs = 120 * 60_000, now = () => Date.now(), limitsFile, isOpen = () => false } = {}) {
  /** @type {Map<string, object>} sessionId -> status record */
  const statuses = new Map()
  /** The last usage limits any session reported, with `at` (when) */
  let limits
  /** each account's last limits ('main' and extra account ids), `at` each; `limits` is the main one's (older pages read it) */
  const byAccount = {}
  /** The last Codex usage limits a Codex session reported, with `at` */
  let codexLimits
  /** when each account's limits last came from the usage endpoint: the status line's are ignored until API_FRESH_MS later */
  const apiAt = {}
  if (limitsFile) {
    try {
      const saved = JSON.parse(readFileSync(limitsFile, 'utf8'))
      // (before accounts the file was one account's limits: the main one's)
      const all = saved && typeof saved.byAccount === 'object' && saved.byAccount ? saved.byAccount : { main: saved }
      for (const [id, raw] of Object.entries(all)) {
        const clean = sanitiseRateLimits(raw)
        if (clean && accountIdOf(id) === id) byAccount[id] = { ...clean, at: clampNumber(raw.at) ?? 0 }
      }
      limits = byAccount.main
    } catch { /* none yet */ }
  }

  /**
   * Ingest a validated body; returns the event to broadcast, or null when
   * nothing but its time changed (the status line runs every few seconds per
   * session, mostly with the same numbers): the session is kept fresh, and
   * nothing is broadcast or logged.
   */
  function ingest(body, t = now()) {
    const id = clampString(body.sessionId)
    const prev = statuses.get(id)
    const ctx = body.context && typeof body.context === 'object' ? body.context : {}
    const rec = {
      sessionId: id,
      project: clampString(body.project) || prev?.project,
      model: clampString(body.model) || prev?.model,
      modelId: clampString(body.modelId) || prev?.modelId,
      // (absent for a model without effort levels: never carried over from the one before)
      effort: clampString(body.effort, 20),
      context: {
        used: clampNumber(ctx.used, 0, 100),
        size: clampNumber(ctx.size),
        input: clampNumber(ctx.input) ?? 0,
        output: clampNumber(ctx.output) ?? 0,
      },
      rateLimits: sanitiseRateLimits(body.rateLimits),
      accountId: accountIdOf(body.accountId),
      codexLimits: sanitiseCodexLimits(body.codexLimits),
      firstSeenAt: prev?.firstSeenAt ?? t,
      updatedAt: t,
    }
    statuses.set(id, rec)
    let limitsChanged = false
    // the usage endpoint's numbers stand while fresh (the status line rounds down: 50 where /usage says 51)
    if (rec.rateLimits && !(t - (apiAt[rec.accountId] ?? -Infinity) < API_FRESH_MS)) limitsChanged = storeLimits(rec.accountId, rec.rateLimits, t)
    if (rec.codexLimits) {
      limitsChanged ||= JSON.stringify(rec.codexLimits) !== JSON.stringify(codexLimits && { ...codexLimits, at: undefined })
      codexLimits = { ...rec.codexLimits, at: t }
    }
    if (prev && !limitsChanged && sameStatus(prev, rec)) return null
    const used = rec.context.used
    console.log(
      `[status] ${rec.project ?? id} · ${rec.model ?? '?'}` +
      ` · ctx ${used === null ? '?' : Math.round(used) + '%'}` +
      (rec.rateLimits?.fiveHour !== undefined ? ` · 5h ${rec.rateLimits.fiveHour}%` : '') +
      (rec.rateLimits?.sevenDay !== undefined ? ` · 7d ${rec.rateLimits.sevenDay}%` : ''),
    )
    return { type: 'session_status', sessionId: id, session: { ...rec }, rateLimits: limits, rateLimitsByAccount: copyByAccount(), ...(codexLimits ? { codexLimits } : {}), timestamp: t }
  }

  /**
   * Merge an account's limits per window (a report without a window keeps its last one: the status line leaves a
   * window out now and then, mostly around a reset) and save them; true when they changed.
   */
  function storeLimits(accountId, clean, t) {
    const had = byAccount[accountId]
    const merged = { ...(had ?? {}), ...clean, at: undefined }
    const changed = JSON.stringify(merged) !== JSON.stringify(had && { ...had, at: undefined })
    byAccount[accountId] = { ...merged, at: t }
    limits = byAccount.main
    // Written only on a change: the status line runs on every state change of every session
    if (changed && limitsFile) {
      try { writeFileSync(limitsFile, JSON.stringify({ byAccount })) } catch (e) { console.warn(`[status] could not save the usage limits: ${e.message}`) }
    }
    return changed
  }

  /**
   * Ingest a usage_limits body (electron/usageLive.cjs: Claude's usage endpoint, what /usage shows). Returns a
   * limits-only session_status to broadcast, or null when nothing changed or nothing usable came.
   */
  function ingestLimits(body, t = now()) {
    const clean = sanitiseRateLimits(body?.rateLimits)
    if (!clean) return null
    const id = accountIdOf(body.accountId)
    apiAt[id] = t
    if (!storeLimits(id, clean, t)) return null
    return { type: 'session_status', limitsOnly: true, rateLimits: limits, rateLimitsByAccount: copyByAccount(), timestamp: t }
  }

  /**
   * Drop sessions quiet for staleMs, but never one still open: the status line speaks only when Claude does, so an
   * idle session would lose its model and its context in the app. Returns the removal events to broadcast.
   */
  function expireStale(t = now()) {
    const events = []
    for (const [id, rec] of statuses) {
      if (rec.updatedAt >= t - staleMs || isOpen(id)) continue
      statuses.delete(id)
      console.log(`[status] forgot ${rec.project ?? id}: quiet for ${Math.round(staleMs / 60_000)} min`)
      events.push({ type: 'session_status', sessionId: id, removed: true, timestamp: t })
    }
    return events
  }

  function copyByAccount() {
    const out = {}
    for (const [id, l] of Object.entries(byAccount)) out[id] = { ...l }
    return out
  }

  function summary() {
    const list = Array.from(statuses.values())
      .map(rec => ({ ...rec }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
    return { sessions: list, ...(limits ? { rateLimits: { ...limits } } : {}), rateLimitsByAccount: copyByAccount(), ...(codexLimits ? { codexLimits: { ...codexLimits } } : {}) }
  }

  return {
    ingest,
    ingestLimits,
    expireStale,
    summary,
    get: id => statuses.get(id),
    get limits() { return limits },
    has: id => statuses.has(id),
    get size() { return statuses.size },
  }
}

/**
 * Mount POST /status + GET /status on an Express app. `requireToken` is the
 * server's token middleware (server/index.js), handed in rather than imported
 * so this module never pulls in index.js. Returns the store, which is also
 * reachable as app.locals.status. The stale sweep runs every `sweepMs` on an
 * unref'd timer, so importing the server never keeps a process alive.
 */
export function mountStatus(app, { requireToken, broadcast, staleMs, sweepMs = 60_000, now = () => Date.now(), limitsFile, isOpen } = {}) {
  if (typeof requireToken !== 'function') throw new TypeError('mountStatus needs the requireToken middleware')
  const store = createStatusStore({ staleMs, now, limitsFile, isOpen })
  app.locals.status = store

  app.post('/status', requireToken, (req, res) => {
    const validationError = validateStatus(req.body)
    if (validationError) {
      return res.status(400).json({ error: validationError })
    }
    broadcast(req.body.type === 'usage_limits' ? store.ingestLimits(req.body) : store.ingest(req.body))
    res.json({ ok: true })
  })

  app.get('/status', (_req, res) => {
    res.json(store.summary())
  })

  const timer = setInterval(() => {
    for (const event of store.expireStale()) broadcast(event)
  }, sweepMs)
  timer.unref?.()

  return store
}
