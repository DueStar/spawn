/**
 * electron/today.cjs — 오늘 할 일 (roadmap #4): an init-only `claude -p` run gives the exact tools and each connector's
 * state (no model call); only the read tools of the connectors a section needs are allowed, every other MCP tool is
 * denied; a second run fills spawn's fixed schema. Tool names here are the ones Claude Code 2.1.339 listed.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const T = require('../electron/today.cjs')

const SERVERS = [
  { name: 'claude.ai Slack', status: 'connected' },
  { name: 'claude.ai Atlassian Rovo', status: 'connected' },
  { name: 'claude.ai Gmail', status: 'needs-auth' },
  { name: 'claude.ai Google Calendar', status: 'needs-auth' },
  { name: 'figma', status: 'connected' },
  { name: 'plugin:claude-mem:mcp-search', status: 'connected' },
]
const TOOLS = [
  'Bash', 'Read',
  'mcp__claude_ai_Slack__slack_search_public_and_private', 'mcp__claude_ai_Slack__slack_read_thread', 'mcp__claude_ai_Slack__slack_read_channel',
  'mcp__claude_ai_Slack__slack_send_message', 'mcp__claude_ai_Slack__slack_schedule_message', 'mcp__claude_ai_Slack__slack_send_message_draft',
  'mcp__claude_ai_Slack__slack_get_file_upload_url', 'mcp__claude_ai_Slack__slack_add_reaction', 'mcp__claude_ai_Slack__slack_update_todo',
  'mcp__claude_ai_Atlassian_Rovo__searchJiraIssuesUsingJql', 'mcp__claude_ai_Atlassian_Rovo__getJiraIssue', 'mcp__claude_ai_Atlassian_Rovo__atlassianUserInfo',
  'mcp__claude_ai_Atlassian_Rovo__editJiraIssue', 'mcp__claude_ai_Atlassian_Rovo__transitionJiraIssue', 'mcp__claude_ai_Atlassian_Rovo__createJiraIssue',
  'mcp__claude_ai_Atlassian_Rovo__addCommentToJiraIssue',
  'mcp__figma__get_screenshot', 'mcp__plugin_claude-mem_mcp-search__search',
]

describe('sourcesOf', () => {
  it('each section from the connectors that serve it: connected, needs-auth, or absent', () => {
    expect(T.sourcesOf(SERVERS)).toEqual({ calendar: 'needs-auth', mail: 'needs-auth', slack: 'connected', issues: 'connected' })
    expect(T.sourcesOf([])).toEqual({ calendar: 'absent', mail: 'absent', slack: 'absent', issues: 'absent' })
    expect(T.sourcesOf([{ name: 'claude.ai Google Calendar', status: 'failed' }]).calendar).toBe('needs-auth')
    expect(T.sourcesOf('x')).toEqual({ calendar: 'absent', mail: 'absent', slack: 'absent', issues: 'absent' })
  })
})

describe('toolRules', () => {
  const { allow, deny } = T.toolRules(TOOLS, SERVERS)
  it('allows only the read tools of connected connectors a section needs', () => {
    expect(allow).toEqual([
      'mcp__claude_ai_Slack__slack_search_public_and_private', 'mcp__claude_ai_Slack__slack_read_thread', 'mcp__claude_ai_Slack__slack_read_channel',
      'mcp__claude_ai_Atlassian_Rovo__searchJiraIssuesUsingJql', 'mcp__claude_ai_Atlassian_Rovo__getJiraIssue', 'mcp__claude_ai_Atlassian_Rovo__atlassianUserInfo',
    ])
  })
  it('denies every other MCP tool by its exact name: sends, drafts, uploads, edits, and unrelated servers', () => {
    for (const n of ['slack_send_message', 'slack_schedule_message', 'slack_send_message_draft', 'slack_get_file_upload_url', 'slack_add_reaction', 'slack_update_todo']) expect(deny).toContain(`mcp__claude_ai_Slack__${n}`)
    for (const n of ['editJiraIssue', 'transitionJiraIssue', 'createJiraIssue', 'addCommentToJiraIssue']) expect(deny).toContain(`mcp__claude_ai_Atlassian_Rovo__${n}`)
    expect(deny).toContain('mcp__figma__get_screenshot')
    expect(deny).toContain('mcp__plugin_claude-mem_mcp-search__search')
    expect(deny.some((n: string) => allow.includes(n))).toBe(false)
    // built-in tools are off by --tools "", never listed here
    expect(deny).not.toContain('Bash')
  })
  it('isReadName: a read verb and no write verb, in snake or camel case', () => {
    expect(T.isReadName('slack_read_thread')).toBe(true)
    expect(T.isReadName('getJiraIssue')).toBe(true)
    expect(T.isReadName('list_events')).toBe(true)
    expect(T.isReadName('fetch')).toBe(true)
    expect(T.isReadName('create_draft')).toBe(false)
    expect(T.isReadName('slack_get_file_upload_url')).toBe(false)
    expect(T.isReadName('follow_meeting_transcript')).toBe(false)
    expect(T.isReadName('respond_to_event')).toBe(false)
    expect(T.isReadName('do_something')).toBe(false)
  })
})

describe('the two runs', () => {
  it('initArgs: stream-json, hooks off through the settings file, no prompt work asked', () => {
    const a = T.initArgs({ settingsPath: 'C:\\d\\today-init.json' })
    expect(a).toEqual(expect.arrayContaining(['-p', '--output-format', 'stream-json', '--verbose', '--settings', 'C:\\d\\today-init.json', '--tools', '']))
  })
  it('fillArgs: the model, the schema, built-in tools off, the rules file', () => {
    const a = T.fillArgs({ prompt: 'P', model: 'opus', settingsPath: 'C:\\d\\today-run.json' })
    expect(a.slice(0, 2)).toEqual(['-p', 'P'])
    expect(a).toEqual(expect.arrayContaining(['--output-format', 'json', '--model', 'opus', '--tools', '', '--settings', 'C:\\d\\today-run.json']))
    const schema = JSON.parse(a[a.indexOf('--json-schema') + 1])
    expect(schema.required).toEqual(['calendar', 'mail', 'slack', 'issues'])
  })
  it('a model not offered becomes sonnet', () => {
    const a = T.fillArgs({ prompt: 'P', model: 'gpt', settingsPath: 'x' })
    expect(a[a.indexOf('--model') + 1]).toBe('sonnet')
  })
  it('runSettings: hooks off, the allow list, the deny list', () => {
    expect(T.runSettings({ allow: ['a'], deny: ['b'] })).toEqual({ disableAllHooks: true, permissions: { allow: ['a'], deny: ['b'] } })
  })
})

describe('todayPrompt', () => {
  it('names the date and zone, asks only for the connected sections, says read only', () => {
    const p = T.todayPrompt({ date: '2026-12-08', tz: 'Asia/Seoul', lang: 'ko', sources: { calendar: 'needs-auth', mail: 'absent', slack: 'connected', issues: 'connected' } })
    expect(p).toContain('2026-12-08')
    expect(p).toContain('Asia/Seoul')
    expect(p).toMatch(/slack/i)
    expect(p).toMatch(/issues/i)
    expect(p).not.toMatch(/\bcalendar:/i)
    expect(p).toMatch(/read only|never send/i)
    expect(p).toMatch(/Korean/)
  })
})

describe('parseResult', () => {
  const out = (o: object) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.12, ...o })
  it('the structured output, capped and cleaned: 8 items a section, http(s) links only, strings cut', () => {
    const r = T.parseResult(out({ structured_output: {
      calendar: [{ time: '10:00', title: 'Standup', link: 'javascript:alert(1)' }],
      mail: [],
      slack: Array.from({ length: 12 }, (_, i) => ({ channel: '#a', from: 'b', text: 'x'.repeat(500), link: `https://s.example/${i}` })),
      issues: [{ key: 'AB-1', title: 'Fix', status: 'In Progress' }, { title: 7 }],
    } }))
    expect(r.ok).toBe(true)
    expect(r.data.calendar[0]).toEqual({ time: '10:00', title: 'Standup' })
    expect(r.data.slack).toHaveLength(8)
    expect(r.data.slack[0].text.length).toBeLessThanOrEqual(300)
    expect(r.data.slack[0].link).toBe('https://s.example/0')
    expect(r.data.issues).toEqual([{ key: 'AB-1', title: 'Fix', status: 'In Progress' }])
    expect(r.cost).toBe(0.12)
  })
  it('an error, no structured output, or not JSON: not ok', () => {
    expect(T.parseResult(out({ is_error: true, structured_output: {} })).ok).toBe(false)
    expect(T.parseResult(out({})).ok).toBe(false)
    expect(T.parseResult('nope').ok).toBe(false)
  })
})

describe('initOf', () => {
  it('reads the init event from stream-json lines; null when there is none', () => {
    const lines = [JSON.stringify({ type: 'system', subtype: 'hook_started' }), JSON.stringify({ type: 'system', subtype: 'init', tools: ['a'], mcp_servers: [{ name: 'x', status: 'connected' }] })]
    expect(T.initOf(lines[1])).toEqual({ tools: ['a'], servers: [{ name: 'x', status: 'connected' }] })
    expect(T.initOf(lines[0])).toBeNull()
    expect(T.initOf('{')).toBeNull()
  })
})

describe('runToday (a fake claude)', () => {
  const { EventEmitter } = require('node:events')
  const INIT = JSON.stringify({ type: 'system', subtype: 'init', tools: TOOLS, mcp_servers: SERVERS })
  const RESULT = JSON.stringify({ type: 'result', is_error: false, total_cost_usd: 0.1, structured_output: { calendar: [], mail: [], slack: [{ text: 'review my PR', from: 'kim' }], issues: [] } })
  function fake(script: (args: string[]) => { lines: string[]; code?: number }) {
    const calls: { args: string[]; killed: boolean; stdio: unknown }[] = []
    const spawn = (_f: string, args: string[], opts: any) => {
      const p: any = new EventEmitter()
      p.stdout = new EventEmitter(); p.stderr = new EventEmitter()
      const call = { args, killed: false, stdio: opts.stdio }
      calls.push(call)
      p.kill = () => { call.killed = true; setTimeout(() => p.emit('close', null), 0) }
      const { lines, code = 0 } = script(args)
      setTimeout(() => { for (const l of lines) { if (call.killed) return; p.stdout.emit('data', l + '\n') } if (!call.killed) p.emit('close', code) }, 0)
      return p
    }
    const files: Record<string, any> = {}
    return { calls, files, spawn, writeJson: async (f: string, v: any) => { files[f] = v } }
  }
  const base = { command: 'claude.exe', env: {}, cwd: 'C:\\data', model: 'opus', lang: 'ko', date: '2026-12-08', tz: 'Asia/Seoul' }

  it('stops the init run at its init event, then fills with only the read tools allowed', async () => {
    const f = fake(args => (args.includes('stream-json') ? { lines: [JSON.stringify({ type: 'system', subtype: 'hook_started' }), INIT, JSON.stringify({ type: 'assistant' })] } : { lines: [RESULT] }))
    const r = await T.runToday({ ...base, spawn: f.spawn, writeJson: f.writeJson })
    expect(r.ok).toBe(true)
    expect(r.data.slack).toEqual([{ from: 'kim', text: 'review my PR' }])
    expect(r.sources).toEqual({ calendar: 'needs-auth', mail: 'needs-auth', slack: 'connected', issues: 'connected' })
    expect(f.calls[0].killed).toBe(true)
    expect(f.calls[0].stdio).toEqual(['ignore', 'pipe', 'pipe'])
    expect(f.calls[1].args).toContain('opus')
    const rules = f.files[require('node:path').join(base.cwd, 'today-run.json')]
    expect(rules.disableAllHooks).toBe(true)
    expect(rules.permissions.allow).not.toContain('mcp__claude_ai_Slack__slack_send_message')
    expect(rules.permissions.deny).toContain('mcp__claude_ai_Slack__slack_send_message')
  })
  it('no usable connector: no fill run (no usage spent)', async () => {
    const f = fake(() => ({ lines: [JSON.stringify({ type: 'system', subtype: 'init', tools: [], mcp_servers: [{ name: 'claude.ai Gmail', status: 'needs-auth' }] })] }))
    const r = await T.runToday({ ...base, spawn: f.spawn, writeJson: f.writeJson })
    expect(r).toEqual({ ok: false, reason: 'none', sources: { calendar: 'absent', mail: 'needs-auth', slack: 'absent', issues: 'absent' } })
    expect(f.calls).toHaveLength(1)
  })
  it('no init event (not installed, logged out): init', async () => {
    const f = fake(() => ({ lines: ['Invalid API key'], code: 1 }))
    expect((await T.runToday({ ...base, spawn: f.spawn, writeJson: f.writeJson })).reason).toBe('init')
  })
  it('a fill that fails: fill', async () => {
    const f = fake(args => (args.includes('stream-json') ? { lines: [INIT] } : { lines: [JSON.stringify({ type: 'result', is_error: true })], code: 1 }))
    expect((await T.runToday({ ...base, spawn: f.spawn, writeJson: f.writeJson })).reason).toBe('fill')
  })
})

describe('fewer tools, less usage (the first real run allowed 70)', () => {
  it('one server per vendor (claude.ai first), and no tool families no section reads', () => {
    const servers = [{ name: 'atlassian', status: 'connected' }, { name: 'claude.ai Atlassian Rovo', status: 'connected' }, { name: 'claude.ai Slack', status: 'connected' }]
    const tools = [
      'mcp__atlassian__searchJiraIssuesUsingJql', 'mcp__claude_ai_Atlassian_Rovo__searchJiraIssuesUsingJql', 'mcp__claude_ai_Atlassian_Rovo__getConfluencePage',
      'mcp__claude_ai_Atlassian_Rovo__getCompassComponents', 'mcp__claude_ai_Atlassian_Rovo__getTeamworkGraphContext', 'mcp__claude_ai_Atlassian_Rovo__atlassianUserInfo',
      'mcp__claude_ai_Slack__slack_search_emojis', 'mcp__claude_ai_Slack__slack_read_canvas', 'mcp__claude_ai_Slack__slack_read_file', 'mcp__claude_ai_Slack__slack_get_reactions',
      'mcp__claude_ai_Slack__slack_read_thread',
    ]
    const { allow, deny } = T.toolRules(tools, servers)
    expect(allow).toEqual(['mcp__claude_ai_Atlassian_Rovo__searchJiraIssuesUsingJql', 'mcp__claude_ai_Atlassian_Rovo__atlassianUserInfo', 'mcp__claude_ai_Slack__slack_read_thread'])
    expect(deny).toContain('mcp__atlassian__searchJiraIssuesUsingJql')
  })
})
