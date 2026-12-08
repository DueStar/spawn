'use strict'

/**
 * codexLens.cjs — the chat view of a Codex CLI tab (read only), beside chatLens.cjs (Claude Code's). Runs in the chat
 * worker. A Codex tab has no hooks: everything is read from the session log Codex writes
 * (~/.codex/sessions/…/rollout-…jsonl), which codexWatch.cjs paired with the tab (only a sure pairing reaches here:
 * terminals.cjs codexFile). Lines become items in codexItems.cjs; out goes the same ChatUpdate model as Claude's, so
 * the page draws it unchanged. The status carries `source: 'codex'` so the page can hide what only Claude Code has.
 *
 * Only a .jsonl under the Codex sessions folder is ever opened (realpath checked). The log is read from its end
 * (chatTail.cjs) and followed every POLL_MS while a view is open or the tab runs.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { createTail } = require('./chatTail.cjs')
const { createCodexItemBuilder } = require('./codexItems.cjs')

const POLL_MS = 700
/** Read from the end: at most this many lines / bytes when a view first opens */
const TAIL_LINES = 4000
const TAIL_BYTES = 8 << 20

const byOrder = (a, b) => (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A Codex log the lens may read: a real .jsonl inside the sessions folder (symlinks resolved) */
async function codexFileAllowed(p, sessionsDir, fsp = fs.promises) {
  if (typeof p !== 'string' || !p.endsWith('.jsonl') || /^(\\\\|\/\/)/.test(p)) return false
  try {
    const real = await fsp.realpath(p)
    const root = await fsp.realpath(sessionsDir)
    const rel = path.relative(root, real)
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && real.endsWith('.jsonl')
  } catch {
    return false
  }
}

function createCodexLens({ emit, log = () => {}, sessionsDir = path.join(os.homedir(), '.codex', 'sessions'), pollMs = POLL_MS, timers = { setInterval, clearInterval }, now = () => Date.now() }) {
  /** id -> { id, file, cwd, status, alive, open, loaded, tail, builder, items: Map, st, rev-free status, busy } */
  const terms = new Map()
  let timer = null

  const baseStatus = () => ({ state: 'idle', since: null, label: null, banner: null, note: null, version: null, hasOlder: false, empty: true, source: 'codex' })

  function statusOf(t) { return { ...t.st, banner: t.st.banner ? { ...t.st.banner } : null } }

  function send(t, ops) { if (ops.length) emit({ id: t.id, ops }) }

  function setState(t, state) {
    // an exited tab stays ended: reading its log afterwards never makes it look idle or working
    if (!state || !t.alive || t.st.state === state) return false
    t.st = { ...t.st, state, since: state === 'working' ? now() : null }
    return true
  }

  /** Lines into items; the changed ones out when the view is open, else the status only */
  function take(t, lines) {
    const changed = new Map()
    let moved = false
    for (const line of lines) {
      let rec
      try { rec = JSON.parse(line.text) } catch { continue }
      let r
      try { r = t.builder.push(rec, line.offset) } catch (err) { log('error', `codex lens: a line failed (${err?.name ?? 'Error'})`); continue }
      for (const it of r?.upserts ?? []) { t.items.set(it.id, it); changed.set(it.id, it) }
      if (setState(t, r?.state)) moved = true
    }
    const empty = t.items.size === 0
    if (t.st.empty !== empty) { t.st = { ...t.st, empty }; moved = true }
    if (!t.open || !t.loaded) { if (moved) send(t, [{ op: 'status', status: statusOf(t) }]); return }
    const ops = []
    if (changed.size) ops.push({ op: 'upsert', items: [...changed.values()].sort(byOrder) })
    if (moved || changed.size) ops.push({ op: 'status', status: statusOf(t) })
    send(t, ops)
  }

  async function load(t) {
    if (t.busy) return
    t.busy = true
    try {
      if (!t.tail) {
        if (!(await codexFileAllowed(t.file, sessionsDir))) { t.st = { ...t.st, banner: { reason: 'mapping' } }; t.loaded = true; reset(t); return }
        t.tail = createTail(t.file)
        t.builder = createCodexItemBuilder({ cwd: t.cwd })
        t.items = new Map()
        const r = await t.tail.readTail({ want: TAIL_LINES, maxBytes: TAIL_BYTES })
        t.st = { ...t.st, hasOlder: !r.atStart }
        t.loaded = true
        take(t, r.lines)
        reset(t)
        return
      }
      const r = await t.tail.readNew()
      if (r.rewritten) { t.tail = null; t.busy = false; return load(t) }
      if (r.lines.length) take(t, r.lines)
    } catch (err) {
      log('error', `codex lens: read failed (${err?.code ?? err?.name ?? 'Error'})`)
    } finally {
      t.busy = false
    }
  }

  function reset(t) {
    if (t.open) send(t, [{ op: 'reset', items: [...t.items.values()].sort(byOrder), status: statusOf(t) }])
  }

  function tick() {
    for (const t of terms.values()) if (t.file && (t.open || t.alive)) void load(t)
  }

  function ensureTimer() {
    const want = [...terms.values()].some(t => t.file && (t.open || t.alive))
    if (want && !timer) timer = timers.setInterval(tick, pollMs)
    if (!want && timer) { timers.clearInterval(timer); timer = null }
  }

  return {
    /** The Codex tabs: [{ id, file, cwd, status, createdAt }] (file null until the pairing is sure) */
    setTerminals(list) {
      const seen = new Set()
      for (const x of Array.isArray(list) ? list : []) {
        if (!x || typeof x.id !== 'string') continue
        seen.add(x.id)
        let t = terms.get(x.id)
        const file = typeof x.file === 'string' ? x.file : null
        if (!t || t.createdAt !== x.createdAt || (t.file && file && t.file !== file)) {
          const wasOpen = t?.open === true
          t = { id: x.id, file, cwd: x.cwd, createdAt: x.createdAt, alive: x.status !== 'exited', open: wasOpen, loaded: false, tail: null, builder: null, items: new Map(), st: baseStatus(), busy: false }
          terms.set(x.id, t)
          if (wasOpen) void load(t)
        } else {
          if (!t.file && file) { t.file = file; if (t.open) void load(t) }
          t.alive = x.status !== 'exited'
        }
        if (!t.alive && t.st.state !== 'ended') { t.st = { ...t.st, state: 'ended', since: null }; if (t.open && t.loaded) send(t, [{ op: 'status', status: statusOf(t) }]) }
      }
      for (const id of [...terms.keys()]) if (!seen.has(id)) terms.delete(id)
      ensureTimer()
    },
    has(id) { return terms.has(id) },
    open(id) {
      const t = terms.get(id)
      if (!t) return
      t.open = true
      if (t.loaded) reset(t)
      else if (t.file) void load(t)
      else { t.loaded = true; reset(t); t.loaded = false }
      ensureTimer()
    },
    close(id) { const t = terms.get(id); if (t) t.open = false; ensureTimer() },
    async resync(id) {
      const t = terms.get(id)
      if (!t) return { ok: false }
      if (t.loaded) reset(t)
      else if (t.file) await load(t)
      else send(t, [{ op: 'reset', items: [], status: statusOf(t) }])
      return { ok: true }
    },
    /** Everything else the page asks of a view (older pages, the changes index, a whole item…): not for Codex yet */
    unsupported() { return { ok: false, loaded: 0, reason: 'codex' } },
    linkInView() { return false },
    dispose() { if (timer) timers.clearInterval(timer); timer = null; terms.clear() },
  }
}

module.exports = { createCodexLens, codexFileAllowed }
