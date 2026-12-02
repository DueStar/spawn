/**
 * electron/accounts.cjs — an extra account's Claude Code config dir: its own login, everything else the main one's.
 * Real temp folders and real links (a junction on Windows): the shared folders point at the main dir, the settings files
 * are copied one way, .claude.json comes over without anything that says who is logged in, and removing an account
 * unlinks before it deletes, so the main dir's conversations stay.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const A = require('../electron/accounts.cjs')
const fs = require('fs')

let root: string, userData: string, mainDir: string, mainJson: string
const snapshot = (dir: string): string[] => readdirSync(dir, { recursive: true } as any).map(String).sort()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'spawn-acct-'))
  userData = join(root, 'userData')
  mainDir = join(root, 'home', '.claude')
  mainJson = join(root, 'home', '.claude.json')
  mkdirSync(join(mainDir, 'projects', 'p'), { recursive: true })
  writeFileSync(join(mainDir, 'projects', 'p', 'x.jsonl'), '{"a":1}\n')
  mkdirSync(join(mainDir, 'plugins'), { recursive: true })
  writeFileSync(join(mainDir, 'settings.json'), '{"hooks":{}}')
  writeFileSync(join(mainDir, 'CLAUDE.md'), '# me')
  writeFileSync(mainJson, JSON.stringify({
    mcpServers: { figma: { url: 'u' } }, projects: { 'C:/w': { hasTrustDialogAccepted: true, allowedTools: ['Bash'] } },
    oauthAccount: { emailAddress: 'boss@company.test' }, userID: 'main-user', machineID: 'm',
    cachedGrowthBookFeatures: { x: 1 }, modelAccessCache: {}, metricsStatusCacheByPrincipal: {},
    theme: 'dark', hasCompletedOnboarding: true,
  }))
})
afterEach(() => {
  // (unlink first: rmSync on a junction would follow it into the main dir on some Node versions)
  try { const d = join(userData, 'accounts'); if (existsSync(d)) for (const a of readdirSync(d)) A.removeAccountDir({ dir: join(d, a), userDataDir: userData, fs }) } catch {}
  rmSync(root, { recursive: true, force: true })
})

const make = (id = 'a1') => {
  const dir = A.accountDir(userData, id)
  A.ensureAccountDir({ dir, mainDir, mainJson, fs })
  return dir
}

describe('accountDir', () => {
  it('is <userData>/accounts/<id>', () => {
    expect(A.accountDir(userData, 'a1')).toBe(join(userData, 'accounts', 'a1'))
  })
})

describe('ensureAccountDir: the shared folders are the main dir\'s', () => {
  it('projects is a link to the main projects; a file written through it lands in the main dir', () => {
    const dir = make()
    expect(realpathSync(join(dir, 'projects'))).toBe(realpathSync(join(mainDir, 'projects')))
    writeFileSync(join(dir, 'projects', 'p', 'y.jsonl'), 'z')
    expect(existsSync(join(mainDir, 'projects', 'p', 'y.jsonl'))).toBe(true)
  })
  it('every shared folder is linked, made in the main dir first when it was not there', () => {
    const dir = make()
    for (const name of A.SHARED_DIRS) {
      expect(existsSync(join(mainDir, name)), name).toBe(true)
      expect(realpathSync(join(dir, name)), name).toBe(realpathSync(join(mainDir, name)))
    }
  })
  it('running it again changes nothing and throws nothing', () => {
    const dir = make()
    const before = readdirSync(dir).sort()
    A.ensureAccountDir({ dir, mainDir, mainJson, fs })
    expect(readdirSync(dir).sort()).toEqual(before)
  })
})

describe('syncAccountDir: the settings files copied one way', () => {
  it('copies the files the main dir has, and leaves the ones it lacks', () => {
    const dir = make()
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"hooks":{}}')
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe('# me')
    expect(existsSync(join(dir, 'keybindings.json'))).toBe(false)
  })
  it('only a newer main file overwrites the account\'s', () => {
    const dir = make()
    writeFileSync(join(dir, 'settings.json'), '{"mine":1}')
    const future = Date.now() / 1000 + 100
    utimesSync(join(dir, 'settings.json'), future, future)
    A.syncAccountDir({ dir, mainDir, mainJson, fs })
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"mine":1}')
    const later = future + 100
    writeFileSync(join(mainDir, 'settings.json'), '{"new":1}')
    utimesSync(join(mainDir, 'settings.json'), later, later)
    A.syncAccountDir({ dir, mainDir, mainJson, fs })
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"new":1}')
  })
  it('the account\'s .claude.json gets the MCP servers and folder trust, never who is logged in', () => {
    const dir = make()
    const got = JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8'))
    expect(got.mcpServers).toEqual({ figma: { url: 'u' } })
    expect(got.projects['C:/w'].hasTrustDialogAccepted).toBe(true)
    expect(got.hasCompletedOnboarding).toBe(true)
    for (const k of ['oauthAccount', 'userID', 'machineID', 'cachedGrowthBookFeatures', 'modelAccessCache', 'metricsStatusCacheByPrincipal']) expect(got, k).not.toHaveProperty(k)
    expect(JSON.stringify(got)).not.toContain('boss@company.test')
  })
})

describe('mergeClaudeJson', () => {
  const main = {
    mcpServers: { a: 1 }, projects: { p: { hasTrustDialogAccepted: true } }, oauthAccount: { x: 1 }, userID: 'u', machineID: 'm',
    cachedGrowthBookFeatures: {}, modelAccessCache: {}, metricsStatusCacheByPrincipal: {}, theme: 'dark', hasCompletedOnboarding: true,
  }
  it('the main one\'s settings over the account\'s, the account\'s own identity kept', () => {
    const got = A.mergeClaudeJson(main, { oauthAccount: { mine: 1 }, userID: 'acct', theme: 'light' })
    expect(got.mcpServers).toEqual({ a: 1 })
    expect(got.projects).toEqual({ p: { hasTrustDialogAccepted: true } })
    expect(got.theme).toBe('dark')
    expect(got.hasCompletedOnboarding).toBe(true)
    expect(got.oauthAccount).toEqual({ mine: 1 })
    expect(got.userID).toBe('acct')
    for (const k of ['cachedGrowthBookFeatures', 'modelAccessCache', 'metricsStatusCacheByPrincipal', 'machineID']) expect(got, k).not.toHaveProperty(k)
  })
  it('a first account (none yet) carries no identity key at all', () => {
    const got = A.mergeClaudeJson(main, null)
    for (const k of Object.keys(got)) expect(A.IDENTITY_KEY(k), k).toBe(false)
  })
  it('IDENTITY_KEY', () => {
    for (const k of ['oauthAccount', 'userID', 'machineID', 'metricsStatusCacheByPrincipal', 'modelAccessCache', 'cachedExperimentData', 'groveConfigCache']) expect(A.IDENTITY_KEY(k), k).toBe(true)
    for (const k of ['mcpServers', 'projects', 'theme', 'hasCompletedOnboarding']) expect(A.IDENTITY_KEY(k), k).toBe(false)
  })
})

describe('removeAccountDir', () => {
  it('unlinks the shared folders first: the main dir\'s conversations are still there after', () => {
    const dir = make()
    const r = A.removeAccountDir({ dir, userDataDir: userData, fs })
    expect(r).toEqual({ ok: true })
    expect(existsSync(dir)).toBe(false)
    expect(readFileSync(join(mainDir, 'projects', 'p', 'x.jsonl'), 'utf8')).toBe('{"a":1}\n')
    for (const name of A.SHARED_DIRS) expect(statSync(join(mainDir, name)).isDirectory(), name).toBe(true)
  })
  it('a path outside <userData>/accounts is refused and nothing is touched', () => {
    expect(A.removeAccountDir({ dir: mainDir, userDataDir: userData, fs })).toEqual({ ok: false, reason: 'outside' })
    expect(A.removeAccountDir({ dir: join(userData, 'accounts'), userDataDir: userData, fs })).toEqual({ ok: false, reason: 'outside' })
    expect(A.removeAccountDir({ dir: join(userData, 'accounts', '..', 'x'), userDataDir: userData, fs })).toEqual({ ok: false, reason: 'outside' })
    expect(existsSync(join(mainDir, 'projects', 'p', 'x.jsonl'))).toBe(true)
  })
})

describe('the main dir is only read', () => {
  it('making, syncing and removing an account leave the main dir\'s files and .claude.json as they were', () => {
    const before = snapshot(mainDir).filter(n => !A.SHARED_DIRS.includes(n.split(/[\\/]/)[0]) || n.startsWith('projects'))
    const json = readFileSync(mainJson, 'utf8')
    const dir = make()
    A.syncAccountDir({ dir, mainDir, mainJson, fs })
    A.removeAccountDir({ dir, userDataDir: userData, fs })
    expect(readFileSync(mainJson, 'utf8')).toBe(json)
    expect(snapshot(mainDir).filter(n => !A.SHARED_DIRS.includes(n.split(/[\\/]/)[0]) || n.startsWith('projects'))).toEqual(before)
    expect(lstatSync(join(mainDir, 'projects')).isSymbolicLink()).toBe(false)
  })
})

describe('where the main account lives', () => {
  it('CLAUDE_CONFIG_DIR when set, else ~/.claude and ~/.claude.json', () => {
    expect(A.mainClaudeDir({ CLAUDE_CONFIG_DIR: 'D:\\c' }, 'H')).toBe('D:\\c')
    expect(A.mainClaudeDir({}, 'H')).toBe(join('H', '.claude'))
    expect(A.mainClaudeJson({ CLAUDE_CONFIG_DIR: 'D:\\c' }, 'H')).toBe(join('D:\\c', '.claude.json'))
    expect(A.mainClaudeJson({}, 'H')).toBe(join('H', '.claude.json'))
  })
})
