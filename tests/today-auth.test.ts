/**
 * 대시보드 › 인증 필요 › 연결하기 (1.13.6): signed in where it is pressed. `claude -p` has no tools at all for a
 * connector that needs signing in, so a hidden live Claude Code is allowed only that connector's authenticate tool and
 * asked to call it; the address is opened in the browser; the account is checked (no model call) until connected.
 * If that fails, a session of that account is asked in words to do it (never the old /mcp tab).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { serverFor, authTool, authUrlOf, signIn } = require('../electron/mcpAuth.cjs')
const { SERVES } = require('../electron/today.cjs')
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

/** A Claude Code that draws a /mcp menu: rows, the unused ones behind a row, a detail view with Authenticate */
function fakeMenu(rows: string[], unused: string[]) {
  const typed: string[] = []
  let emit: (d: string) => void = () => {}
  const call: any = { args: null, killed: false, typed, pressed: null }
  let list: string[] = []
  let at = 0
  let mode = 'prompt'
  const draw = () => setTimeout(() => emit(mode === 'detail' ? '\x1b[2J Status: needs sign-in \x1b[1m❯ Authenticate\x1b[0m Disable Back' : `\x1b[2J${list.map((r, n) => (n === at ? '❯ ' : '  ') + r).join('\r\n')}`), 0)
  const spawnPty = (_c: string, args: string[]) => {
    call.args = args
    setTimeout(() => emit('? for shortcuts\r\n'), 0)
    return {
      onData: (f: any) => { emit = f }, onExit: () => {}, kill: () => { call.killed = true },
      write: (s: string) => {
        typed.push(s)
        if (mode === 'prompt' && s === '\r' && typed.includes('/mcp')) { mode = 'list'; list = [...rows]; at = 0; draw() }
        else if (mode === 'list' && s === '\x1b[B') { at = Math.min(at + 1, list.length - 1); draw() }
        else if (mode === 'list' && s === '\r') {
          if (list[at].startsWith('→ Show unused connectors')) { list.splice(at, 1, ...unused); draw() } else { call.pressed = list[at]; mode = 'detail'; draw() }
        } else if (mode === 'detail' && s === '\r') { call.authenticated = call.pressed; mode = 'done' }
      },
    }
  }
  return { spawnPty, call }
}

describe('signing a connector in from the board', () => {
  it('picks the section\'s connector that needs it, Google first; the tool name as Claude Code writes it', () => {
    const servers = [{ name: 'claude.ai Microsoft 365', status: 'needs-auth' }, { name: 'claude.ai Gmail', status: 'needs-auth' }, { name: 'claude.ai Slack', status: 'connected' }]
    expect(serverFor(servers, 'mail', SERVES)).toBe('claude.ai Gmail')
    expect(serverFor(servers, 'slack', SERVES)).toBe(null)
    expect(authTool('claude.ai Google Calendar')).toBe('mcp__claude_ai_Google_Calendar__authenticate')
  })

  it('reads the sign-in address from the screen, never a Claude page', () => {
    expect(authUrlOf('see https://code.claude.com/docs/x and \x1b[1mhttps://accounts.google.com/o/oauth2/auth?x=1&y=2\x1b[0m.')).toBe('https://accounts.google.com/o/oauth2/auth?x=1&y=2')
    expect(authUrlOf('nothing here')).toBe(null)
  })

  it('/mcp, walks to the connector (the unused ones opened on the way), chooses Authenticate, ends once connected', async () => {
    const { spawnPty, call } = fakeMenu(['✔ atlassian 41 tools', '⚠ claude.ai Google Calendar needs sign-in', '✔ claude.ai Slack 33 tools', '→ Show unused connectors'], ['claude.ai Box', 'claude.ai Gmail', 'claude.ai Notion'])
    let checks = 0
    const opened: string[] = []
    const r = await signIn({ spawnPty, command: 'claude', env: {}, dir: join(tmpdir(), 'mcp-auth-test'), server: 'claude.ai Gmail', openUrl: (u: string) => opened.push(u), connected: async () => ++checks >= 2, pollMs: 5, stepMs: 5, findMs: 3000, waitMs: 3000 })
    expect(r).toEqual({ ok: true })
    expect(call.authenticated).toContain('claude.ai Gmail')
    expect(call.typed).toContain('/mcp')
    // no prompt is sent (no model turn), and Claude Code opens the browser itself
    expect(call.typed.join('')).not.toMatch(/Call |authorization/)
    expect(opened).toEqual([])
    expect(call.killed).toBe(true)
  })

  it('a connector not in the menu: nofind; never connected: timeout (the terminal closed both times)', async () => {
    const a = fakeMenu(['✔ atlassian 41 tools', '✔ claude.ai Slack 33 tools'], [])
    expect(await signIn({ spawnPty: a.spawnPty, command: 'claude', env: {}, dir: join(tmpdir(), 'mcp-auth-test'), server: 'claude.ai Gmail', openUrl: () => {}, connected: async () => false, stepMs: 2, findMs: 2000 })).toEqual({ ok: false, reason: 'nofind' })
    expect(a.call.killed).toBe(true)
    const b = fakeMenu(['⚠ claude.ai Gmail needs sign-in'], [])
    expect(await signIn({ spawnPty: b.spawnPty, command: 'claude', env: {}, dir: join(tmpdir(), 'mcp-auth-test'), server: 'claude.ai Gmail', openUrl: () => {}, connected: async () => false, pollMs: 5, stepMs: 5, findMs: 3000, waitMs: 80 })).toEqual({ ok: false, reason: 'timeout' })
    expect(b.call.authenticated).toContain('claude.ai Gmail')
  })

  it('the board signs in first; on failure a session of that account is asked in words', () => {
    const board = read('src/components/TodayBoard.tsx')
    expect(board).toMatch(/bridge\?\.today\?\.auth\?\.\(account, section\)/)
    expect(board).toMatch(/new CustomEvent\('spawn:mcp-auth', \{ detail: \{ account, section, server: r\.server \?\? null \} \}\)/)
    expect(board).toMatch(/v\.needsAuth\.map\(a =>/)
    const w = read('src/Widget.tsx')
    expect(w).toMatch(/bridge\.terminals\.create\(\{ tool: 'claude', account \}\)/)
    expect(w).toMatch(/pendingCommand\.current\.set\(r\.id, ask\)/)
    expect(w).not.toMatch(/pendingCommand\.current\.set\(r\.id, '\/mcp'\)/)
    const m = read('electron/main.cjs')
    expect(m).toMatch(/ipcMain\.handle\('today:auth'/)
    expect(m).toMatch(/openUrl: \(u\) => \{ if \(\/\^https:/)
  })
})
