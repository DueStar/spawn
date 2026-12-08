/**
 * electron/worktree.cjs — 작업 폴더 나눠서 새 세션: a git worktree on a new branch beside the repo
 * (<repo>.worktrees/<name>), so parallel sessions never edit the same files.
 */
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const W = require('../electron/worktree.cjs')

const ROOT = join('C:', 'work', 'shop-web')
const fake = (answers: Record<string, { code: number; stdout?: string }>) => {
  const calls: { args: string[]; cwd: string }[] = []
  const run = async (_f: string, args: string[], { cwd }: { cwd: string }) => { calls.push({ args, cwd }); const k = args.slice(0, 2).join(' '); return answers[k] ?? { code: 1, stdout: '' } }
  return { calls, run }
}

describe('worktreeName', () => {
  it('spawn-<yymmdd>-<hhmm>-<4 chars>, safe as a branch and a folder', () => {
    expect(W.worktreeName(new Date(2026, 11, 8, 9, 5), 'a1b2')).toBe('spawn-261208-0905-a1b2')
  })
})

describe('createWorktree', () => {
  it('beside the repo, on a new branch from HEAD', async () => {
    const f = fake({ 'rev-parse --show-toplevel': { code: 0, stdout: 'C:/work/shop-web\n' }, 'worktree add': { code: 0 } })
    const r = await W.createWorktree({ cwd: join(ROOT, 'src'), run: f.run, git: 'git', name: 'spawn-261208-0905-a1b2' })
    const path = join(dirname(ROOT), 'shop-web.worktrees', 'spawn-261208-0905-a1b2')
    expect(r).toEqual({ ok: true, path, branch: 'spawn/spawn-261208-0905-a1b2' })
    expect(f.calls[1].args).toEqual(['worktree', 'add', '-b', 'spawn/spawn-261208-0905-a1b2', path])
    expect(f.calls[1].cwd).toBe(ROOT)
  })
  it('not a git folder: not-git, nothing made', async () => {
    const f = fake({})
    expect(await W.createWorktree({ cwd: ROOT, run: f.run, git: 'git', name: 'x' })).toEqual({ ok: false, reason: 'not-git' })
    expect(f.calls).toHaveLength(1)
  })
  it('git refuses (a branch of that name, no commit yet): git', async () => {
    const f = fake({ 'rev-parse --show-toplevel': { code: 0, stdout: 'C:/work/shop-web' } })
    expect(await W.createWorktree({ cwd: ROOT, run: f.run, git: 'git', name: 'x' })).toEqual({ ok: false, reason: 'git' })
  })
  it('no folder given: not-git', async () => {
    const f = fake({})
    expect(await W.createWorktree({ cwd: '', run: f.run, git: 'git', name: 'x' })).toEqual({ ok: false, reason: 'not-git' })
    expect(f.calls).toHaveLength(0)
  })
})
