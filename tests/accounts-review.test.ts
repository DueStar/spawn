/**
 * The final review's findings, each pinned: the login tab never falls back to the main account (it would overwrite the
 * main login); a switch neither ends the session nor resumes over a live process; the login tab is not a session; a
 * resumed conversation (after /clear) keeps its account and an unknown one follows the folder rule; credential and
 * org-scoped keys stay out of an extra account's .claude.json.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const A = require('../electron/accounts.cjs')
const { createTerminalManager } = require('../electron/terminals.cjs')
const fs = require('fs')
const REPO = join(__dirname, '..')
const TAB = '11111111-2222-4333-8444-555555555555'
const CONV = '66666666-7777-4888-9999-000000000000'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'spawn-acrv-')) })
afterEach(() => {
  try { for (const a of fs.readdirSync(join(root, 'accounts'))) A.removeAccountDir({ dir: join(root, 'accounts', a), userDataDir: root, fs }) } catch {}
  rmSync(root, { recursive: true, force: true })
})

/** A fake pty whose kill() ends the process (exitsOnKill), or never ends (a stuck one) */
function setup({ exitsOnKill = true, exitLater = false, ensureThrows = false, send = (() => {}) as (channel: string, list: { id: string }[]) => void } = {}) {
  mkdirSync(join(root, 'home', '.claude', 'projects'), { recursive: true })
  const accounts = A.createAccountStore({ userDataDir: root, fs })
  const spawned: { args: string[]; env: Record<string, string>; exit: (c: number) => void }[] = []
  const ended: unknown[] = []
  const pty = {
    spawn(_f: string, args: string[], o: { env: Record<string, string> }) {
      let onExit: (e: { exitCode: number }) => void = () => {}
      const p = { args, env: o.env, exit: (c: number) => onExit({ exitCode: c }) }
      spawned.push(p)
      return { pid: spawned.length, onData() {}, onExit(cb: (e: { exitCode: number }) => void) { onExit = cb }, kill() { if (exitLater) setTimeout(() => p.exit(1), 5); else if (exitsOnKill) p.exit(1) }, write() {}, resize() {} }
    },
  }
  const mainDirs = ensureThrows ? { dir: join(root, 'nope', 'x'), json: join(root, 'nope.json') } : { dir: join(root, 'home', '.claude'), json: join(root, 'home', '.claude.json') }
  const terms = createTerminalManager({
    repoRoot: REPO, userDataDir: root, defaultCwd: root, send, pty, killTree: () => {}, exitGraceMs: 1,
    onExit: (sid: string) => ended.push(sid), accounts, mainDirs,
  })
  return { accounts, spawned, ended, terms }
}

describe("1 (critical): the login tab never runs without an extra account's config dir", () => {
  it('main, an unknown id, or no account: refused, nothing spawned', () => {
    const { terms, spawned } = setup()
    for (const account of ['main', 'zzzzzzzz', undefined]) expect(() => terms.create({ cwd: root, tool: 'login', account }), String(account)).toThrow()
    expect(spawned).toHaveLength(0)
  })
  it('a folder that cannot be made ready: refused, never the main login', () => {
    const { terms, spawned, accounts } = setup({ ensureThrows: true })
    const { id } = accounts.add('개인')
    fs.writeFileSync(join(root, 'nope'), 'a file where a folder should be')
    expect(() => terms.create({ cwd: root, tool: 'login', account: id })).toThrow()
    expect(spawned).toHaveLength(0)
  })
})

describe('2: a switch does not end the session, and never resumes over a live process', () => {
  it('the old process ending during a switch posts no session end', async () => {
    const { terms, accounts, ended } = setup()
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root })
    expect(await terms.switchAccount(t.id, id, { waitMs: 50 })).toEqual({ ok: true })
    expect(ended).toEqual([])
  })
  it('the last list the page gets has the reopened session (Electron runs waiting promises inside a send)', async () => {
    const lists: string[][] = []
    // as webContents.send does: what waits on a promise runs first, then this list goes out
    const send = (channel: string, list: { id: string }[]) => {
      if (channel !== 'terminals:list') return
      ;(process as unknown as { _tickCallback(): void })._tickCallback()
      lists.push(list.map(t => t.id))
    }
    const { terms, accounts } = setup({ send, exitLater: true })
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root })
    expect(await terms.switchAccount(t.id, id, { waitMs: 1000 })).toEqual({ ok: true })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(lists.at(-1)).toEqual([t.id])
  })
  it('a process that will not end: no second process on the same conversation; said busy', async () => {
    const { terms, accounts, spawned } = setup({ exitsOnKill: false })
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root })
    expect(await terms.switchAccount(t.id, id, { waitMs: 20, killWaitMs: 20 })).toEqual({ ok: false, reason: 'busy' })
    expect(spawned).toHaveLength(1)
    // refused: still recorded under the account its process runs as
    expect(accounts.accountOf(t.sessionId)).toBe('main')
  })
})

describe('3: the login tab is not a session', () => {
  it('its exit posts no session end; a clean exit closes the tab', async () => {
    const { terms, accounts, spawned, ended } = setup()
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root, tool: 'login', account: id })
    spawned[0].exit(0)
    await new Promise(r => setTimeout(r, 30))
    expect(ended).toEqual([])
    expect(terms.list().some((x: { id: string }) => x.id === t.id)).toBe(false)
  })
  it('the widget treats it as it treats a shell (no row of its own as a Claude session)', () => {
    const w = readFileSync(join(REPO, 'src', 'Widget.tsx'), 'utf8')
    expect(w).toMatch(/terminal\?\.tool === 'login'/)
  })
})

describe('4: a resumed conversation keeps its account; an unknown one follows the rules', () => {
  it("a conversation started after /clear in an extra account's tab resumes under that account", () => {
    const { terms, accounts, spawned } = setup()
    const { id } = accounts.add('개인')
    accounts.setAccountOf(TAB, id)
    mkdirSync(join(root, 'session-links'), { recursive: true })
    writeFileSync(join(root, 'session-links', TAB), CONV)
    terms.create({ cwd: root, resume: CONV })
    expect(spawned[0].env.SPAWN_ACCOUNT_ID).toBe(id)
  })
  it('a resumed session nobody recorded: the folder rule decides, not main', () => {
    const { terms, accounts, spawned } = setup()
    const { id } = accounts.add('개인')
    accounts.setFolders([{ path: root, accountId: id }])
    terms.create({ cwd: root, resume: CONV })
    expect(spawned[0].env.SPAWN_ACCOUNT_ID).toBe(id)
  })
})

describe('5: credentials and org-scoped keys stay out of an extra account', () => {
  it('API keys, subscription, org and machine keys are never copied', () => {
    const main = { mcpServers: {}, primaryApiKey: 'k', customApiKeyResponses: { approved: ['x'] }, hasAvailableSubscription: true, subscriptionNoticeCount: 2, penguinModeOrgEnabled: true, managedSettingsNoticeSeenOrg: 'o', remoteControlMachineId: 'r', claudeCodeFirstTokenDate: 'd', theme: 'dark' }
    const got = A.mergeClaudeJson(main, null)
    for (const k of ['primaryApiKey', 'customApiKeyResponses', 'hasAvailableSubscription', 'subscriptionNoticeCount', 'penguinModeOrgEnabled', 'managedSettingsNoticeSeenOrg', 'remoteControlMachineId', 'claudeCodeFirstTokenDate']) expect(got, k).not.toHaveProperty(k)
    expect(got.theme).toBe('dark')
    expect(got).toHaveProperty('mcpServers')
  })
})
