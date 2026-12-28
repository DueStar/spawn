'use strict'
/**
 * madeScan.cjs — what a session made, read from its transcript: claude.ai artifacts it published, local pages it told
 * the user about (localhost), sites it deployed, .html files it wrote. No model call and no network: the records only.
 *
 * Runs in a worker (madeWorker.cjs): transcripts are tens of MB each. A file is read on from where the last look
 * stopped; what was found is kept in a cache file, so the first look is the only long one.
 */
const fs = require('fs')
const path = require('path')

const DAYS = 14
const MAX_FILES = 60
const CHUNK = 4 << 20
/** Kept per conversation, the newest first */
const PER_SESSION = 40
const VERSION = 2

/** Hosts a deploy ends on (a plain web link in a reply is research, not something made) */
const SITE_HOST = /\.(netlify\.app|vercel\.app|pages\.dev|workers\.dev|github\.io|amplifyapp\.com|web\.app|firebaseapp\.com|onrender\.com|fly\.dev|surge\.sh)$/i
const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/|public\/)?artifacts?\/[\w-]+/i
const NEEDLE = /claude\.ai\/|localhost:\d|127\.0\.0\.1:\d|\.html|\.app\b|pages\.dev|workers\.dev|github\.io|amplifyapp|onrender|fly\.dev|surge\.sh|"custom-title"|"ai-title"/
// (ASCII only: a Korean particle right after a link is not the link's)
const URL_RX = /https?:\/\/(?:(?!["'<>`\\|{}*])[!-~])+/g
const HTML_RX = /(?<![\w/:.])(?:[A-Za-z]:[\\/](?!\/)|\/(?:Users|home)\/)[^\n"'<>`|*?]{1,300}?\.html?\b/g
/** claude-mem's own pages: not made here */
const NOT_MADE_PORT = new Set(['37777'])
/** Helpers' own runs, not the user's sessions */
const SKIP_PROJECT = /observer-sessions|spawn-today|spawn-auth|usage-probe/i

/** A link in prose, without the punctuation (or an unopened bracket) after it */
function trimUrl(u) {
  let s = u.replace(/[.,;:!?…。、]+$/, '')
  while (/[)\]]$/.test(s)) {
    const open = s.endsWith(')') ? '(' : '['
    const close = s[s.length - 1]
    if (s.split(open).length >= s.split(close).length) break
    s = s.slice(0, -1).replace(/[.,;:!?]+$/, '')
  }
  return s
}

/** What kind of made thing a link is, with the form it is kept under, or null */
function kindOfUrl(raw) {
  let u
  try { u = new URL(trimUrl(raw)) } catch { return null }
  if (u.username || u.password) return null
  if ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && u.port) {
    if (NOT_MADE_PORT.has(u.port)) return null
    u.hostname = 'localhost'
    return { kind: 'local', url: u.toString().replace(/\/$/, '') }
  }
  if (u.protocol !== 'https:') return null
  const art = ARTIFACT.exec(u.toString())
  if (art) return { kind: 'artifact', url: art[0] }
  if (SITE_HOST.test(u.hostname)) return { kind: 'site', url: u.toString().replace(/\/$/, '') }
  return null
}

/** The links and .html paths of a reply the user read: [{ kind, url, title? }] */
function fromText(text) {
  const out = []
  const labels = new Map()
  for (const m of text.matchAll(/\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)/g)) {
    const k = kindOfUrl(m[2])
    if (k && !/^https?:/.test(m[1])) labels.set(k.url, m[1].replace(/[*_`]/g, '').trim())
  }
  for (const m of text.matchAll(URL_RX)) {
    const k = kindOfUrl(m[0].split('](')[0])
    if (k) out.push({ ...k, title: labels.get(k.url) })
  }
  for (const m of text.matchAll(HTML_RX)) out.push({ kind: 'file', url: m[0] })
  return out
}

/** A publish tool's own answer ({ url, title, seq … }): a list of artifacts is not one */
function fromResult(text) {
  if (!text.includes('claude.ai/')) return []
  try {
    const o = JSON.parse(text)
    if (o && typeof o.url === 'string' && 'seq' in o) {
      const k = kindOfUrl(o.url)
      if (k && k.kind === 'artifact') return [{ ...k, title: typeof o.title === 'string' ? o.title : undefined }]
    }
    return []
  } catch { /* words, not JSON */ }
  const m = /^\s*(?:Published|Updated|Created)\b[^\n]*?(https:\/\/claude\.ai\/\S+)/i.exec(text)
  const k = m && kindOfUrl(m[1])
  return k && k.kind === 'artifact' ? [k] : []
}

/** The titles any artifact tool's JSON names (a list too): for links found elsewhere without one */
function titlesIn(text) {
  const out = []
  if (!text.includes('claude.ai/')) return out
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 4) return
    if (typeof o.url === 'string' && typeof o.title === 'string' && o.title) { const k = kindOfUrl(o.url); if (k && k.kind === 'artifact') out.push([k.url, o.title]) }
    for (const v of Object.values(o)) walk(v, depth + 1)
  }
  try { walk(JSON.parse(text), 0) } catch { /* not JSON */ }
  return out
}

/** One transcript line: { items, title?, cwd? } or null */
function readLine(line) {
  if (!NEEDLE.test(line)) return null
  let d
  try { d = JSON.parse(line) } catch { return null }
  if (d.type === 'custom-title' && typeof d.customTitle === 'string') return { items: [], title: d.customTitle, own: true }
  if (d.type === 'ai-title' && typeof d.aiTitle === 'string') return { items: [], title: d.aiTitle }
  const blocks = d.message && Array.isArray(d.message.content) ? d.message.content : null
  if (!blocks || d.isSidechain) return null
  const at = Date.parse(d.timestamp) || 0
  const items = []
  const names = []
  for (const b of blocks) {
    if (d.type === 'assistant' && b.type === 'text' && typeof b.text === 'string') items.push(...fromText(b.text))
    else if (d.type === 'assistant' && b.type === 'tool_use' && b.name === 'Write' && /\.html?$/i.test(b.input?.file_path ?? '')) items.push({ kind: 'file', url: b.input.file_path })
    else if (d.type === 'user' && b.type === 'tool_result') {
      const parts = Array.isArray(b.content) ? b.content : [{ type: 'text', text: b.content }]
      for (const p of parts) if (p && p.type === 'text' && typeof p.text === 'string') { items.push(...fromResult(p.text)); names.push(...titlesIn(p.text)) }
    }
  }
  return { names, items: items.filter(i => !(i.kind === 'file' && /[\\/]node_modules[\\/]/.test(i.url))).map(i => ({ ...i, at })), cwd: typeof d.cwd === 'string' ? d.cwd : undefined }
}

/** One entry a page: the same page with another query is the same (its latest link is kept) */
const keyOf = i => (i.kind === 'file' ? i.url.replace(/\\/g, '/').toLowerCase() : i.url.replace(/\?[^#]*/g, '').replace(/\/(?=#|$)/, ''))

/** Put one line's finds into a conversation's record: one entry a link, its last time, its latest title */
function merge(rec, r) {
  if (!r) return
  if (r.title && (r.own || !rec.own)) { rec.title = r.title; rec.own = !!r.own }
  if (r.cwd && !rec.cwd) rec.cwd = r.cwd
  for (const [url, title] of r.names ?? []) (rec.names ??= {})[url] = title
  for (const i of r.items) {
    const k = keyOf(i)
    const was = rec.items[k]
    rec.items[k] = { kind: i.kind, url: i.url, title: i.title || was?.title, at: Math.max(i.at, was?.at ?? 0) }
  }
  const keys = Object.keys(rec.items)
  if (keys.length > PER_SESSION * 2) {
    rec.items = Object.fromEntries(Object.entries(rec.items).sort((a, b) => b[1].at - a[1].at).slice(0, PER_SESSION))
  }
}

/** Read `file` on from rec.offset (whole lines only) */
function readOn(file, rec, size) {
  const fd = fs.openSync(file, 'r')
  try {
    let rest = Buffer.alloc(0)
    let pos = rec.offset
    while (pos < size) {
      const buf = Buffer.allocUnsafe(Math.min(CHUNK, size - pos))
      const n = fs.readSync(fd, buf, 0, buf.length, pos)
      if (n <= 0) break
      pos += n
      const all = rest.length ? Buffer.concat([rest, buf.subarray(0, n)]) : buf.subarray(0, n)
      const end = all.lastIndexOf(10)
      if (end < 0) { rest = Buffer.from(all); continue }
      for (const line of all.toString('utf8', 0, end).split('\n')) merge(rec, readLine(line))
      rec.offset += end + 1
      rest = Buffer.from(all.subarray(end + 1))
    }
  } finally { fs.closeSync(fd) }
}

/**
 * The conversations of the last DAYS (and every id of `open`, however old), each with what it made.
 * @returns {{ conv: string, title?: string, cwd?: string, at: number, items: object[] }[]}
 */
function scan({ projectsDir, cacheFile, open = [], now = Date.now() }) {
  let cache = { v: VERSION, files: {} }
  try { const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); if (c.v === VERSION && c.files) cache = c } catch { /* the first look */ }
  const isOpen = new Set(open)
  const found = []
  let dirs = []
  try { dirs = fs.readdirSync(projectsDir) } catch { return [] }
  for (const p of dirs) {
    if (SKIP_PROJECT.test(p)) continue
    let names = []
    try { names = fs.readdirSync(path.join(projectsDir, p)) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const file = path.join(projectsDir, p, n)
      const conv = n.slice(0, -6)
      try {
        const s = fs.statSync(file)
        if (isOpen.has(conv) || now - s.mtimeMs < DAYS * 86_400_000) found.push({ conv, file, size: s.size, at: s.mtimeMs, open: isOpen.has(conv) })
      } catch { /* gone */ }
    }
  }
  found.sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at)
  const kept = found.slice(0, Math.max(MAX_FILES, isOpen.size))
  const names = {}
  const files = {}
  let changed = false
  const out = []
  for (const f of kept) {
    let rec = cache.files[f.conv]
    if (!rec || rec.offset > f.size) rec = { offset: 0, items: {} }
    const from = rec.offset
    try { if (f.size > rec.offset) readOn(f.file, rec, f.size) } catch { /* read again next time */ }
    if (rec.offset !== from) changed = true
    files[f.conv] = rec
    out.push({ conv: f.conv, title: rec.title, cwd: rec.cwd, at: f.at, items: Object.values(rec.items).sort((a, b) => b.at - a.at).slice(0, PER_SESSION) })
  }
  for (const r of Object.values(files)) Object.assign(names, r.names)
  for (const s of out) s.items = s.items.map(i => (i.kind === 'artifact' && !i.title && names[i.url] ? { ...i, title: names[i.url] } : i))
  if (changed) {
    try { fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ v: VERSION, files })); fs.renameSync(`${cacheFile}.tmp`, cacheFile) } catch { /* scanned again next time */ }
  }
  return out
}

module.exports = { scan, readLine, fromText, fromResult, kindOfUrl, trimUrl, keyOf }
