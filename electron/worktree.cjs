'use strict'

/**
 * worktree.cjs — 작업 폴더 나눠서 새 세션 (roadmap #6, after Orca's): the picked repo gets a git worktree on a new
 * branch from its HEAD, beside it (<repo>.worktrees/<name>), and the new session opens there. Parallel sessions then
 * never edit the same files; each branch is merged (or its folder removed with `git worktree remove`) by the user.
 */

const path = require('path')

const pad = (n) => String(n).padStart(2, '0')

/** spawn-<yymmdd>-<hhmm>-<4 chars> */
function worktreeName(d = new Date(), rand = Math.random().toString(36).slice(2, 6)) {
  return `spawn-${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${String(rand).replace(/[^a-z0-9]/gi, '').slice(0, 4)}`
}

/** → { ok, path, branch } | { ok: false, reason: 'not-git' | 'git' }. `run(file, args, { cwd, timeout })` → { code, stdout } */
async function createWorktree({ cwd, run, git = 'git', name = worktreeName() }) {
  if (typeof cwd !== 'string' || !cwd) return { ok: false, reason: 'not-git' }
  const top = await run(git, ['rev-parse', '--show-toplevel'], { cwd, timeout: 10_000 })
  const root = top && top.code === 0 ? path.normalize(String(top.stdout ?? '').trim()) : ''
  if (!root || root === '.') return { ok: false, reason: 'not-git' }
  const branch = `spawn/${name}`
  const where = path.join(path.dirname(root), `${path.basename(root)}.worktrees`, name)
  const r = await run(git, ['worktree', 'add', '-b', branch, where], { cwd: root, timeout: 60_000 })
  if (!r || r.code !== 0) return { ok: false, reason: 'git' }
  return { ok: true, path: where, branch }
}

module.exports = { worktreeName, createWorktree }
