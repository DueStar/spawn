/**
 * Logging an account in, and 설정 › 계정. The login tab runs `claude auth login` under the account's config dir as a plain
 * tab (no hooks, no Pokémon, never reopened); `authStatus` reads only `loggedIn`; removing an account that a session runs
 * under is refused. The settings section is there, shows no email, says nothing of the game, and hides "계정 추가" on a Mac.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DICTS from '../src/locales'
import { GAME_WORDS } from './helpers'

vi.mock('../src/i18n', async (orig) => ({
  ...(await orig<typeof import('../src/i18n')>()),
  t: (k: string, v?: Record<string, unknown>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)),
}))

const require = createRequire(import.meta.url)
const A = require('../electron/accounts.cjs')
const { createTerminalManager } = require('../electron/terminals.cjs')
const { adapterFor } = require('../electron/adapters.cjs')
const fs = require('fs')
const REPO = join(__dirname, '..')
const ROOT = REPO

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'spawn-acui-')) })
afterEach(() => {
  try { for (const a of fs.readdirSync(join(root, 'accounts'))) A.removeAccountDir({ dir: join(root, 'accounts', a), userDataDir: root, fs }) } catch {}
  rmSync(root, { recursive: true, force: true })
})

describe('the login tab', () => {
  it('the login adapter runs claude auth login, reports nothing, never resumes', () => {
    const a = adapterFor('login')
    expect(a.id).toBe('login')
    expect(a.events).toBe('none')
    expect(a.canResume).toBe(false)
    expect(a.launch({}).args).toEqual(['auth', 'login'])
  })
  it('under the account\'s config dir, with no session env; not written for a reopen; nothing emitted (Review Focus 5)', () => {
    mkdirSync(join(root, 'home', '.claude'), { recursive: true })
    const accounts = A.createAccountStore({ userDataDir: root, fs })
    const { id } = accounts.add('개인')
    const spawned: { args: string[]; env: Record<string, string> }[] = []
    const emitted: unknown[] = []
    const pty = { spawn(_f: string, args: string[], o: { env: Record<string, string> }) { spawned.push({ args, env: o.env }); return { pid: 1, onData() {}, onExit() {}, kill() {}, write() {}, resize() {} } } }
    const terms = createTerminalManager({
      repoRoot: REPO, userDataDir: root, defaultCwd: root, send: () => {}, pty, killTree: () => {}, exitGraceMs: 1, emit: (e: unknown) => emitted.push(e),
      accounts, mainDirs: { dir: join(root, 'home', '.claude'), json: join(root, 'home', '.claude.json') },
    })
    const t = terms.create({ cwd: root, tool: 'login', account: id })
    expect(spawned[0].args).toEqual(['auth', 'login'])
    expect(spawned[0].env.CLAUDE_CONFIG_DIR).toBe(join(root, 'accounts', id))
    expect(spawned[0].env).not.toHaveProperty('SPAWN_SESSION_ID')
    expect(terms.list().find((x: { id: string }) => x.id === t.id).tool).toBe('login')
    terms.create({ cwd: root })
    terms.rememberOpen?.()
    const open = JSON.parse(readFileSync(join(root, 'open-sessions.json'), 'utf8'))
    expect(open.some((s: { sessionId: string }) => s.sessionId === t.id)).toBe(false)
    expect(emitted).toEqual([])
    expect(accounts.accountOf(t.id)).toBe('main')
  })
})

describe('authStatus: only loggedIn', () => {
  it('reads loggedIn from claude auth status --json; anything else of it is dropped; a failure is null', async () => {
    const run = vi.fn(async () => ({ code: 0, stdout: JSON.stringify({ loggedIn: true, authMethod: 'claudeai', email: 'me@home.test', orgName: 'x' }) }))
    expect(await A.authStatus({ id: 'a1b2c3d4', userDataDir: root, run })).toEqual({ loggedIn: true })
    const [, args, opts] = run.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }]
    expect(args).toEqual(['auth', 'status', '--json'])
    expect(opts.env.CLAUDE_CONFIG_DIR).toBe(join(root, 'accounts', 'a1b2c3d4'))
    expect(await A.authStatus({ id: 'a1b2c3d4', userDataDir: root, run: async () => ({ code: 1, stdout: '' }) })).toEqual({ loggedIn: null })
    expect(await A.authStatus({ id: 'a1b2c3d4', userDataDir: root, run: async () => { throw new Error('x') } })).toEqual({ loggedIn: null })
  })
})

describe('removing an account a session runs under', () => {
  it('is refused while one of its sessions is open', () => {
    const accounts = A.createAccountStore({ userDataDir: root, fs })
    const { id } = accounts.add('개인')
    expect(A.removeAccount({ id, accounts, userDataDir: root, fs, openAccounts: [id] })).toEqual({ ok: false, reason: 'in-use' })
    expect(accounts.list().extra).toHaveLength(1)
    expect(A.removeAccount({ id, accounts, userDataDir: root, fs, openAccounts: [] })).toEqual({ ok: true })
    expect(accounts.list().extra).toHaveLength(0)
    expect(A.removeAccount({ id: 'main', accounts, userDataDir: root, fs, openAccounts: [] })).toEqual({ ok: false, reason: 'main' })
  })
})

describe('설정 › 계정', async () => {
  const { AccountsSection } = await import('../src/components/AccountsSection')
  const data = (canAdd: boolean) => ({
    main: { label: '회사' }, extra: [{ id: 'a1b2c3d4', label: '개인', loggedIn: true }, { id: 'b1b2c3d4', label: '테스트', loggedIn: false }],
    defaultId: 'main', folders: [], canAdd,
  })
  const html = (canAdd = true) => renderToStaticMarkup(React.createElement(AccountsSection, { data: data(canAdd), act: async () => ({ ok: true }) }))
  it('lists the main account and the extra ones with their login state; no email anywhere', () => {
    const h = html()
    expect(h).toContain('회사')
    expect(h).toContain('개인')
    expect(h).toContain('로그인됨')
    expect(h).toContain('로그인 필요')
    expect(h).not.toContain('@')
  })
  it('"계정 추가" only where accounts can be added (not on a Mac)', () => {
    expect(html(true)).toContain('계정 추가')
    expect(html(false)).not.toContain('계정 추가')
  })
  it('the section is in the settings list', () => {
    const src = readFileSync(join(ROOT, 'src', 'components', 'SettingsView.tsx'), 'utf8')
    expect(src).toMatch(/\['accounts', '계정'\]/)
  })
  it('every string in en and ja, none of the game\'s words', () => {
    const src = readFileSync(join(ROOT, 'src', 'components', 'AccountsSection.tsx'), 'utf8')
    const keys = [...new Set([...src.matchAll(/\bt\(\s*'([^']*[가-힣][^']*)'/g)].map(m => m[1]))]
    expect(keys.length).toBeGreaterThan(8)
    for (const k of [...keys, '계정']) {
      expect(DICTS.en[k] ?? null, `en: ${k}`).not.toBeNull()
      expect(DICTS.ja[k] ?? null, `ja: ${k}`).not.toBeNull()
      expect(GAME_WORDS.test(k), k).toBe(false)
    }
  })
})

describe('the usage per account on screen', async () => {
  const { limitsFor } = await import('../src/accounts')
  const { AccountLimits } = await import('../src/components/AccountLimits')
  const meters = { sessions: [], limits: { fiveHour: 40, sevenDay: 10, at: 1 }, limitsByAccount: { main: { fiveHour: 40, sevenDay: 10, at: 1 }, a1b2c3d4: { fiveHour: 90, sevenDay: 60, at: 2 } } }
  it('limitsFor: an account\'s own; main falls back to the old single one; an unknown account has none', () => {
    expect(limitsFor(meters as any, 'a1b2c3d4')?.fiveHour).toBe(90)
    expect(limitsFor(meters as any, 'main')?.fiveHour).toBe(40)
    expect(limitsFor(meters as any, undefined)?.fiveHour).toBe(40)
    expect(limitsFor({ sessions: [], limits: { fiveHour: 7, at: 1 } } as any, 'main')?.fiveHour).toBe(7)
    expect(limitsFor(meters as any, 'zzzzzzzz')).toBeUndefined()
  })
  it('one group per account, each named, with its 5h and weekly; an account never seen says so', () => {
    const info = { main: { label: '회사' }, extra: [{ id: 'a1b2c3d4', label: '개인', loggedIn: true }, { id: 'b1b2c3d4', label: '새', loggedIn: false }], defaultId: 'main', folders: [], canAdd: true }
    const h = renderToStaticMarkup(React.createElement(AccountLimits, { info, meters: meters as any, now: 3 }))
    expect((h.match(/class="w-acct"/g) ?? []).length).toBe(3)
    expect(h).toContain('회사')
    expect(h).toContain('개인')
    expect(h).toContain('90')
    expect(h).toContain('아직 사용량이 없어요')
    expect(h).not.toContain('@')
  })
})

describe('the widget', () => {
  const w = readFileSync(join(ROOT, 'src', 'Widget.tsx'), 'utf8')
  it('with one account the usage card is as before; with several it is AccountLimits', () => {
    expect(w).toMatch(/multiAccounts \? <AccountLimits/)
  })
  it('the composer\'s usage is the shown session\'s account\'s', () => {
    expect(w).toMatch(/limitsFor\(meters, shown\?\.terminal\?\.account\)/)
  })
  it('a new session goes out under the account picked in the launcher (only when there are several)', () => {
    expect(w).toMatch(/launchAccount && !where\.resume \? \{ account: launchAccount \}/)
    expect(w).toMatch(/multiAccounts && <select className="w-launch-acct"/)
  })
})

describe("a folder's account (2단계)", async () => {
  const { ruleFor, folderOffer } = await import('../src/accounts')
  const BS = String.fromCharCode(92)
  const ME = ['C:', 'me'].join(BS)
  const PROJ = ['D:', 'proj'].join(BS)
  const info = (over: Record<string, unknown> = {}) => ({ main: { label: '회사' }, extra: [{ id: 'a1b2c3d4', label: '개인', loggedIn: true }], defaultId: 'main', folders: [{ path: ME, accountId: 'a1b2c3d4' }], declinedFolders: [] as string[], canAdd: true, ...over })
  it('ruleFor: the longest rule holding the folder, case and slashes aside, or none', () => {
    const f = [{ path: ['C:', 'work'].join(BS), accountId: 'main' }, { path: ['C:', 'work', 'me'].join(BS), accountId: 'a1b2c3d4' }]
    expect(ruleFor(f, 'c:/Work/Me/app')).toBe('a1b2c3d4')
    expect(ruleFor(f, ['C:', 'work', 'x'].join(BS))).toBe('main')
    expect(ruleFor(f, ['C:', 'workshop'].join(BS))).toBeNull()
  })
  it('folderOffer: picked an account the folder does not already go to: offer it once; not for a declined folder, nor with nothing picked', () => {
    expect(folderOffer(info(), PROJ, 'a1b2c3d4')).toEqual({ path: PROJ, accountId: 'a1b2c3d4' })
    expect(folderOffer(info(), [ME, 'x'].join(BS), 'a1b2c3d4')).toBeNull()
    expect(folderOffer(info(), PROJ, undefined)).toBeNull()
    expect(folderOffer(info(), undefined, 'a1b2c3d4')).toBeNull()
    expect(folderOffer(info({ declinedFolders: ['d:/proj'] }), PROJ, 'a1b2c3d4')).toBeNull()
    expect(folderOffer(info(), PROJ, 'main')).toBeNull()
  })
  it('설정 › 계정 lists the folder rules and can add one', async () => {
    const { AccountsSection } = await import('../src/components/AccountsSection')
    const h = renderToStaticMarkup(React.createElement(AccountsSection, { data: info(), act: async () => ({ ok: true }) }))
    expect(h).toContain('폴더별 계정')
    expect(h).toContain(ME)
    expect(h).toContain('폴더 추가')
  })
  it('the launcher offers "always this account" for a folder picked with an account', () => {
    const w = readFileSync(join(ROOT, 'src', 'Widget.tsx'), 'utf8')
    expect(w).toMatch(/folderOffer\(accountInfo, /)
    expect(w).toMatch(/kind: 'decline'/)
  })
})
