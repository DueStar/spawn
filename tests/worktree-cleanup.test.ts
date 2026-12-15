/**
 * electron/worktree.cjs — 작업 폴더 정리: spawn's worktrees (spawn/ branches) found from any folder of their repo,
 * each with whether a session uses it, whether it has changes, whether its branch is merged; removed only when no
 * session uses it, never forced (git refuses a folder with changes), its branch deleted only if merged (-d).
 * Against a real temporary git repository.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const W = require('../electron/worktree.cjs')

const run = (file: string, args: string[], { cwd }: { cwd?: string } = {}) => {
  try { return Promise.resolve({ code: 0, stdout: execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }) } catch (e: any) { return Promise.resolve({ code: e.status ?? 1, stdout: String(e.stdout ?? '') }) }
}
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

let base = ''
let repo = ''
let a = ''
let b = ''
let c = ''
beforeAll(async () => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'spawn-wt-')))
  repo = join(base, 'shop')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git(repo, 'config', 'user.email', 't@example.com'); git(repo, 'config', 'user.name', 't')
  writeFileSync(join(repo, 'a.txt'), 'a'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'one')
  a = (await W.createWorktree({ cwd: repo, run, git: 'git', name: 'spawn-a' })).path   // merged (no commits of its own)
  b = (await W.createWorktree({ cwd: repo, run, git: 'git', name: 'spawn-b' })).path   // changes not committed
  c = (await W.createWorktree({ cwd: repo, run, git: 'git', name: 'spawn-c' })).path   // a commit of its own, not merged
  writeFileSync(join(b, 'a.txt'), 'changed')
  writeFileSync(join(c, 'c.txt'), 'c'); git(c, 'add', '.'); git(c, 'commit', '-qm', 'c')
  // a worktree of the user's own (not spawn/): never listed
  git(repo, 'worktree', 'add', '-q', '-b', 'mine', join(base, 'mine'))
})
afterAll(() => { try { rmSync(base, { recursive: true, force: true }) } catch {} })

const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase()

describe('listWorktrees', () => {
  it('spawn/ worktrees only, from any folder of the repo, deduplicated, with in use / changes / merged', async () => {
    const list = await W.listWorktrees({ dirs: [repo, join(b), repo], run, git: 'git', openCwds: [join(a, 'src')] })
    const by = Object.fromEntries(list.map((w: any) => [w.branch, w]))
    expect(Object.keys(by).sort()).toEqual(['spawn/spawn-a', 'spawn/spawn-b', 'spawn/spawn-c'])
    expect(norm(by['spawn/spawn-a'].path)).toBe(norm(a))
    expect(norm(by['spawn/spawn-a'].root)).toBe(norm(repo))
    expect(by['spawn/spawn-a']).toMatchObject({ inUse: true, dirty: false, merged: true })
    expect(by['spawn/spawn-b']).toMatchObject({ inUse: false, dirty: true, merged: true })
    expect(by['spawn/spawn-c']).toMatchObject({ inUse: false, dirty: false, merged: false })
  })
  it('a folder that is not a repo: nothing', async () => {
    expect(await W.listWorktrees({ dirs: [base], run, git: 'git', openCwds: [] })).toEqual([])
  })
})

describe('removeWorktree', () => {
  it('a folder with changes: refused (never forced); its folder stays', async () => {
    const r = await W.removeWorktree({ root: repo, path: b, branch: 'spawn/spawn-b', run, git: 'git' })
    expect(r).toEqual({ ok: false, reason: 'dirty' })
    expect(existsSync(b)).toBe(true)
  })
  it('not merged: the folder goes, the branch is kept', async () => {
    const r = await W.removeWorktree({ root: repo, path: c, branch: 'spawn/spawn-c', run, git: 'git' })
    expect(r).toEqual({ ok: true, branchKept: true })
    expect(existsSync(c)).toBe(false)
    expect(git(repo, 'branch', '--list', 'spawn/spawn-c').trim()).not.toBe('')
  })
  it('merged: the folder and its branch go', async () => {
    const r = await W.removeWorktree({ root: repo, path: a, branch: 'spawn/spawn-a', run, git: 'git' })
    expect(r).toEqual({ ok: true, branchKept: false })
    expect(git(repo, 'branch', '--list', 'spawn/spawn-a').trim()).toBe('')
  })
  it('only a spawn/ branch', async () => {
    expect(await W.removeWorktree({ root: repo, path: join(base, 'mine'), branch: 'mine', run, git: 'git' })).toEqual({ ok: false, reason: 'not-spawn' })
  })
})
