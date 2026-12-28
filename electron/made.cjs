'use strict'
/**
 * made.cjs — 만든 것: the links every session made (electron/madeScan.cjs), kept beside the sessions so nobody asks
 * Claude for them again. The main process's side: the reader's worker, which local servers answer now, the user's ★
 * and hidden ones (userData/made-marks.json), and opening one (only a link this list has shown).
 */
const fs = require('fs')
const net = require('net')
const path = require('path')
const { keyOf } = require('./madeScan.cjs')

function defaultWorker() {
  const { Worker } = require('worker_threads')
  return new Worker(path.join(__dirname, 'madeWorker.cjs'))
}

/** Whether something listens on this port here (Vite listens on ::1 only, others on 127.0.0.1) */
function portUp(port, ms = 400) {
  const one = host => new Promise(ok => {
    const s = net.connect({ port, host })
    const done = v => { s.destroy(); ok(v) }
    s.setTimeout(ms, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false))
  })
  return Promise.all([one('127.0.0.1'), one('::1')]).then(r => r.some(Boolean))
}

/**
 * @param {object} o
 * @param {string} o.userDataDir
 * @param {string} o.projectsDir  Claude Code's transcripts (every account shares them)
 * @param {() => { id: string, conv: string }[]} o.open  the running tabs and the conversation each has now
 */
function createMade({ userDataDir, projectsDir, open, makeWorker = defaultWorker, isUp = portUp, openUrl, openFile, showFile }) {
  const marksFile = path.join(userDataDir, 'made-marks.json')
  let marks = { pins: {}, hidden: {} }
  try { const m = JSON.parse(fs.readFileSync(marksFile, 'utf8')); marks = { pins: m.pins ?? {}, hidden: m.hidden ?? {} } } catch { /* none yet */ }
  const saveMarks = () => { try { fs.writeFileSync(`${marksFile}.tmp`, JSON.stringify(marks)); fs.renameSync(`${marksFile}.tmp`, marksFile) } catch { /* kept until the app closes */ } }

  let worker = null
  let seq = 0
  const waiting = new Map()
  function ask(args) {
    if (!worker) {
      worker = makeWorker()
      const gone = () => { worker = null; for (const w of waiting.values()) w.no(new Error('worker')); waiting.clear() }
      worker.on('message', m => { const w = waiting.get(m.id); waiting.delete(m.id); if (w) (m.ok ? w.ok(m.list) : w.no(new Error(m.error))) })
      worker.on('error', gone); worker.on('exit', gone)
      worker.unref?.()
    }
    return new Promise((ok, no) => { const id = ++seq; waiting.set(id, { ok, no }); worker.postMessage({ id, args }) })
  }

  const shown = new Map() // key -> item, what the page may open or mark
  let running = null
  async function read() {
    const tabs = open()
    const list = await ask({ projectsDir, cacheFile: path.join(userDataDir, 'made-cache.json'), open: tabs.map(t => t.conv) })
    const pins = Object.values(marks.pins)
    const ports = new Set()
    for (const i of [...list.flatMap(s => s.items), ...pins]) if (i.kind === 'local') ports.add(new URL(i.url).port)
    const up = new Map(await Promise.all([...ports].map(async p => [p, await isUp(Number(p))])))
    const view = i => {
      const key = keyOf(i)
      shown.set(key, i)
      return { key, kind: i.kind, url: i.url, title: i.title ?? null, at: i.at, pinned: !!marks.pins[key],
        ...(i.kind === 'local' ? { up: !!up.get(new URL(i.url).port) } : {}) }
    }
    const here = i => i.kind !== 'file' || fs.existsSync(i.url)
    const tabOf = new Map(tabs.map(t => [t.conv, t.id]))
    const sessions = list.map(s => ({
      conv: s.conv, tab: tabOf.get(s.conv) ?? null, title: s.title ?? null, folder: s.cwd ? s.cwd.split(/[\\/]/).filter(Boolean).pop() ?? null : null, at: s.at,
      // (a past session's server that is off is gone; an open one's may be started again)
      items: s.items.filter(i => !marks.hidden[keyOf(i)] && here(i)).map(view).filter(i => i.kind !== 'local' || i.up || tabOf.has(s.conv)),
    })).filter(s => s.items.length)
    return { pins: pins.map(view).sort((a, b) => b.at - a.at), sessions, hidden: Object.keys(marks.hidden).length }
  }
  /** (one read at a time: the page asks again every few seconds, the first look can take longer) */
  const list = () => (running ??= read().finally(() => { running = null }))

  function mark(key, what) {
    if (what === 'unhide-all') { marks.hidden = {}; saveMarks(); return true }
    const i = shown.get(key)
    if (!i) return false
    if (what === 'pin') { marks.pins[key] = i; delete marks.hidden[key] }
    else if (what === 'unpin') delete marks.pins[key]
    else if (what === 'hide') { marks.hidden[key] = 1; delete marks.pins[key] }
    else return false
    saveMarks()
    return true
  }

  async function go(key, folder = false) {
    const i = shown.get(key)
    if (!i) return false
    if (i.kind !== 'file') { await openUrl(i.url); return true }
    if (!/\.html?$/i.test(i.url) || !fs.existsSync(i.url)) return false
    if (folder) showFile(i.url)
    else await openFile(i.url)
    return true
  }
  return { list, mark, go, stop: () => { void worker?.terminate() } }
}

module.exports = { createMade, portUp }
