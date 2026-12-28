'use strict'
/**
 * claudeMemWatch.cjs — claude-mem's background worker (bun) only grows: it starts with the first session's hook and
 * keeps running for days (the user, 2026-12-28: "컴쓰다보면 진짜엄청쌓이구줄어들지가않더라구"; a fresh worker went
 * 152 → 188 MB in its first 15 minutes). spawn looks at it every few minutes and, when it holds more than LIMIT_MB,
 * asks it to restart through its own local endpoint (POST /api/admin/restart, localhost only): a fresh worker is up
 * again in about 8 s and takes the queued work from its database. Not a plain stop: only a prompt's hook starts the
 * worker again, and the tool hooks in between drop what they saw ("Live observer handoff unavailable; skipped event").
 *
 * Nothing happens without claude-mem (no ~/.claude-mem/settings.json) or when its worker is not running.
 */
const path = require('path')
const { execFile } = require('child_process')

const LIMIT_MB = 1024
const EVERY_MS = 10 * 60_000
const FIRST_MS = 2 * 60_000
/** At most one restart in this long, whatever it holds */
const REST_MS = 30 * 60_000
const DEFAULT_PORT = 37777

/** The worker's port from ~/.claude-mem/settings.json, or null without claude-mem */
function workerPort(fs, home) {
  let raw
  try { raw = fs.readFileSync(path.join(home, '.claude-mem', 'settings.json'), 'utf8') } catch { return null }
  try {
    const n = Number(JSON.parse(raw).CLAUDE_MEM_WORKER_PORT)
    return Number.isInteger(n) && n > 0 && n < 65536 ? n : DEFAULT_PORT
  } catch { return DEFAULT_PORT }
}

/** The memory one process holds, in MB (Windows: tasklist's "Mem Usage"; elsewhere ps rss), or null */
function readMemMb(pid, platform = process.platform) {
  return new Promise(resolve => {
    const [cmd, args] = platform === 'win32'
      ? ['tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']]
      : ['ps', ['-o', 'rss=', '-p', String(pid)]]
    execFile(cmd, args, { timeout: 10_000, windowsHide: true }, (err, out) => {
      if (err) return resolve(null)
      resolve(parseMemMb(String(out), platform))
    })
  })
}

/** `"bun.exe","22876","Console","1","190,428 K"` → 186; ps's `  194996` (KB) → 190 */
function parseMemMb(out, platform = process.platform) {
  if (platform === 'win32') {
    const m = /"([\d.,\s\u00a0]+)\s*K"\s*$/m.exec(out.trim())
    if (!m) return null
    const kb = Number(m[1].replace(/[^\d]/g, ''))
    return Number.isFinite(kb) && kb > 0 ? Math.round(kb / 1024) : null
  }
  const kb = Number(out.trim())
  return Number.isFinite(kb) && kb > 0 ? Math.round(kb / 1024) : null
}

/**
 * @param {object} o
 * @param {(url: string, init?: object) => Promise<{ ok: boolean, json: () => Promise<any> }>} o.fetchImpl
 * @param {() => number|null} o.port  the worker's port, or null without claude-mem
 * @param {(pid: number) => Promise<number|null>} o.memMb
 * @param {() => number} [o.now]
 * @param {(line: string) => void} [o.log]
 */
function createClaudeMemWatch({ fetchImpl, port, memMb, now = Date.now, log = () => {}, limitMb = LIMIT_MB }) {
  let stoppedAt = -Infinity
  let busy = false
  const timeout = ms => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined)

  /** One look: 'none' (no claude-mem or worker), 'small', 'resting', 'restarted' or 'failed' */
  async function tick() {
    if (busy) return 'resting'
    busy = true
    try {
      const p = port()
      if (!p) return 'none'
      let health
      try {
        const r = await fetchImpl(`http://127.0.0.1:${p}/api/health`, { signal: timeout(3000) })
        if (!r.ok) return 'none'
        health = await r.json()
      } catch { return 'none' }
      const pid = Number(health && health.pid)
      if (!Number.isInteger(pid) || pid <= 0 || typeof health.version !== 'string') return 'none'
      const mb = await memMb(pid)
      if (mb === null || mb < limitMb) return 'small'
      if (now() - stoppedAt < REST_MS) return 'resting'
      stoppedAt = now()
      try {
        const r = await fetchImpl(`http://127.0.0.1:${p}/api/admin/restart`, { method: 'POST', signal: timeout(5000) })
        if (!r.ok) return 'failed'
      } catch { return 'failed' }
      log(`[claude-mem] worker ${pid} held ${mb} MB (over ${limitMb}); asked it to restart`)
      return 'restarted'
    } finally { busy = false }
  }

  let timer = null
  let first = null
  return {
    tick,
    start() {
      if (timer || first) return
      first = setTimeout(() => { void tick() }, FIRST_MS)
      timer = setInterval(() => { void tick() }, EVERY_MS)
      first.unref?.(); timer.unref?.()
    },
    stop() { clearTimeout(first); clearInterval(timer); first = timer = null },
  }
}

module.exports = { createClaudeMemWatch, workerPort, readMemMb, parseMemMb, LIMIT_MB, REST_MS, DEFAULT_PORT }
