'use strict'

/**
 * connections.cjs — 설정 › 계정 › 연동된 앱: what each account has connected (claude.ai connectors such as Slack or
 * Gmail, plugin and local MCP servers), and Codex's MCP servers. Read only: spawn holds no token and changes nothing.
 * The source is the tools' own list commands:
 *
 *   claude mcp list            under the account's config dir (electron/accounts.cjs accountEnv); it checks each
 *                              server's health, so a run takes seconds. Text only, one line a server:
 *                              `<name>: <url or command> [(HTTP)] - <state>`
 *   codex mcp list --json      Codex's configured servers (no health: "configured" or "off")
 *
 * Only a name, a kind and a state come out. The URL or command after the name never does (a command line can hold a
 * token), and nothing is logged. No model is called, so no usage is spent.
 */

const { accountEnv } = require('./accounts.cjs')
const { spawnable } = require('./adapters.cjs')

const TIMEOUT_MS = 90_000

/** The state words `claude mcp list` prints (2.1.x), by their sign */
function stateOf(word) {
  const w = word.trim()
  if (/^✔/.test(w) || /^Connected\b/i.test(w)) return 'connected'
  if (/^!/.test(w) || /needs authentication/i.test(w)) return 'auth'
  if (/^✗/.test(w) || /failed/i.test(w)) return 'failed'
  if (/^⏸/.test(w) || /pending/i.test(w)) return 'pending'
  if (/not checked/i.test(w)) return 'unchecked'
  return 'unknown'
}

/** `claude mcp list` output → [{ name, kind: 'connector' | 'plugin' | 'local', status }] (a line it cannot read: left out) */
function parseClaudeList(stdout) {
  const rows = []
  for (const raw of String(stdout ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    // the name is up to the first ": " (a plugin's name has colons, but no space after them); the state after the last " - "
    const colon = line.indexOf(': ')
    const dash = line.lastIndexOf(' - ')
    if (colon <= 0 || dash <= colon) continue
    const full = line.slice(0, colon)
    const kind = full.startsWith('claude.ai ') ? 'connector' : full.startsWith('plugin:') ? 'plugin' : 'local'
    const name = kind === 'connector' ? full.slice('claude.ai '.length) : kind === 'plugin' ? full.slice('plugin:'.length) : full
    if (!name || name.length > 120) continue
    rows.push({ name, kind, status: stateOf(line.slice(dash + 3)) })
  }
  return rows
}

/** `codex mcp list --json` output → rows (names and on / off only); null when it is not that JSON */
function parseCodexList(stdout) {
  let list
  try { list = JSON.parse(String(stdout ?? '')) } catch { return null }
  if (!Array.isArray(list)) return null
  return list
    .filter(s => s && typeof s === 'object' && typeof s.name === 'string' && s.name && s.name.length <= 120)
    .map(s => ({ name: s.name, kind: 'local', status: s.enabled === false ? 'off' : 'configured' }))
}

/**
 * `env` as a session gets it (electron/terminals.cjs cleanEnv: no other session's identity). CLAUDE_CONFIG_DIR stays:
 * when it is set it is where the main account lives (accounts.cjs mainClaudeDir); an extra account's accountEnv sets it
 */
function baseEnv(env) {
  const e = { ...env }
  for (const k of Object.keys(e)) if (k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k.startsWith('CLAUDE_CODE_')) delete e[k]
  delete e.SPAWN_ACCOUNT_ID
  delete e.SPAWN_SESSION_ID
  delete e.CLAUDEX_SESSION_ID
  delete e.SPAWN_LINK_FILE
  return e
}

/** One account's list: { ok, rows }. `run(file, args, { env, timeout })` → { code, stdout } */
async function listClaude({ id, userDataDir, run, command, env = process.env, cwd = userDataDir }) {
  try {
    // (run in a fixed folder no one trusts — spawn's own data folder — so the result is the same wherever the app was
    // started, and Claude Code starts no folder's stdio servers to check them: they show 확인 안 됨)
    const r = await run(command, ['mcp', 'list'], { env: { ...baseEnv(env), ...accountEnv(id, userDataDir) }, timeout: TIMEOUT_MS, cwd })
    if (!r || r.code !== 0) return { ok: false, rows: [] }
    return { ok: true, rows: parseClaudeList(r.stdout) }
  } catch {
    return { ok: false, rows: [] }
  }
}

/** Codex's list: { ok: false } when Codex is not installed or the list fails */
async function listCodex({ run, env = process.env, platform = process.platform, cwd }) {
  try {
    const { file, args } = spawnable('codex', ['mcp', 'list', '--json'], env, platform)
    const r = await run(file, args, { env: baseEnv(env), timeout: TIMEOUT_MS, cwd })
    if (!r || r.code !== 0) return { ok: false, rows: [] }
    const rows = parseCodexList(r.stdout)
    return rows ? { ok: true, rows } : { ok: false, rows: [] }
  } catch {
    return { ok: false, rows: [] }
  }
}

/**
 * The columns' rows as one table: an app a row, a cell a column (null: not there). claude.ai connectors first, then
 * plugins, then local servers; by name inside each.
 */
function connectionTable(columns) {
  const rank = { connector: 0, plugin: 1, local: 2 }
  const byKey = new Map()
  columns.forEach((col, i) => {
    for (const r of col.rows) {
      const key = `${r.kind}\n${r.name}`
      if (!byKey.has(key)) byKey.set(key, { name: r.name, kind: r.kind, cells: columns.map(() => null) })
      byKey.get(key).cells[i] = r.status
    }
  })
  return [...byKey.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name))
}

module.exports = { baseEnv, parseClaudeList, parseCodexList, listClaude, listCodex, connectionTable, TIMEOUT_MS }
