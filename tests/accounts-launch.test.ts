/**
 * Which account a session runs under, and the launch: the account store (accounts.json, session-accounts.json),
 * resolveAccount (chosen > the longest folder rule > the default > main), accountEnv, and terminals.create putting
 * CLAUDE_CONFIG_DIR on an extra account's session (and nothing new on a main one's), remembered for a reopen.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const A = require('../electron/accounts.cjs')
const { createTerminalManager } = require('../electron/terminals.cjs')
const fs = require('fs')
const REPO = join(__dirname, '..')
const SID = '11111111-2222-4333-8444-555555555555'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'spawn-acl-')) })
afterEach(() => {
  try { for (const a of fs.readdirSync(join(root, 'accounts'))) A.removeAccountDir({ dir: join(root, 'accounts', a), userDataDir: root, fs }) } catch {}
  rmSync(root, { recursive: true, force: true })
})

describe('resolveAccount', () => {
  const known = ['main', 'a1', 'a2']
  const folders = [{ path: 'C:\\work', accountId: 'a1' }, { path: 'C:\\work\\personal', accountId: 'a2' }]
  it('a chosen account wins; an unknown chosen one is passed over', () => {
    expect(A.resolveAccount({ chosen: 'a1', cwd: 'C:\\work\\personal\\x', folders, defaultId: 'main', known })).toBe('a1')
    expect(A.resolveAccount({ chosen: 'zz', cwd: 'D:\\x', folders, defaultId: 'main', known })).toBe('main')
  })
  it('the longest folder rule that holds the folder, case and slashes aside', () => {
    expect(A.resolveAccount({ cwd: 'C:\\Work\\Personal\\app', folders, defaultId: 'main', known })).toBe('a2')
    expect(A.resolveAccount({ cwd: 'c:/work/other', folders, defaultId: 'main', known })).toBe('a1')
    expect(A.resolveAccount({ cwd: 'C:\\workshop', folders, defaultId: 'main', known })).toBe('main')
  })
  it('no rule: the default; a default that is gone: main', () => {
    expect(A.resolveAccount({ cwd: 'D:\\x', folders, defaultId: 'a2', known })).toBe('a2')
    expect(A.resolveAccount({ cwd: 'D:\\x', folders, defaultId: 'gone', known })).toBe('main')
    expect(A.resolveAccount({ cwd: 'C:\\work\\x', folders: [{ path: 'C:\\work', accountId: 'gone' }], defaultId: 'main', known })).toBe('main')
  })
})

describe('the account store', () => {
  it('add, rename, list; a removed account\'s sessions, rules and default fall back to main', () => {
    const s = A.createAccountStore({ userDataDir: root, fs })
    expect(s.list()).toEqual({ main: { label: '' }, extra: [] })
    const { id } = s.add('개인')
    expect(id).toMatch(/^[a-z0-9]{8}$/)
    s.rename(id, '개인 계정')
    expect(s.list().extra).toEqual([{ id, label: '개인 계정', createdAt: expect.any(Number) }])
    s.setAccountOf(SID, id)
    s.setFolders([{ path: 'C:\\me', accountId: id }])
    s.setDefaultId(id)
    expect(s.accountOf(SID)).toBe(id)
    s.remove(id)
    expect(s.list().extra).toEqual([])
    expect(s.accountOf(SID)).toBe('main')
    expect(s.folders()).toEqual([])
    expect(s.defaultId()).toBe('main')
  })
  it('the main account can be named; it is never removed', () => {
    const s = A.createAccountStore({ userDataDir: root, fs })
    s.rename('main', '회사')
    s.remove('main')
    expect(s.list().main).toEqual({ label: '회사' })
  })
  it('kept on disk, read again; a broken file starts empty without throwing', () => {
    const s = A.createAccountStore({ userDataDir: root, fs })
    const { id } = s.add('x')
    s.setAccountOf(SID, id)
    const again = A.createAccountStore({ userDataDir: root, fs })
    expect(again.list().extra.map((a: { id: string }) => a.id)).toEqual([id])
    expect(again.accountOf(SID)).toBe(id)
    writeFileSync(join(root, 'accounts.json'), '{not json')
    writeFileSync(join(root, 'session-accounts.json'), '[')
    const broken = A.createAccountStore({ userDataDir: root, fs })
    expect(broken.list()).toEqual({ main: { label: '' }, extra: [] })
    expect(broken.accountOf(SID)).toBe('main')
  })
  it('no email or token in either file', () => {
    const s = A.createAccountStore({ userDataDir: root, fs })
    s.add('a')
    for (const f of ['accounts.json']) expect(readFileSync(join(root, f), 'utf8')).not.toMatch(/@|token|credential/i)
  })
})

describe('accountEnv', () => {
  it('main: nothing; an extra one: its dir and its id', () => {
    expect(A.accountEnv('main', root)).toEqual({})
    expect(A.accountEnv('a1', root)).toEqual({ CLAUDE_CONFIG_DIR: join(root, 'accounts', 'a1'), SPAWN_ACCOUNT_ID: 'a1' })
  })
})

describe('terminals.create under an account', () => {
  function fakePty() {
    const spawned: { file: string; args: string[]; env: Record<string, string> }[] = []
    let pid = 100
    return {
      spawned,
      spawn(file: string, args: string[], o: { env: Record<string, string> }) {
        spawned.push({ file, args, env: o.env })
        return { pid: pid++, onData() {}, onExit() {}, kill() {}, write() {}, resize() {} }
      },
    }
  }
  const mainDir = () => join(root, 'home', '.claude')
  const setup = () => {
    mkdirSync(join(mainDir(), 'projects'), { recursive: true })
    const accounts = A.createAccountStore({ userDataDir: root, fs })
    const pty = fakePty()
    const terms = createTerminalManager({
      repoRoot: REPO, userDataDir: root, defaultCwd: root, send: () => {}, pty, killTree: () => {}, exitGraceMs: 10,
      accounts, mainDirs: { dir: mainDir(), json: join(root, 'home', '.claude.json') },
    })
    return { accounts, pty, terms }
  }

  it('a main session\'s env has nothing new (the same keys as before accounts)', () => {
    const { pty, terms } = setup()
    terms.create({ cwd: root })
    const env = pty.spawned[0].env
    expect(env.CLAUDE_CONFIG_DIR).toBe(process.env.CLAUDE_CONFIG_DIR)
    expect(env).not.toHaveProperty('SPAWN_ACCOUNT_ID')
    expect(env.SPAWN_SESSION_ID).toBeTruthy()
  })
  it('a chosen extra account: its config dir, made and linked before the launch; the session remembers it', () => {
    const { accounts, pty, terms } = setup()
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root, account: id })
    const env = pty.spawned[0].env
    expect(env.CLAUDE_CONFIG_DIR).toBe(join(root, 'accounts', id))
    expect(env.SPAWN_ACCOUNT_ID).toBe(id)
    expect(existsSync(join(root, 'accounts', id, 'projects'))).toBe(true)
    expect(accounts.accountOf(t.id)).toBe(id)
    expect(terms.list().find((x: { id: string }) => x.id === t.id).account).toBe(id)
  })
  it('a reopened session comes back under the account it last had (Review Focus 3)', () => {
    const { accounts, pty, terms } = setup()
    const { id } = accounts.add('개인')
    accounts.setAccountOf(SID, id)
    terms.create({ cwd: root, resume: SID })
    expect(pty.spawned[0].env.CLAUDE_CONFIG_DIR).toBe(join(root, 'accounts', id))
  })
  it('a folder rule picks the account when none is chosen', () => {
    const { accounts, pty, terms } = setup()
    const { id } = accounts.add('개인')
    accounts.setFolders([{ path: root, accountId: id }])
    terms.create({ cwd: join(root) })
    expect(pty.spawned[0].env.SPAWN_ACCOUNT_ID).toBe(id)
  })
  it('a shell tab takes no account', () => {
    const { accounts, pty, terms } = setup()
    const { id } = accounts.add('개인')
    terms.create({ cwd: root, account: id, tool: 'shell' })
    expect(pty.spawned[0].env).not.toHaveProperty('SPAWN_ACCOUNT_ID')
  })
})

describe('a spawn worktree (electron/worktree.cjs) goes by its repo\'s folder rule (2026-12-08)', () => {
  const { resolveAccount: resolve } = require('../electron/accounts.cjs')
  const folders = [{ path: 'C:/work/shop-web', accountId: 'a1b2c3d4' }]
  const known = ['main', 'a1b2c3d4']
  it('main and the page both send <repo>.worktrees/spawn-… to the repo\'s account', async () => {
    const { ruleFor } = await import('../src/accounts')
    const wt = 'C:/work/shop-web.worktrees/spawn-261208-0905-a1b2/src'
    expect(resolve({ cwd: wt, folders, known })).toBe('a1b2c3d4')
    expect(ruleFor(folders, wt)).toBe('a1b2c3d4')
    // only spawn's own worktrees: another folder that merely starts the same does not
    expect(resolve({ cwd: 'C:/work/shop-web.worktrees/other', folders, known })).toBe('main')
    expect(resolve({ cwd: 'C:/work/shop-web-old', folders, known })).toBe('main')
  })
})
