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
  return IDENTITY.has(key) || /cache/i.test(key)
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

module.exports = {
  SHARED_DIRS, COPIED_FILES, IDENTITY_KEY, accountDir, mainClaudeDir, mainClaudeJson,
  mergeClaudeJson, syncAccountDir, ensureAccountDir, removeAccountDir,
}
