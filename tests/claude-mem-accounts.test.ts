/**
 * electron/claudeMemAccounts.cjs — with an extra account, claude-mem's settings are filled so each session's memory is
 * written on its own account (2026-12-28: the main account's sessions paused at the extra account's limit).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { pinClaudeMemAccounts, settingsPath } = require('../electron/claudeMemAccounts.cjs')
const fs = require('fs')

let home: string
const mainDir = 'C:\\Users\\me\\.claude'
const write = (o: unknown, nl = '\n') => {
  mkdirSync(join(home, '.claude-mem'), { recursive: true })
  writeFileSync(settingsPath(home), JSON.stringify(o, null, 2).replace(/\n/g, nl) + nl)
}
const read = () => JSON.parse(readFileSync(settingsPath(home), 'utf8'))

beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'spawn-cmem-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

describe('pinClaudeMemAccounts', () => {
  it('no claude-mem: nothing made', () => {
    expect(pinClaudeMemAccounts({ fs, home, mainDir, hasExtra: true })).toBe('absent')
    expect(existsSync(join(home, '.claude-mem'))).toBe(false)
  })

  it('one account only: left as it is', () => {
    write({ CLAUDE_MEM_PROVIDER: 'claude' })
    expect(pinClaudeMemAccounts({ fs, home, mainDir, hasExtra: false })).toBe('single')
    expect(read()).toEqual({ CLAUDE_MEM_PROVIDER: 'claude' })
  })

  it('extra account, settings empty or missing: each session\'s account, the main one by default; the rest kept', () => {
    write({ CLAUDE_MEM_PROVIDER: 'claude', CLAUDE_MEM_CLAUDE_CONFIG_DIR: '  ' }, '\r\n')
    expect(pinClaudeMemAccounts({ fs, home, mainDir, hasExtra: true })).toBe('set')
    expect(read()).toEqual({ CLAUDE_MEM_PROVIDER: 'claude', CLAUDE_MEM_CLAUDE_CONFIG_DIR: mainDir, CLAUDE_MEM_OBSERVER_ACCOUNT: 'session' })
    expect(readFileSync(settingsPath(home), 'utf8')).toContain('\r\n')
    expect(existsSync(settingsPath(home) + '.spawn-tmp')).toBe(false)
  })

  it('values the user set are kept', () => {
    write({ CLAUDE_MEM_OBSERVER_ACCOUNT: 'default', CLAUDE_MEM_CLAUDE_CONFIG_DIR: 'D:\\claude' })
    expect(pinClaudeMemAccounts({ fs, home, mainDir, hasExtra: true })).toBe('kept')
    expect(read()).toEqual({ CLAUDE_MEM_OBSERVER_ACCOUNT: 'default', CLAUDE_MEM_CLAUDE_CONFIG_DIR: 'D:\\claude' })
  })

  it('a settings file it cannot read as an object is not touched', () => {
    mkdirSync(join(home, '.claude-mem'), { recursive: true })
    writeFileSync(settingsPath(home), '{ broken')
    expect(pinClaudeMemAccounts({ fs, home, mainDir, hasExtra: true })).toBe('failed')
    expect(readFileSync(settingsPath(home), 'utf8')).toBe('{ broken')
  })

  it('main.cjs fills them at start, after the account list loads', () => {
    const src = readFileSync(join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')
    expect(src).toMatch(/createAccountStore[\s\S]{0,400}pinClaudeMemAccounts\(/)
  })
})
