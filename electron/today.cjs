'use strict'

/**
 * today.cjs — 오늘 할 일 (설정 › 오늘 할 일 모아보기, off by default: it spends the chosen account's usage).
 *
 * spawn owns the layout (four sections) and the schema; Claude only fills them. Two runs of `claude -p` under the
 * chosen account's config dir, in spawn's data folder, built-in tools off (`--tools ""`), hooks off:
 *   1. init only: stream-json until the init event, then stopped — no model call. It gives the exact tool names and
 *      each connector's state (in --print runs some connectors say needs-auth though `claude mcp list` says
 *      connected: the section then says so instead of showing nothing).
 *   2. the fill: a fixed prompt, `--json-schema`, the chosen model, and a settings file whose allow list holds only
 *      the read tools (by name: a read verb, no write verb) of the connected connectors a section needs, and whose
 *      deny list holds every other MCP tool by its exact name (deny wins over any allow rule the user has).
 * Nothing is sent, created or changed in any app.
 */

const SECTIONS = ['calendar', 'mail', 'slack', 'issues']
/** Which connectors serve a section (by the server's name) */
const SERVES = {
  calendar: /calendar|outlook|microsoft 365/i,
  mail: /gmail|outlook|microsoft 365|\bmail\b/i,
  slack: /slack/i,
  issues: /atlassian|jira|linear|asana|github|monday/i,
}
const MODELS = ['sonnet', 'opus', 'haiku']
const READ = new Set(['list', 'get', 'read', 'search', 'find', 'fetch', 'lookup', 'query', 'view', 'info'])
const WRITE = new Set([
  'add', 'create', 'edit', 'update', 'delete', 'remove', 'send', 'schedule', 'post', 'upload', 'transition', 'complete',
  'follow', 'draft', 'reply', 'respond', 'move', 'set', 'invite', 'archive', 'mark', 'write', 'share', 'copy', 'rename',
  'submit', 'approve', 'cancel', 'close', 'join', 'leave', 'react', 'assign', 'modify', 'patch', 'put', 'trash', 'label',
])
const CAP = { items: 8, text: 300 }

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/** A tool's own name (after `mcp__<server>__`) reads as a read: a read verb among its words and no write verb */
function isReadName(name) {
  const words = String(name ?? '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  return words.some(w => READ.has(w)) && !words.some(w => WRITE.has(w))
}

/** The tool-name prefix Claude Code gives a server's tools */
const prefixOf = (serverName) => `mcp__${String(serverName).replace(/[^A-Za-z0-9_-]/g, '_')}__`

const serverList = (servers) => (Array.isArray(servers) ? servers : []).filter(s => isObj(s) && typeof s.name === 'string')

/** Each section's state: connected (a connector serving it is), needs-auth (one is there but not usable), absent */
function sourcesOf(servers) {
  const list = serverList(servers)
  const out = {}
  for (const s of SECTIONS) {
    const mine = list.filter(x => SERVES[s].test(x.name))
    out[s] = mine.some(x => x.status === 'connected') ? 'connected' : mine.length ? 'needs-auth' : 'absent'
  }
  return out
}

/** Tool families no section reads (each tool's definition costs usage on every turn) */
const NOISE = new Set(['confluence', 'compass', 'teamwork', 'canvas', 'emoji', 'emojis', 'reactions', 'file', 'files', 'transcript', 'metadata', 'meta', 'format', 'guide', 'transitions', 'types', 'descendants', 'comments', 'children'])
const wordsOf = (name) => String(name ?? '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
/** The same vendor reached twice (a user MCP server and a claude.ai connector): one is enough */
const vendorOf = (name) => String(name).replace(/^claude\.ai\s+/i, '').split(/[\s:_-]+/)[0].toLowerCase()

/** { allow, deny }: the read tools of connected connectors a section needs; every other MCP tool by name */
function toolRules(tools, servers) {
  const candidates = serverList(servers).filter(x => x.status === 'connected' && SECTIONS.some(s => SERVES[s].test(x.name)))
  candidates.sort((a, b) => Number(/^claude\.ai /i.test(b.name)) - Number(/^claude\.ai /i.test(a.name)))
  const vendors = new Set()
  const useful = []
  for (const x of candidates) { const v = vendorOf(x.name); if (!vendors.has(v)) { vendors.add(v); useful.push(prefixOf(x.name)) } }
  const allow = []
  const deny = []
  for (const t of Array.isArray(tools) ? tools : []) {
    if (typeof t !== 'string' || !t.startsWith('mcp__')) continue
    const p = useful.find(u => t.startsWith(u))
    const own = p ? t.slice(p.length) : ''
    if (p && isReadName(own) && !wordsOf(own).some(w => NOISE.has(w))) allow.push(t)
    else deny.push(t)
  }
  return { allow, deny }
}

const runSettings = ({ allow = [], deny = [] } = {}) => ({ disableAllHooks: true, permissions: { allow, deny } })

const initArgs = ({ settingsPath }) => ['-p', 'ok', '--output-format', 'stream-json', '--verbose', '--settings', settingsPath, '--tools', '']

const item = (props, required) => ({ type: 'object', properties: Object.fromEntries(props.map(p => [p, { type: 'string' }])), required })
const TODAY_SCHEMA = {
  type: 'object',
  properties: {
    calendar: { type: 'array', items: item(['time', 'title', 'where', 'link'], ['title']) },
    mail: { type: 'array', items: item(['from', 'subject', 'why', 'link'], ['subject']) },
    slack: { type: 'array', items: item(['channel', 'from', 'text', 'link'], ['text']) },
    issues: { type: 'array', items: item(['key', 'title', 'status', 'link'], ['title']) },
  },
  required: SECTIONS,
}

function fillArgs({ prompt, model, settingsPath }) {
  return ['-p', String(prompt), '--output-format', 'json', '--model', MODELS.includes(model) ? model : 'sonnet', '--json-schema', JSON.stringify(TODAY_SCHEMA), '--tools', '', '--settings', settingsPath]
}

const LANGS = { ko: 'Korean', en: 'English', ja: 'Japanese' }
const ASK = {
  calendar: 'calendar: my events today (start time as HH:MM, title, place or call link)',
  mail: 'mail: emails from the last 24 hours that need my reply or action (from, subject, one line why)',
  slack: 'slack: messages from the last 24 hours that mention me or ask me something (channel, from, the gist)',
  issues: 'issues: open issues assigned to me, most urgent first (key, title, status)',
}

/** The fixed prompt: only the sections whose connectors are usable; the rest are left empty */
function todayPrompt({ date, tz, lang = 'ko', sources }) {
  const want = SECTIONS.filter(s => sources?.[s] === 'connected')
  return [
    `Today is ${date} (time zone ${tz}). Gather what I have to do today from my connected apps.`,
    'Read only: never send, create, change, react to or delete anything.',
    'Fill these, at most 8 items each, with a link to each item when the app gives one:',
    ...want.map(s => `- ${ASK[s]}`),
    `Leave ${SECTIONS.filter(s => !want.includes(s)).join(', ') || 'nothing'} as empty lists.`,
    'If a section has nothing, give an empty list. Do not invent items.',
    `Write titles and gists in ${LANGS[lang] ?? 'Korean'} where you summarise; keep names, subjects and keys as they are.`,
  ].join('\n')
}

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, CAP.text) : undefined)
const link = (v) => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim().slice(0, 2000) : undefined)

function clean(list, fields, required) {
  const out = []
  for (const x of Array.isArray(list) ? list : []) {
    if (!isObj(x)) continue
    const o = {}
    for (const f of fields) { const v = f === 'link' ? link(x[f]) : str(x[f]); if (v !== undefined) o[f] = v }
    if (o[required] === undefined) continue
    out.push(o)
    if (out.length >= CAP.items) break
  }
  return out
}

/** The fill run's output → { ok, data, cost } */
function parseResult(stdout) {
  let r
  try { r = JSON.parse(String(stdout ?? '').trim().split('\n').filter(Boolean).pop() ?? '') } catch { return { ok: false } }
  if (!isObj(r) || r.is_error || !isObj(r.structured_output)) return { ok: false }
  const s = r.structured_output
  const data = {}
  for (const [k, schema] of Object.entries(TODAY_SCHEMA.properties)) data[k] = clean(s[k], Object.keys(schema.items.properties), schema.items.required[0])
  return { ok: true, data, cost: Number.isFinite(r.total_cost_usd) ? r.total_cost_usd : null }
}

/** One stream-json line → { tools, servers } when it is the init event */
function initOf(line) {
  let o
  try { o = JSON.parse(line) } catch { return null }
  if (!isObj(o) || o.type !== 'system' || o.subtype !== 'init') return null
  return { tools: Array.isArray(o.tools) ? o.tools.filter(t => typeof t === 'string') : [], servers: serverList(o.mcp_servers).map(s => ({ name: s.name, status: String(s.status ?? '') })) }
}

const INIT_MS = 60_000
const FILL_MS = 240_000
const OUT_CAP = 4 << 20

/**
 * Runs `file args`; `onLine(line)` returning true stops it there. → { code, stdout, stopped, timedOut }.
 * stdin is closed (a --print run otherwise waits 3 s for it).
 */
function runLines(spawn, file, args, { env, cwd, timeout, onLine }) {
  return new Promise((resolve) => {
    let out = ''
    let carry = ''
    let done = false
    let stopped = false
    let p
    const finish = (code, timedOut = false) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, stdout: out, stopped, timedOut }) }
    const timer = setTimeout(() => { try { p?.kill() } catch {} finish(-1, true) }, timeout)
    try {
      p = spawn(file, args, { env, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch { finish(-1); return }
    p.stdout?.on('data', (d) => {
      const s = String(d)
      if (out.length < OUT_CAP) out += s
      if (!onLine || stopped) return
      carry += s
      let i
      while ((i = carry.indexOf('\n')) >= 0) {
        const line = carry.slice(0, i)
        carry = carry.slice(i + 1)
        if (onLine(line)) { stopped = true; try { p.kill() } catch {} finish(0); return }
      }
    })
    p.stderr?.on('data', () => {})
    p.on('error', () => finish(-1))
    p.on('close', (code) => finish(code ?? -1))
  })
}

/**
 * The whole run → { ok, data?, sources, cost?, reason? }. reason: 'init' (no init event: Claude Code missing or not
 * logged in), 'none' (no section has a usable connector: no model call made), 'fill' (the fill failed).
 */
/** The account's tools and connectors as Claude Code starts (no model call): { tools, servers } or null */
async function initFor({ command, env, cwd, spawn, writeJson }) {
  const initPath = require('path').join(cwd, 'today-init.json')
  await writeJson(initPath, runSettings())
  let init = null
  await runLines(spawn, command, initArgs({ settingsPath: initPath }), { env, cwd, timeout: INIT_MS, onLine: (l) => !!(init = initOf(l)) })
  return init
}

async function runToday({ command, env, cwd, model, lang, date, tz, spawn, writeJson }) {
  const runPath = require('path').join(cwd, 'today-run.json')
  const init = await initFor({ command, env, cwd, spawn, writeJson })
  if (!init) return { ok: false, reason: 'init', sources: null }
  const sources = sourcesOf(init.servers)
  if (!SECTIONS.some(s => sources[s] === 'connected')) return { ok: false, reason: 'none', sources }
  await writeJson(runPath, runSettings(toolRules(init.tools, init.servers)))
  const r = await runLines(spawn, command, fillArgs({ prompt: todayPrompt({ date, tz, lang, sources }), model, settingsPath: runPath }), { env, cwd, timeout: FILL_MS })
  const parsed = parseResult(r.stdout)
  if (!parsed.ok) return { ok: false, reason: r.timedOut ? 'timeout' : 'fill', sources }
  return { ok: true, data: parsed.data, cost: parsed.cost, sources }
}

module.exports = { runLines, runToday, initFor, SERVES, SECTIONS, MODELS, TODAY_SCHEMA, isReadName, sourcesOf, toolRules, runSettings, initArgs, fillArgs, todayPrompt, parseResult, initOf }
