'use strict'

/**
 * usageProbe.cjs — the usage modal's per-model weeks (Current week (Fable) …), which Claude Code's status line does not
 * carry: Claude Code is started in a hidden terminal with its hooks off, /usage is typed, the screen it draws is read,
 * then it is closed. No prompt is sent (no usage is spent) and no token is read by spawn. One probe at a time per
 * account, at most 20 s; a folder of spawn's own (empty) is its working folder. If Claude Code asks whether to trust
 * that empty folder, Yes is chosen there (nothing in it to read or run).
 */

const fs = require('fs')
const path = require('path')

const CSI = /\x1b\[[0-9;?<=>]*[ -\/]*[@-~]/g
const OSC = /\x1b\][\s\S]*?(?:\x07|\x1b\\)/g
const LABEL = /^Current (session|week \(([^)]{1,40})\))$/

/** The rows of a /usage drawing (raw terminal output): the last drawing of each label */
function parseUsage(raw) {
  const tokens = String(raw ?? '').replace(OSC, '').replace(CSI, '\n').replace(/\r/g, '\n').split('\n').map(s => s.trim()).filter(Boolean)
  const rows = new Map()
  for (let i = 0; i < tokens.length; i++) {
    const m = LABEL.exec(tokens[i])
    if (!m) continue
    let pct = null
    let resets = null
    for (let j = i + 1; j < Math.min(tokens.length, i + 10); j++) {
      if (LABEL.test(tokens[j])) break
      const p = /^(\d{1,3})%(?:\s*used)?$/.exec(tokens[j])
      if (p && pct === null) { pct = Number(p[1]); continue }
      const r = /^Resets\s+(.{1,60})$/.exec(tokens[j])
      if (r && pct !== null) { resets = r[1].trim(); break }
    }
    if (pct === null) continue
    const label = tokens[i]
    const inner = m[2]
    const row = m[1] === 'session' ? { key: 'session', label, pct, resets }
      : /^all models$/i.test(inner) ? { key: 'week', label, pct, resets }
        : { key: 'model', label, model: inner.replace(/\s+only$/i, ''), pct, resets }
    if (row.resets === null) delete row.resets
    rows.delete(label)
    rows.set(label, row)
  }
  const order = { session: 0, week: 1, model: 2 }
  return { rows: [...rows.values()].sort((a, b) => order[a.key] - order[b.key]) }
}

const READY = /weekly limit|for shortcuts|\/rc|Advisor|Try "|❯\s*$/m
const TRUST = /trust this folder/i
const DONE = /Current week \(all models\)[\s\S]*?Resets/
const WAIT_AFTER_DONE_MS = 2500 // the per-model rows come a moment after the first ones

/**
 * Probe one account: resolves { ok: true, rows } or { ok: false, reason }. `spawnPty(file, args, opts)` is node-pty's spawn.
 * `env` is the session environment for that account (its CLAUDE_CONFIG_DIR for an extra account).
 */
function probeUsage({ spawnPty, command, env, dir, timeoutMs = 20_000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  return new Promise((resolve) => {
    try { fs.mkdirSync(dir, { recursive: true }) } catch {}
    let p
    try {
      p = spawnPty(command, ['--settings', '{"disableAllHooks":true}'], { cols: 120, rows: 50, cwd: dir, env, name: 'xterm-256color' })
    } catch { resolve({ ok: false, reason: 'start' }); return }
    let out = ''
    let typed = false
    let trusted = false
    let finished = false
    const timers = []
    const later = (f, ms) => { timers.push(setTimer(f, ms)) }
    const end = (r) => {
      if (finished) return
      finished = true
      for (const t of timers) clearTimer(t)
      try { p.write('\x1b') } catch {}
      try { p.kill() } catch {}
      resolve(r)
    }
    later(() => { const u = parseUsage(out); end(u.rows.length ? { ok: true, rows: u.rows } : { ok: false, reason: 'timeout' }) }, timeoutMs)
    p.onData((d) => {
      if (finished) return
      out += d
      if (out.length > 2_000_000) out = out.slice(-1_000_000)
      const plain = out.replace(OSC, '').replace(CSI, ' ')
      if (!trusted && TRUST.test(plain) && !typed) {
        // spawn's own empty folder: Yes (the second row), then on
        trusted = true
        later(() => { try { p.write('\x1b[B') } catch {} }, 200)
        later(() => { try { p.write('\r') } catch {} }, 500)
        out = ''
        return
      }
      if (!typed && READY.test(plain) && (trusted || !TRUST.test(plain))) {
        typed = true
        later(() => { try { p.write('/usage') } catch {} }, 400)
        later(() => { try { p.write('\r') } catch {} }, 1000)
        return
      }
      if (typed && DONE.test(plain) && !timers.done) {
        timers.done = true
        later(() => { const u = parseUsage(out); end(u.rows.length ? { ok: true, rows: u.rows } : { ok: false, reason: 'read' }) }, WAIT_AFTER_DONE_MS)
      }
    })
    p.onExit?.(() => { const u = parseUsage(out); end(u.rows.length ? { ok: true, rows: u.rows } : { ok: false, reason: 'exit' }) })
  })
}

/** One probe at a time per account; a result is kept for a minute */
function createUsageProber({ probe = probeUsage, now = Date.now, keepMs = 60_000, ...base }) {
  const cache = new Map()
  const running = new Map()
  return function usageOf(account, env) {
    const c = cache.get(account)
    if (c && now() - c.at < keepMs) return Promise.resolve(c.r)
    if (running.has(account)) return running.get(account)
    const job = probe({ ...base, env, dir: path.join(base.dirRoot, 'usage-probe') }).then((r) => {
      running.delete(account)
      if (r.ok) cache.set(account, { at: now(), r })
      return r
    })
    running.set(account, job)
    return job
  }
}

module.exports = { parseUsage, probeUsage, createUsageProber }
