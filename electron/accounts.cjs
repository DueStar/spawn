/**
 * Extra Claude accounts. Claude Code keeps its login in its config dir (`CLAUDE_CONFIG_DIR`, else ~/.claude), so a
 * session started with another config dir has another login. An extra account's dir is `<userData>/accounts/<id>/`:
 *
 *   - its own: `.credentials.json` (written by Claude Code at its `/login`; this file never reads it) and `.claude.json`
 *   - linked to the main dir (a junction on Windows, a symlink elsewhere): SHARED_DIRS — the conversations, the session
 *     registry, plugins, skills…: one record for every account, so the chat, 이어하기 and the trash read one place
 *   - copied one way from the main dir before each launch: COPIED_FILES (only when the main one is newer), and the main
 *     `.claude.json` without anything that says who is logged in (IDENTITY_KEY): MCP servers and folder trust come over
 *
 * The main dir and the main `.claude.json` are only ever read. Removing an account unlinks its links before it deletes
 * anything, and only under `<userData>/accounts/`.
 */
const path = require('path')
const os = require('os')

const SHARED_DIRS = ['projects', 'sessions', 'plugins', 'skills', 'commands', 'agents', 'plans', 'file-history', 'session-env', 'todos', 'shell-snapshots']
const COPIED_FILES = ['settings.json', 'settings.local.json', 'CLAUDE.md', 'keybindings.json']
const IDENTITY = new Set(['oauthAccount', 'userID', 'machineID', 'metricsStatusCacheByPrincipal'])

/** A key of .claude.json that belongs to the account logged in (who it is, its caches): never copied across accounts */
function IDENTITY_KEY(key) {
  return IDENTITY.has(key) || /cache|apikey|subscription|machineid|firsttoken|remotecontrol|oauth|userid|passes|overage|grove/i.test(key) || /Org([A-Z]|$)|^org[A-Z]/.test(key)
}

function accountDir(userDataDir, id) {
  return path.join(userDataDir, 'accounts', id)
}

function mainClaudeDir(env = process.env, home = os.homedir()) {
  return env.CLAUDE_CONFIG_DIR || path.join(home, '.claude')
}

/** Claude Code reads `<CLAUDE_CONFIG_DIR>/.claude.json` when the dir is set, else the one in the home folder */
function mainClaudeJson(env = process.env, home = os.homedir()) {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(home, '.claude.json')
}

/** The main settings over the account's, the account's own identity kept, no identity of the main one's */
function mergeClaudeJson(main, account) {
  const out = {}
  for (const [k, v] of Object.entries(account ?? {})) if (IDENTITY_KEY(k)) out[k] = v
  for (const [k, v] of Object.entries(main ?? {})) if (!IDENTITY_KEY(k)) out[k] = v
  return out
}

function isLink(fs, p) {
  try { return fs.lstatSync(p).isSymbolicLink() } catch { return false }
}

/** A link at `p` to the dir `target` (a junction on Windows: no admin right needed) */
function link(fs, target, p, platform) {
  fs.symlinkSync(target, p, platform === 'win32' ? 'junction' : 'dir')
}

function readJson(fs, file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

function syncAccountDir({ dir, mainDir, mainJson, fs }) {
  for (const name of COPIED_FILES) {
    const from = path.join(mainDir, name)
    const to = path.join(dir, name)
    let src
    try { src = fs.statSync(from) } catch { continue }
    let dst = null
    try { dst = fs.statSync(to) } catch { /* not there yet */ }
    if (dst && dst.mtimeMs >= src.mtimeMs) continue
    fs.copyFileSync(from, to)
  }
  const main = readJson(fs, mainJson)
  if (main) {
    const file = path.join(dir, '.claude.json')
    fs.writeFileSync(file, JSON.stringify(mergeClaudeJson(main, readJson(fs, file)), null, 2))
  }
}

function ensureAccountDir({ dir, mainDir, mainJson, fs, platform = process.platform }) {
  fs.mkdirSync(dir, { recursive: true })
  for (const name of SHARED_DIRS) {
    const target = path.join(mainDir, name)
    const p = path.join(dir, name)
    fs.mkdirSync(target, { recursive: true })
    if (isLink(fs, p)) continue
    // a real folder Claude Code made there before the link: left as it is (never deleted), the account works without it
    if (fs.existsSync(p)) continue
    link(fs, target, p, platform)
  }
  syncAccountDir({ dir, mainDir, mainJson, fs })
}

function removeAccountDir({ dir, userDataDir, fs, platform = process.platform }) {
  const base = path.resolve(userDataDir, 'accounts')
  const rel = path.relative(base, path.resolve(dir))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) return { ok: false, reason: 'outside' }
  try {
    if (!fs.existsSync(dir)) return { ok: true }
    // every link first, so nothing below can reach through one into the main dir
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name)
      if (!isLink(fs, p)) continue
      if (platform === 'win32') fs.rmdirSync(p)
      else fs.unlinkSync(p)
    }
    for (const name of fs.readdirSync(dir)) if (isLink(fs, path.join(dir, name))) return { ok: false, reason: 'io' }
    fs.rmSync(dir, { recursive: true, force: true })
    return { ok: true }
  } catch {
    return { ok: false, reason: 'io' }
  }
}

// ---------------------------------------------------------------- which account a session runs under

/** A folder as compared: lower case, one kind of slash, no trailing one */
const norm = (p) => String(p ?? '').replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()

/** chosen (when known) > the longest folder rule holding the folder (when its account is known) > the default (when known) > main */
function resolveAccount({ chosen, cwd, folders = [], defaultId = 'main', known = ['main'] }) {
  const ok = (id) => typeof id === 'string' && known.includes(id)
  if (ok(chosen)) return chosen
  const dir = norm(cwd)
  // a spawn worktree (<repo>.worktrees/spawn-…, electron/worktree.cjs) goes as its repo's folder
  const alt = dir.replace(/^(.*)\.worktrees\/spawn-[^/]+/, '$1')
  let best = null
  for (const f of folders) {
    const p = norm(f?.path)
    if (!p || !ok(f.accountId)) continue
    if (![dir, alt].some(d => d === p || d.startsWith(`${p}/`))) continue
    if (!best || p.length > best.p.length) best = { p, id: f.accountId }
  }
  if (best) return best.id
  return ok(defaultId) ? defaultId : 'main'
}

/** The env an account's session gets on top of the usual one: none for main (its launch stays as it was) */
function accountEnv(id, userDataDir) {
  if (!id || id === 'main') return {}
  return { CLAUDE_CONFIG_DIR: accountDir(userDataDir, id), SPAWN_ACCOUNT_ID: id }
}

/**
 * The accounts (accounts.json: the main one's label, the extra ones, the default, the folder rules, the folders whose
 * "always this account?" was declined) and each session's account (session-accounts.json). Never an email or a token.
 */
function createAccountStore({ userDataDir, fs, now = () => Date.now(), randomId = () => require('crypto').randomUUID().replace(/-/g, '').slice(0, 8) }) {
  const file = path.join(userDataDir, 'accounts.json')
  const sessFile = path.join(userDataDir, 'session-accounts.json')
  const empty = () => ({ main: { label: '' }, extra: [], defaultId: 'main', folders: [], declinedFolders: [] })
  const load = () => {
    const raw = readJson(fs, file)
    const d = empty()
    if (!raw || typeof raw !== 'object') return d
    if (raw.main && typeof raw.main.label === 'string') d.main.label = raw.main.label.slice(0, 40)
    if (Array.isArray(raw.extra)) d.extra = raw.extra.filter(a => a && /^[a-z0-9]{8}$/.test(a.id) && typeof a.label === 'string').map(a => ({ id: a.id, label: a.label.slice(0, 40), createdAt: Number(a.createdAt) || 0 }))
    if (typeof raw.defaultId === 'string') d.defaultId = raw.defaultId
    if (Array.isArray(raw.folders)) d.folders = raw.folders.filter(f => f && typeof f.path === 'string' && typeof f.accountId === 'string').map(f => ({ path: f.path, accountId: f.accountId }))
    if (Array.isArray(raw.declinedFolders)) d.declinedFolders = raw.declinedFolders.filter(p => typeof p === 'string')
    return d
  }
  let data = load()
  let sessions = (() => { const s = readJson(fs, sessFile); return s && typeof s === 'object' && !Array.isArray(s) ? s : {} })()
  const known = () => ['main', ...data.extra.map(a => a.id)]
  const save = () => {
    try { fs.mkdirSync(userDataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)) } catch { /* kept in memory */ }
  }
  const saveSessions = () => {
    try { fs.mkdirSync(userDataDir, { recursive: true }); fs.writeFileSync(sessFile, JSON.stringify(sessions)) } catch { /* kept in memory */ }
  }
  return {
    list: () => ({ main: { ...data.main }, extra: data.extra.map(a => ({ ...a })) }),
    known,
    add(label) {
      const id = randomId()
      data.extra.push({ id, label: String(label ?? '').slice(0, 40), createdAt: now() })
      save()
      return { id }
    },
    rename(id, label) {
      const l = String(label ?? '').slice(0, 40)
      if (id === 'main') data.main.label = l
      else { const a = data.extra.find(x => x.id === id); if (a) a.label = l }
      save()
    },
    remove(id) {
      if (id === 'main') return
      data.extra = data.extra.filter(a => a.id !== id)
      data.folders = data.folders.filter(f => f.accountId !== id)
      if (data.defaultId === id) data.defaultId = 'main'
      save()
      let changed = false
      for (const [sid, a] of Object.entries(sessions)) if (a === id) { delete sessions[sid]; changed = true }
      if (changed) saveSessions()
    },
    accountOf: (sessionId) => { const a = sessions[sessionId]; return known().includes(a) ? a : 'main' },
    /** the account recorded for a session, or undefined (none, or one since removed): the caller decides by the rules */
    recorded: (sessionId) => { const a = sessions[sessionId]; return known().includes(a) ? a : undefined },
    sessionIds: () => Object.keys(sessions),
    setAccountOf(sessionId, id) {
      if (typeof sessionId !== 'string' || !sessionId) return
      // main is kept as a record only while there are extra accounts (a choice of main over a folder rule); with none,
      // nothing is written (a user with one account gets no file)
      if (id === 'main' && !data.extra.length) { if (sessionId in sessions) { delete sessions[sessionId]; saveSessions() } return }
      if (sessions[sessionId] === id) return
      sessions[sessionId] = id
      saveSessions()
    },
    folders: () => data.folders.filter(f => known().includes(f.accountId)).map(f => ({ ...f })),
    setFolders(list) { data.folders = (Array.isArray(list) ? list : []).filter(f => f && typeof f.path === 'string' && f.path && typeof f.accountId === 'string').map(f => ({ path: f.path, accountId: f.accountId })); save() },
    declinedFolders: () => [...data.declinedFolders],
    declineFolder(p) { if (typeof p === 'string' && p && !data.declinedFolders.includes(p)) { data.declinedFolders.push(p); save() } },
    defaultId: () => (known().includes(data.defaultId) ? data.defaultId : 'main'),
    setDefaultId(id) { data.defaultId = known().includes(id) ? id : 'main'; save() },
  }
}

// ---------------------------------------------------------------- login state and removal

/**
 * Whether an extra account is logged in: `claude auth status --json` under its config dir. Only `loggedIn` is kept
 * (the output also names the email and the org: never stored, shown or logged). null when it could not be told.
 * `run(file, args, { env, timeout })` → { code, stdout }.
 */
async function authStatus({ id, userDataDir, run, command = 'claude', env = process.env }) {
  try {
    const r = await run(command, ['auth', 'status', '--json'], { env: { ...env, ...accountEnv(id, userDataDir) }, timeout: 5000 })
    if (!r || r.code !== 0) return { loggedIn: null }
    const parsed = JSON.parse(String(r.stdout ?? ''))
    return { loggedIn: typeof parsed?.loggedIn === 'boolean' ? parsed.loggedIn : null }
  } catch {
    return { loggedIn: null }
  }
}

/** An extra account gone: refused for main or while one of its sessions is open; its folder unlinked, then deleted */
function removeAccount({ id, accounts, userDataDir, fs, openAccounts = [], platform = process.platform }) {
  if (id === 'main') return { ok: false, reason: 'main' }
  if (!accounts.known().includes(id)) return { ok: false, reason: 'unknown' }
  if (openAccounts.includes(id)) return { ok: false, reason: 'in-use' }
  const r = removeAccountDir({ dir: accountDir(userDataDir, id), userDataDir, fs, platform })
  if (!r.ok) return r
  accounts.remove(id)
  return { ok: true }
}

module.exports = {
  SHARED_DIRS, COPIED_FILES, IDENTITY_KEY, accountDir, mainClaudeDir, mainClaudeJson,
  mergeClaudeJson, syncAccountDir, ensureAccountDir, removeAccountDir,
  resolveAccount, accountEnv, createAccountStore, authStatus, removeAccount,
}
