'use strict'
/**
 * claudeMemAccounts.cjs — claude-mem (a Claude Code plugin with one shared background worker) made to bill each
 * session's own account when spawn runs more than one.
 *
 * The worker starts from the first session's hook and keeps that session's CLAUDE_CONFIG_DIR for days. With an extra
 * account (electron/accounts.cjs gives its sessions their own config dir), every session's memory was then written,
 * and paused, on that one account: the main account's sessions stopped remembering at the extra account's five-hour
 * or weekly limit ("Memory capture paused …", 2026-12-28; profile 0c148f7c in ~/.claude-mem/quota-cooldown.json).
 *
 * claude-mem's own settings fix it: CLAUDE_MEM_OBSERVER_ACCOUNT=session (each session's account) and
 * CLAUDE_MEM_CLAUDE_CONFIG_DIR = the main account's dir (the account for anything without a session). Only an empty
 * or missing value is filled: one the user set is kept. Nothing happens without claude-mem or without extra accounts.
 */
const path = require('path')

const KEYS = { account: 'CLAUDE_MEM_OBSERVER_ACCOUNT', dir: 'CLAUDE_MEM_CLAUDE_CONFIG_DIR' }

/** ~/.claude-mem/settings.json (claude-mem keeps its settings there whatever its data dir) */
function settingsPath(home) {
  return path.join(home, '.claude-mem', 'settings.json')
}

/**
 * Fill claude-mem's two account settings when they are empty.
 * @returns {'absent'|'single'|'kept'|'set'|'failed'}
 */
function pinClaudeMemAccounts({ fs, home, mainDir, hasExtra }) {
  const file = settingsPath(home)
  let raw
  try { raw = fs.readFileSync(file, 'utf8') } catch { return 'absent' }
  if (!hasExtra) return 'single'
  let s
  try { s = JSON.parse(raw) } catch { return 'failed' }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'failed'
  const empty = k => typeof s[k] !== 'string' || !s[k].trim()
  let changed = false
  if (empty(KEYS.account)) { s[KEYS.account] = 'session'; changed = true }
  if (empty(KEYS.dir)) { s[KEYS.dir] = mainDir; changed = true }
  if (!changed) return 'kept'
  const nl = raw.includes('\r\n') ? '\r\n' : '\n'
  const tmp = `${file}.spawn-tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2).replace(/\n/g, nl) + nl, 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    try { fs.unlinkSync(tmp) } catch {}
    return 'failed'
  }
  return 'set'
}

module.exports = { pinClaudeMemAccounts, settingsPath, KEYS }
