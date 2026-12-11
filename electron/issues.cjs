/**
 * issues.cjs — trouble the app runs into, kept so the next Claude Code session in this repository reads it first and
 * fixes it (tools/issues-digest.mjs, run by the repository's SessionStart hook) instead of waiting to be told.
 *
 * Fed from main (electron/main.cjs): its own console errors and crashes, the server's stderr, the pages' console
 * errors (uncaught errors and rejections land there too), IPC handlers that throw. One line per kind of trouble in
 * <runtime dir>/issues.jsonl: the same message again only adds to its count and moves its time.
 *
 * Privacy: no conversation goes in (only error lines); the home folder becomes ~, the server token is cut, a line is
 * at most MAX_TEXT characters. Local only: nothing is uploaded.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { scrubSecrets } = require('./logs.cjs')

const MAX_TEXT = 300
const MAX_ENTRIES = 300

/** The text kept: secrets cut, the home folder as ~, one line, capped */
function clean(text, home = os.homedir()) {
  let s = scrubSecrets(String(text ?? ''))
  if (home) s = s.split(home).join('~').split(home.replace(/\\/g, '/')).join('~')
  s = s.replace(/\s+/g, ' ').trim()
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s
}

/** What makes two lines the same trouble: numbers, ids and times taken out */
function signature(source, text) {
  const norm = text
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z?\b/g, '<time>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<n>')
    .replace(/\d+/g, '<n>')
    .slice(0, 160)
  return `${source}|${norm}`
}

function createIssues(file, { version = '', now = () => Date.now(), home = os.homedir() } = {}) {
  let entries = []
  try {
    entries = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  } catch { /* none yet */ }
  const bySig = new Map(entries.map(e => [e.sig, e]))
  let timer = null
  const flush = () => {
    timer = null
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const list = [...bySig.values()].sort((a, b) => a.lastAt - b.lastAt).slice(-MAX_ENTRIES)
      fs.writeFileSync(file, list.map(e => JSON.stringify(e)).join('\n') + '\n')
    } catch { /* recording must never stop the app */ }
  }
  /** source: 'main' | 'server' | 'page' | 'board' | 'ipc' | 'crash' */
  function note(source, text, where = '') {
    const msg = clean(text, home)
    if (!msg) return
    const sig = signature(source, msg)
    const at = now()
    const cur = bySig.get(sig)
    if (cur) { cur.count += 1; cur.lastAt = at; cur.text = msg; cur.version = version || cur.version; if (where) cur.where = clean(where, home) }
    else bySig.set(sig, { sig, source, text: msg, ...(where ? { where: clean(where, home) } : {}), count: 1, firstAt: at, lastAt: at, version })
    if (!timer) timer = setTimeout(flush, 1000)
  }
  return { note, flush: () => { if (timer) clearTimeout(timer); flush() }, file }
}

module.exports = { createIssues, clean, signature, MAX_TEXT }
