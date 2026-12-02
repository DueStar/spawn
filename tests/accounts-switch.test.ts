/**
 * 3단계: a session continued under another account. The terminal manager closes the tab, waits for its process, and
 * reopens the same tab id under the other account (the conversation is shared through the linked `projects`); the page
 * says what it costs first (the new account reads the conversation again, no cache) and suggests it when the session's
 * account is nearly out and another has room. Never on its own.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/i18n', async (orig) => ({
  ...(await orig<typeof import('../src/i18n')>()),
  t: (k: string, v?: Record<string, unknown>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)),
}))

const require = createRequire(import.meta.url)
const A = require('../electron/accounts.cjs')
const { createTerminalManager } = require('../electron/terminals.cjs')
const fs = require('fs')
const REPO = join(__dirname, '..')

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'spawn-acsw-')) })
afterEach(() => {
  try { for (const a of fs.readdirSync(join(root, 'accounts'))) A.removeAccountDir({ dir: join(root, 'accounts', a), userDataDir: root, fs }) } catch {}
  rmSync(root, { recursive: true, force: true })
})

function setup() {
  mkdirSync(join(root, 'home', '.claude', 'projects'), { recursive: true })
  const accounts = A.createAccountStore({ userDataDir: root, fs })
  const spawned: { args: string[]; env: Record<string, string> }[] = []
  // (kill ends the process, as a real one does: a switch waits for that before it resumes the conversation)
  const pty = {
    spawn(_f: string, args: string[], o: { env: Record<string, string> }) {
      spawned.push({ args, env: o.env })
      let exit: (e: { exitCode: number }) => void = () => {}
      return { pid: spawned.length, onData() {}, onExit(cb: (e: { exitCode: number }) => void) { exit = cb }, kill() { exit({ exitCode: 1 }) }, write() {}, resize() {} }
    },
  }
  const terms = createTerminalManager({
    repoRoot: REPO, userDataDir: root, defaultCwd: root, send: () => {}, pty, killTree: () => {}, exitGraceMs: 1,
    accounts, mainDirs: { dir: join(root, 'home', '.claude'), json: join(root, 'home', '.claude.json') },
  })
  return { accounts, spawned, terms }
}

describe('switchAccount', () => {
  it('reopens the same tab under the other account, and remembers it', async () => {
    const { accounts, spawned, terms } = setup()
    const { id } = accounts.add('개인')
    const t = terms.create({ cwd: root })
    expect(spawned[0].env).not.toHaveProperty('SPAWN_ACCOUNT_ID')
    expect(await terms.switchAccount(t.id, id, { waitMs: 10 })).toEqual({ ok: true })
    expect(spawned).toHaveLength(2)
    expect(spawned[1].env.CLAUDE_CONFIG_DIR).toBe(join(root, 'accounts', id))
    expect(spawned[1].env.SPAWN_SESSION_ID).toBe(t.id)
    expect(terms.list().filter((x: { id: string }) => x.id === t.id)).toHaveLength(1)
    expect(accounts.accountOf(t.id)).toBe(id)
  })
  it('refuses a shell, an unknown account, a tab that is gone; the same account is nothing to do', async () => {
    const { accounts, terms, spawned } = setup()
    const { id } = accounts.add('개인')
    const sh = terms.create({ cwd: root, tool: 'shell' })
    expect(await terms.switchAccount(sh.id, id, { waitMs: 10 })).toEqual({ ok: false, reason: 'not-claude' })
    const t = terms.create({ cwd: root })
    expect(await terms.switchAccount(t.id, 'zzzzzzzz', { waitMs: 10 })).toEqual({ ok: false, reason: 'unknown-account' })
    expect(await terms.switchAccount('nope', id, { waitMs: 10 })).toEqual({ ok: false, reason: 'gone' })
    const n = spawned.length
    expect(await terms.switchAccount(t.id, 'main', { waitMs: 10 })).toEqual({ ok: true })
    expect(spawned).toHaveLength(n)
  })
})

describe('what it costs, and when it is suggested', async () => {
  const { reloadCost } = await import('../src/accounts')
  it('reloadCost: the context the new account reads again, in thousands; unknown is null', () => {
    expect(reloadCost({ input: 123_456 })).toBe(123_000)
    expect(reloadCost({ input: 0, used: 20, size: 200_000 })).toBe(40_000)
    expect(reloadCost({ input: 0, used: null, size: 200_000 })).toBeNull()
    expect(reloadCost(undefined)).toBeNull()
  })
})

