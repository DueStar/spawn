/**
 * 설정 › 계정 › 연동된 앱 (electron/connections.cjs): what each account has connected, read from
 * `claude mcp list` under the account's config dir and `codex mcp list --json`. Names and states only:
 * never a URL, a command or anything that could hold a secret.
 */

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { parseClaudeList, parseCodexList, listClaude, listCodex, connectionTable } = require('../electron/connections.cjs')

const SAMPLE = [
  'Checking MCP server health…',
  '',
  'claude.ai Slack: https://mcp.example/slack - ✔ Connected',
  'claude.ai Notion: https://mcp.example/notion - ! Needs authentication',
  'plugin:claude-mem:mcp-search: node -e const f=require(\'fs\'),p=require(\'path\') - - Not checked (folder not trusted; run `claude` here)',
  'figma: https://mcp.figma.example/mcp (HTTP) - ✔ Connected',
  'local-db: npx db-server --token=SECRET - ✗ Failed to connect',
  'repo-tool: node tool.js - ⏸ Pending approval',
].join('\n')

describe('parseClaudeList', () => {
  const rows = parseClaudeList(SAMPLE)
  it('one row per server, with its kind and state', () => {
    expect(rows).toEqual([
      { name: 'Slack', kind: 'connector', status: 'connected' },
      { name: 'Notion', kind: 'connector', status: 'auth' },
      { name: 'claude-mem:mcp-search', kind: 'plugin', status: 'unchecked' },
      { name: 'figma', kind: 'local', status: 'connected' },
      { name: 'local-db', kind: 'local', status: 'failed' },
      { name: 'repo-tool', kind: 'local', status: 'pending' },
    ])
  })
  it('never keeps a URL or a command (a token in a command line stays out)', () => {
    expect(JSON.stringify(rows)).not.toMatch(/https?:|SECRET|npx|node /)
  })
  it('a line it cannot read is left out; nothing configured is an empty list', () => {
    expect(parseClaudeList('No MCP servers configured. Use `claude mcp add` to add a server.')).toEqual([])
    expect(parseClaudeList('garbage line without the dash')).toEqual([])
    expect(parseClaudeList('')).toEqual([])
  })
  it('an unknown state word is "unknown", not dropped', () => {
    expect(parseClaudeList('x: https://a - ? Something new')).toEqual([{ name: 'x', kind: 'local', status: 'unknown' }])
  })
  it('Windows line ends', () => {
    expect(parseClaudeList('claude.ai Gmail: https://a - ✔ Connected\r\n')).toEqual([{ name: 'Gmail', kind: 'connector', status: 'connected' }])
  })
})

describe('parseCodexList', () => {
  it('names and whether each is on; nothing else', () => {
    const out = JSON.stringify([
      { name: 'docs', enabled: true, transport: { type: 'stdio', command: 'npx', args: ['--token', 'SECRET'] } },
      { name: 'off-one', enabled: false, transport: { type: 'streamable_http', url: 'https://x' } },
      { nope: 1 },
    ])
    const rows = parseCodexList(out)
    expect(rows).toEqual([
      { name: 'docs', kind: 'local', status: 'configured' },
      { name: 'off-one', kind: 'local', status: 'off' },
    ])
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|https?:|npx/)
  })
  it('empty or broken output: an empty list / null', () => {
    expect(parseCodexList('[]')).toEqual([])
    expect(parseCodexList('not json')).toBeNull()
  })
})

describe('listClaude / listCodex', () => {
  it('claude mcp list runs under the account\'s config dir (main: none set), and a failure is ok: false', async () => {
    const calls: { file: string; args: string[]; env: Record<string, string> }[] = []
    const run = async (file: string, args: string[], o: { env: Record<string, string> }) => { calls.push({ file, args, env: o.env }); return { code: 0, stdout: SAMPLE } }
    const extra = await listClaude({ id: 'abc12345', userDataDir: 'C:/ud', run, command: 'claude.exe', env: { PATH: 'p', CLAUDE_CONFIG_DIR: 'C:/should-go' } })
    expect(extra.ok).toBe(true)
    expect(extra.rows).toHaveLength(6)
    expect(calls[0].args).toEqual(['mcp', 'list'])
    expect(calls[0].env.CLAUDE_CONFIG_DIR?.replace(/\\/g, '/')).toBe('C:/ud/accounts/abc12345')
    await listClaude({ id: 'main', userDataDir: 'C:/ud', run, command: 'claude.exe', env: { PATH: 'p' } })
    expect(calls[1].env.CLAUDE_CONFIG_DIR).toBeUndefined()
    const bad = await listClaude({ id: 'main', userDataDir: 'C:/ud', run: async () => ({ code: -1, stdout: '' }), command: 'claude.exe', env: {} })
    expect(bad).toEqual({ ok: false, rows: [] })
  })
  it('codex: not installed (or failing) is ok: false', async () => {
    const ok = await listCodex({ run: async () => ({ code: 0, stdout: '[{"name":"a","enabled":true}]' }), env: {}, platform: 'linux' })
    expect(ok).toEqual({ ok: true, rows: [{ name: 'a', kind: 'local', status: 'configured' }] })
    expect(await listCodex({ run: async () => ({ code: 1, stdout: '' }), env: {}, platform: 'linux' })).toEqual({ ok: false, rows: [] })
  })
})

describe('connectionTable', () => {
  it('one row per app across the columns; connectors first, then by name; a missing cell is null', () => {
    const t = connectionTable([
      { id: 'main', rows: [{ name: 'Slack', kind: 'connector', status: 'connected' }, { name: 'figma', kind: 'local', status: 'connected' }] },
      { id: 'x', rows: [{ name: 'Slack', kind: 'connector', status: 'auth' }, { name: 'Notion', kind: 'connector', status: 'connected' }] },
    ])
    expect(t).toEqual([
      { name: 'Notion', kind: 'connector', cells: [null, 'connected'] },
      { name: 'Slack', kind: 'connector', cells: ['connected', 'auth'] },
      { name: 'figma', kind: 'local', cells: ['connected', null] },
    ])
  })
})

describe('listClaude: where and with what it runs', () => {
  it('in spawn\'s own data folder (never where the app started); the main account keeps a CLAUDE_CONFIG_DIR it lives in', async () => {
    const seen: { env: Record<string, string>; cwd?: string }[] = []
    const run = async (_f: string, _a: string[], o: { env: Record<string, string>; cwd?: string }) => { seen.push(o); return { code: 0, stdout: '' } }
    await listClaude({ id: 'main', userDataDir: 'C:/ud', run, command: 'claude.exe', env: { CLAUDE_CONFIG_DIR: 'D:/claude-home', CLAUDECODE: '1', SPAWN_SESSION_ID: 'x' } })
    expect(seen[0].cwd).toBe('C:/ud')
    expect(seen[0].env.CLAUDE_CONFIG_DIR).toBe('D:/claude-home')
    expect(seen[0].env.CLAUDECODE).toBeUndefined()
    expect(seen[0].env.SPAWN_SESSION_ID).toBeUndefined()
  })
})
