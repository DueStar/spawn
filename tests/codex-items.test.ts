/**
 * electron/codexItems.cjs — Codex CLI rollout lines become the chat view's items
 * (the Claude builder's shapes). Fixtures are hand-written in the shapes codex-cli
 * 0.167 writes (no real logs).
 */

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createCodexItemBuilder, CODEX_CAPS } = require('../electron/codexItems.cjs')
const { CAPS } = require('../electron/chatItems.cjs')

const CWD = 'C:\\proj'
const TS = '2026-12-01T10:00:00.000Z'
const ri = (payload: object, timestamp = TS) => ({ timestamp, type: 'response_item', payload })
const ev = (type: string, extra: object = {}) => ({ timestamp: TS, type: 'event_msg', payload: { type, ...extra } })
const userMsg = (...texts: string[]) => ri({ type: 'message', id: 'msg_u', role: 'user', content: texts.map(text => ({ type: 'input_text', text })) })
const asstMsg = (text: string, phase = 'final_answer') => ri({ type: 'message', id: 'msg_a', role: 'assistant', status: 'completed', phase, content: [{ type: 'output_text', text, annotations: [] }] })
const execCall = (callId: string, input: string) => ri({ type: 'custom_tool_call', id: 'ctc_1', status: 'completed', call_id: callId, name: 'exec', input })
const execOut = (callId: string, ...texts: string[]) => ri({ type: 'custom_tool_call_output', id: 'ctco_1', call_id: callId, output: texts.map(text => ({ type: 'input_text', text })) })
const HEAD_OK = 'Script completed\nWall time 0.2 seconds\nOutput:\n'
const HEAD_FAIL = 'Script failed\nWall time 0.1 seconds\nOutput:\n'

function feed(lines: unknown[]) {
  const b = createCodexItemBuilder({ cwd: CWD })
  const results = lines.map((l, i) => b.push(l, i))
  return { b, results, items: b.items() }
}

describe('createCodexItemBuilder', () => {
  it('exports the Claude builder caps', () => {
    expect(CODEX_CAPS).toBe(CAPS)
  })

  it('reads a message once: the item_completed summary is ignored', () => {
    const { items } = feed([
      ev('item_completed', { item: { type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'hello there' }] } }),
      userMsg('hello there'),
      ev('item_completed', { item: { type: 'AgentMessage', id: 'a1', content: [{ type: 'Text', text: 'hi' }], phase: 'final_answer' } }),
      asstMsg('hi'),
    ])
    expect(items).toEqual([
      { id: 'cx:1', order: 1, at: Date.parse(TS), kind: 'user', text: 'hello there', images: 0 },
      { id: 'cx:3', order: 3, at: Date.parse(TS), kind: 'text', text: 'hi' },
    ])
  })

  it('never shows injected context or developer messages', () => {
    const { items } = feed([
      ri({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: '<permissions instructions>x' }] }),
      userMsg('<environment_context>\n  <cwd>C:\\proj</cwd>\n</environment_context>'),
      userMsg('# AGENTS.md instructions for C:\\proj\n\nbe nice'),
      ri({ type: 'message', role: 'system', content: [{ type: 'input_text', text: 'sys' }] }),
      userMsg('real prompt'),
    ])
    expect(items.map((i: any) => [i.kind, i.text])).toEqual([['user', 'real prompt']])
  })

  it('counts pictures in a user message', () => {
    const { items } = feed([ri({ type: 'message', role: 'user', content: [{ type: 'input_image', image_url: 'data:x' }, { type: 'input_text', text: 'look' }] })])
    expect(items[0]).toMatchObject({ kind: 'user', text: 'look', images: 1 })
  })

  it('shows commentary and final answers as text', () => {
    const { items } = feed([asstMsg('working on it', 'commentary'), asstMsg('done')])
    expect(items.map((i: any) => i.text)).toEqual(['working on it', 'done'])
  })

  it('thinking from a reasoning summary; an encrypted-only one gives nothing', () => {
    const { items } = feed([
      ri({ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'gAAA' }),
      ri({ type: 'reasoning', id: 'rs_2', summary: [{ type: 'summary_text', text: '**Applying file patch**' }], encrypted_content: 'gAAA' }),
    ])
    expect(items).toEqual([{ id: 'cx:1', order: 1, at: Date.parse(TS), kind: 'thinking', text: '**Applying file patch**' }])
  })

  it('an exec script running exec_command is a Bash row, done by its output (call first)', () => {
    const { results, items } = feed([
      execCall('call_a', 'const r = await tools.exec_command({cmd:"echo hi",shell:"powershell",workdir:"C:\\\\proj"});\ntext(r.output);\n'),
      execOut('call_a', HEAD_OK, 'hi\r\n'),
    ])
    expect(results[0].upserts[0]).toMatchObject({ id: 'cx:tool:call_a', kind: 'tool', tool: 'Bash', input: { command: 'echo hi' }, state: 'running' })
    expect(results[1].upserts[0]).toMatchObject({ id: 'cx:tool:call_a', state: 'done' })
    expect(items).toHaveLength(1)
    expect(items[0]).toEqual({ id: 'cx:tool:call_a', order: 0, at: Date.parse(TS), kind: 'tool', tool: 'Bash', input: { command: 'echo hi' }, state: 'done', output: { text: 'hi', lines: 1, truncated: false, error: false } })
  })

  it('pairs an output that comes before its call: one row, in the call\'s place', () => {
    const b = createCodexItemBuilder({ cwd: CWD })
    const first = b.push(execOut('call_b', HEAD_OK, 'ok'), 5)
    expect(first.upserts[0]).toMatchObject({ id: 'cx:tool:call_b', tool: null, state: 'done', order: 5 })
    const second = b.push(execCall('call_b', "await tools.exec_command({cmd:'ls -la'})"), 2)
    expect(second.upserts[0]).toMatchObject({ id: 'cx:tool:call_b', tool: 'Bash', input: { command: 'ls -la' }, state: 'done', order: 2 })
    expect(b.items()).toHaveLength(1)
  })

  it('a failed script or a non-zero exit code fails the row', () => {
    const { items } = feed([
      execCall('c1', "const r = await tools.exec_command({cmd:'cmd /c \"echo oops & exit 3\"', shell:'powershell'});\ntext(JSON.stringify(r));\n"),
      execOut('c1', HEAD_OK, JSON.stringify({ chunk_id: 'x', wall_time_seconds: 0.3, exit_code: 1, output: 'oops \r\n' })),
      execCall('c2', 'await tools.exec_command({cmd:"nope"})'),
      execOut('c2', HEAD_FAIL, 'Script error:\nexec_command failed: rejected'),
      ri({ type: 'function_call', name: 'shell', call_id: 'c3', arguments: JSON.stringify({ command: ['bash', '-lc', 'false'] }) }),
      ri({ type: 'function_call_output', call_id: 'c3', output: JSON.stringify({ output: '', metadata: { exit_code: 1, duration_seconds: 0.1 } }) }),
      ri({ type: 'function_call', name: 'exec_command', call_id: 'c4', arguments: JSON.stringify({ cmd: 'true' }) }),
      ri({ type: 'function_call_output', call_id: 'c4', output: 'Process exited with code 0\nOutput:\n' }),
    ])
    expect(items.map((i: any) => [i.input.command, i.state])).toEqual([['cmd /c "echo oops & exit 3"', 'failed'], ['nope', 'failed'], ['false', 'failed'], ['true', 'done']])
    expect(items[0].output).toEqual({ text: 'oops ', lines: 1, truncated: false, error: true })
  })

  it('apply_patch inside an exec script is an Edit row naming its files; an added file has a diff', () => {
    const { items } = feed([
      execCall('p1', 'const p = await tools.apply_patch("*** Begin Patch\\n*** Add File: note.txt\\n+alpha\\n+beta\\n*** End Patch");\ntext(p);\n'),
      execCall('p2', 'await tools.apply_patch("*** Begin Patch\\n*** Update File: C:\\\\proj\\\\src\\\\a.ts\\n@@\\n-x\\n+y\\n*** Delete File: old.txt\\n*** End Patch")'),
      ri({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'p3', input: '*** Begin Patch\n*** Update File: b.ts\n@@\n-1\n+2\n*** End Patch' }),
    ])
    expect(items[0]).toMatchObject({ tool: 'Edit', input: { file: 'note.txt', files: ['note.txt'] }, state: 'running' })
    expect(items[0].diff).toMatchObject({ file: 'note.txt', kind: 'create', added: 2, removed: 0, hunks: [{ oldStart: 0, newStart: 1, lines: [{ t: '+', old: null, new: 1, text: 'alpha' }, { t: '+', old: null, new: 2, text: 'beta' }] }] })
    expect(items[1]).toMatchObject({ tool: 'Edit', input: { file: 'src/a.ts', files: ['src/a.ts', 'old.txt'] } })
    expect(items[1].diff).toBeUndefined() // an update hunk has no line numbers: nothing invented
    expect(items[2]).toMatchObject({ tool: 'Edit', input: { files: ['b.ts'] } })
  })

  it('a patch passed by a variable is still an Edit row with its files', () => {
    const { items } = feed([execCall('v1', 'const patch = "*** Begin Patch\\n*** Update File: src\\\\x.ts\\n@@\\n-a\\n+b\\n*** End Patch";\nawait tools.apply_patch(patch);\n')])
    expect(items[0]).toMatchObject({ tool: 'Edit', input: { file: 'src/x.ts', files: ['src/x.ts'] } })
    expect(items[0].diff).toBeUndefined()
  })

  it('a direct apply_patch whose JSON output carries a non-zero exit code fails', () => {
    const { items } = feed([
      ri({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'd1', input: '*** Begin Patch\n*** Update File: b.ts\n@@\n-1\n+2\n*** End Patch' }),
      ri({ type: 'custom_tool_call_output', call_id: 'd1', output: JSON.stringify({ output: 'patch rejected', metadata: { exit_code: 1, duration_seconds: 0 } }) }),
      ri({ type: 'function_call', name: 'apply_patch', call_id: 'd2', arguments: JSON.stringify({ input: '*** Begin Patch\n*** Add File: c.ts\n+x\n*** End Patch' }) }),
      ri({ type: 'function_call_output', call_id: 'd2', output: JSON.stringify({ output: 'Success. Updated the following files:\nA c.ts\n', metadata: { exit_code: 0 } }) }),
    ])
    expect(items[0]).toMatchObject({ tool: 'Edit', state: 'failed', output: { text: 'patch rejected', error: true } })
    expect(items[1]).toMatchObject({ tool: 'Edit', input: { files: ['c.ts'] }, state: 'done' })
    expect(items[1].diff).toMatchObject({ kind: 'create', added: 1 })
  })

  it('update_plan counts its steps; other tools keep their names', () => {
    const { items } = feed([
      ri({ type: 'function_call', name: 'update_plan', call_id: 'u1', arguments: JSON.stringify({ plan: [{ step: 'a', status: 'completed' }, { step: 'b', status: 'in_progress' }, { step: 'c', status: 'pending' }] }) }),
      ri({ type: 'local_shell_call', call_id: 'l1', status: 'in_progress', action: { type: 'exec', command: ['bash', '-lc', 'pwd'] } }),
      ri({ type: 'function_call', name: 'mcp__docs__search', call_id: 'm1', arguments: '{"q":"x"}' }),
      execCall('e1', 'text(ALL_TOOLS.length)'),
    ])
    expect(items.map((i: any) => [i.tool, i.input])).toEqual([
      ['TodoWrite', { todos: { done: 1, total: 3 } }],
      ['Bash', { command: 'pwd' }],
      ['mcp__docs__search', { server: 'docs', mcpTool: 'search' }],
      ['exec', { command: 'text(ALL_TOOLS.length)' }],
    ])
  })

  it('task_started is working; task_complete ends the turn with its duration', () => {
    const { results, items } = feed([ev('task_started', { turn_id: 't1' }), asstMsg('ok'), ev('task_complete', { turn_id: 't1', last_agent_message: 'ok', duration_ms: 6262 })])
    expect(results[0]).toEqual({ upserts: [], state: 'working' })
    expect(results[2].state).toBe('idle')
    expect(items[1]).toEqual({ id: 'cx:2', order: 2, at: Date.parse(TS), kind: 'turn-end', durationMs: 6262 })
  })

  it('an abort marks running rows interrupted and says so', () => {
    const { results, items } = feed([
      execCall('a1', 'await tools.exec_command({cmd:"sleep 100"})'),
      execCall('a2', 'await tools.exec_command({cmd:"echo fine"})'),
      execOut('a2', HEAD_OK, 'fine'),
      ev('turn_aborted', { turn_id: 't1', reason: 'interrupted' }),
    ])
    expect(results[3].state).toBe('idle')
    expect(results[3].upserts.map((i: any) => [i.id, i.kind, i.state ?? i.notice])).toEqual([['cx:tool:a1', 'tool', 'interrupted'], ['cx:3', 'notice', 'interrupted']])
    expect(items.map((i: any) => i.state ?? i.notice)).toEqual(['interrupted', 'done', 'interrupted'])
  })

  it('caps a long output', () => {
    const long = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n')
    const { items } = feed([execCall('c', 'await tools.exec_command({cmd:"seq 500"})'), execOut('c', HEAD_OK, long)])
    expect(items[0].output.lines).toBe(500)
    expect(items[0].output.truncated).toBe(true)
    expect(items[0].output.text.split('\n')).toHaveLength(CAPS.outputLines)
  })

  it('ignores malformed and unknown lines without throwing', () => {
    const b = createCodexItemBuilder({ cwd: CWD })
    for (const bad of [null, 'text', 5, { type: 'response_item', payload: 5 }, { type: 'response_item' }, { type: 'event_msg', payload: { type: 'token_count', info: null } },
      { type: 'world_state', payload: { full: true } }, { type: 'response_item', payload: { type: 'message', role: 'user', content: 'not an array' } },
      { type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'x', arguments: '{not json' } },
      { type: 'response_item', payload: { type: 'custom_tool_call_output', output: [] } }]) {
      expect(() => b.push(bad, 0)).not.toThrow()
    }
    const r = b.push(userMsg('after'), 20)
    expect(r.upserts[0]).toMatchObject({ kind: 'user', text: 'after' })
  })
})

describe('a failed command the script did not print (item_completed CommandExecution)', () => {
  const cmdDone = (cmd: string, status: string, exit_code: number | null) => ev('item_completed', { item: { type: 'CommandExecution', id: 'exec-1', command: ['powershell.exe', '-Command', cmd], parsed_cmd: [{ type: 'unknown', cmd }], status, exit_code } })
  it('marks the Bash row running that command failed, even when its output then says completed', () => {
    const { items } = feed([
      execCall('c1', 'const r = await tools.exec_command({cmd:"echo ok"}); text(r.output)'),
      execOut('c1', HEAD_OK + 'ok'),
      execCall('c2', 'const r = await tools.exec_command({cmd:"cmd /c exit 3"}); text(r.output)'),
      cmdDone('cmd /c exit 3', 'failed', 3),
      execOut('c2', HEAD_OK),
    ])
    const rows = items.filter((i: any) => i.kind === 'tool')
    expect(rows.map((r: any) => r.state)).toEqual(['done', 'failed'])
  })
  it('a command that succeeded, or one no row ran, changes nothing', () => {
    const { items } = feed([
      execCall('c1', 'const r = await tools.exec_command({cmd:"echo ok"}); text(r.output)'),
      cmdDone('echo ok', 'completed', 0),
      cmdDone('something else', 'failed', 1),
      execOut('c1', HEAD_OK + 'ok'),
    ])
    expect(items.filter((i: any) => i.kind === 'tool').map((r: any) => r.state)).toEqual(['done'])
  })
})
