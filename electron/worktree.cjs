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

/** git worktree list --porcelain → [{ path, branch }] (the first is the repo's own folder) */
function parsePorcelain(text) {
  const out = []
  let cur = null
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line.startsWith('worktree ')) { cur = { path: path.normalize(line.slice(9).trim()), branch: null }; out.push(cur) }
    else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, '')
  }
  return out
}

const inside = (child, parent) => {
  const a = path.normalize(child).toLowerCase()
  const b = path.normalize(parent).toLowerCase().replace(/[\\/]+$/, '')
  return a === b || a.startsWith(b + path.sep)
}

/**
 * 작업 폴더 정리: spawn's worktrees (spawn/ branches) of the repos of `dirs` (any folder of a repo, or of one of its
 * worktrees), each { root, path, branch, inUse (a session's folder is in it), dirty (changes not committed),
 * merged (its branch is in the repo's current branch) }
 */
async function listWorktrees({ dirs, run, git = 'git', openCwds = [] }) {
  const seen = new Map()
  const roots = new Set()
  for (const dir of [...new Set((dirs || []).filter(d => typeof d === 'string' && d))]) {
    const r = await run(git, ['worktree', 'list', '--porcelain'], { cwd: dir, timeout: 10_000 })
    if (!r || r.code !== 0) continue
    const all = parsePorcelain(r.stdout)
    if (!all.length) continue
    const root = all[0].path
    if (roots.has(root.toLowerCase())) continue
    roots.add(root.toLowerCase())
    const merged = await run(git, ['branch', '--merged', 'HEAD', '--format=%(refname:short)'], { cwd: root, timeout: 10_000 })
    const mergedSet = new Set(merged && merged.code === 0 ? String(merged.stdout).split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [])
    for (const w of all.slice(1)) {
      if (!w.branch || !w.branch.startsWith('spawn/') || seen.has(w.path.toLowerCase())) continue
      const st = await run(git, ['status', '--porcelain'], { cwd: w.path, timeout: 10_000 })
      seen.set(w.path.toLowerCase(), {
        root, path: w.path, branch: w.branch,
        inUse: openCwds.some(c => typeof c === 'string' && c && inside(c, w.path)),
        dirty: !st || st.code !== 0 || String(st.stdout).trim() !== '',
        merged: mergedSet.has(w.branch),
      })
    }
  }
  return [...seen.values()]
}

/** One spawn worktree removed (never forced: git refuses a folder with changes); its branch too if merged (-d) */
async function removeWorktree({ root, path: where, branch, run, git = 'git' }) {
  if (typeof branch !== 'string' || !branch.startsWith('spawn/')) return { ok: false, reason: 'not-spawn' }
  const r = await run(git, ['worktree', 'remove', where], { cwd: root, timeout: 60_000 })
  if (!r || r.code !== 0) return { ok: false, reason: 'dirty' }
  const d = await run(git, ['branch', '-d', branch], { cwd: root, timeout: 10_000 })
  return { ok: true, branchKept: !d || d.code !== 0 }
}

module.exports = { worktreeName, createWorktree, listWorktrees, removeWorktree, parsePorcelain }
