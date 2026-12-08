'use strict'

/**
 * codexItems.cjs — Codex CLI session-log lines (rollout JSONL) become the chat
 * view's items, in the very shapes the Claude builder makes (the @typedefs at
 * the top of chatItems.cjs: UserItem, TextItem, ToolItem, ThinkingItem,
 * NoticeItem, TurnEndItem). Pure: no IO; stateful only for pairing a tool call
 * with its output (by call_id, in either order).
 *
 * What is read (codex-cli 0.167):
 *   response_item / message        user → user item (Codex's own injected context never: codexWatch's rule),
 *                                  assistant → text item (commentary and final answer alike),
 *                                  developer / system → nothing.
 *                                  (Each message is also written as an event_msg/item_completed summary:
 *                                  that form is ignored, so a message is read once.)
 *   response_item / reasoning      → thinking item from its summary texts; an empty summary (only the
 *                                  encrypted content) gives nothing: Codex writes one per step and a row of
 *                                  "hidden thinking" each time would be noise.
 *   response_item / *call          → tool item, running until its output (paired by call_id)
 *   event_msg / task_started       → state 'working'
 *   event_msg / task_complete      → turn-end item (duration_ms) + state 'idle'
 *   event_msg / turn_aborted       → 'interrupted' notice, running tool rows become interrupted, state 'idle'
 * Anything else is ignored; a line that does not fit is skipped, never thrown.
 *
 * Tool calls. In 0.167 the model runs nearly everything through one `custom_tool_call` named `exec` whose
 * input is a JS script calling the real tools: `tools.exec_command({cmd:'…'})`, `tools.apply_patch("*** Begin
 * Patch…")`. The script is read for those calls (string literals decoded): a script with an apply_patch is an
 * Edit row (files from the patch headers), else one with exec_command is a Bash row (its cmd values), else the
 * row keeps the name `exec` with the capped script as its command. The older direct forms are read too:
 * function_call shell / exec_command / apply_patch / update_plan / MCP tools, custom_tool_call apply_patch,
 * local_shell_call.
 *
 * Failure. An exec script's output starts with a "Script completed|failed\nWall time …\nOutput:\n" part (dropped
 * from the text): "Script failed" or a "Script error:" part is a failure, and so is an output part that is the JSON
 * of an exec_command result with a non-zero exit_code. A function_call_output is a failure on a non-zero
 * metadata.exit_code, `success: false`, or a leading "Exit code: N" / "Process exited with code N".
 */

const { CAPS, relFile, toolInput, toolOutput, buildDiff } = require('./chatItems.cjs')
const { INJECTED, textOf, gameTool } = require('./codexWatch.cjs')

/** The limits for what an item may hold: the Claude builder's own */
const CODEX_CAPS = CAPS

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const cut = (s, n) => (s.length > n ? s.slice(0, n) : s)
const atOf = (ts) => { const t = typeof ts === 'string' ? Date.parse(ts) : NaN; return Number.isFinite(t) ? t : null }
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o }
const parseJson = (s) => { if (typeof s !== 'string') return undefined; try { return JSON.parse(s) } catch { return undefined } }
/** The most files an Edit row names */
const MAX_FILES = 20

/**
 * The JS string literal starting at `src[i]` (a quote: ' " or `), decoded; null when there is none.
 * Common escapes only (\n \t \r \\ \' \" \` \xHH \uHHHH \u{…}); a template's ${…} is kept as written.
 */
function readLiteral(src, i) {
  const q = src[i]
  if (q !== '"' && q !== "'" && q !== '`') return null
  let out = ''
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j]
    if (c === q) return out
    if (c !== '\\') { out += c; continue }
    const n = src[++j]
    if (n === undefined) return null
    if (n === 'n') out += '\n'
    else if (n === 't') out += '\t'
    else if (n === 'r') out += '\r'
    else if (n === '0') out += '\0'
    else if (n === 'x') { out += String.fromCharCode(parseInt(src.slice(j + 1, j + 3), 16) || 0); j += 2 }
    else if (n === 'u' && src[j + 1] === '{') { const e = src.indexOf('}', j); out += String.fromCodePoint(parseInt(src.slice(j + 2, e), 16) || 0); j = e }
    else if (n === 'u') { out += String.fromCharCode(parseInt(src.slice(j + 1, j + 5), 16) || 0); j += 4 }
    else if (n === '\n') { /* a line continuation */ }
    else out += n
  }
  return null
}

/** The decoded string literals a script passes as `key:` right after each `tools.<fn>(` (key null: the first argument) */
function scriptArgs(script, fn, key) {
  const out = []
  const re = new RegExp(`\\btools\\.${fn}\\s*\\(`, 'g')
  let m
  while ((m = re.exec(script))) {
    const from = m.index + m[0].length
    if (key === null) {
      const k = /^\s*/.exec(script.slice(from))[0].length
      const s = readLiteral(script, from + k)
      if (s !== null) out.push(s)
      continue
    }
    const win = script.slice(from, from + 4000)
    const km = new RegExp(`\\b${key}\\s*:\\s*`).exec(win)
    if (!km) continue
    const s = readLiteral(script, from + km.index + km[0].length)
    if (s !== null) out.push(s)
  }
  return out
}

/** The files a patch names (`*** Add File:` / `*** Update File:` / `*** Delete File:` / `*** Move to:`), relative to cwd */
function patchFiles(patch, cwd) {
  const files = []
  for (const m of String(patch).matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+?)\s*$|^\*\*\* Move to: (.+?)\s*$/gm)) {
    const f = cut(String(relFile(m[1] ?? m[2], cwd)).replace(/\\/g, '/'), CAPS.field)
    if (f && !files.includes(f)) files.push(f)
  }
  return files.slice(0, MAX_FILES)
}

/**
 * A diff block for a patch that only adds one file (every line is known, numbered from 1). An Update hunk of
 * apply_patch carries no line numbers (a bare `@@`), so none is made for it: nothing is invented.
 */
function patchDiff(patch, cwd) {
  const lines = String(patch).split(/\r?\n/)
  const heads = lines.filter(l => /^\*\*\* (?:Add|Update|Delete) File: /.test(l))
  if (heads.length !== 1) return undefined
  const m = /^\*\*\* Add File: (.+?)\s*$/.exec(heads[0])
  if (!m) return undefined
  const start = lines.indexOf(heads[0]) + 1
  const body = []
  for (const l of lines.slice(start)) {
    if (l.startsWith('*** ')) break
    if (!l.startsWith('+')) return undefined
    body.push(l.slice(1))
  }
  return buildDiff({ filePath: m[1], type: 'create', content: body.length ? `${body.join('\n')}\n` : '' }, { cwd }) ?? undefined
}

/** A shell call's command line: the script of `bash -lc X` / `powershell -Command X`, else the words joined */
function commandLine(command) {
  if (typeof command === 'string') return command
  if (!Array.isArray(command)) return ''
  const words = command.map(w => String(w ?? ''))
  const flag = words.length >= 2 ? words[words.length - 2] : ''
  if (/^(-lc|-c|-Command|\/c)$/i.test(flag)) return words[words.length - 1]
  return words.join(' ')
}

const bash = (commands) => ({ tool: 'Bash', input: clean({ command: cut(commands.filter(Boolean).join('\n'), CAPS.command) || undefined }) })
const edit = (patches, cwd) => {
  const files = [...new Set(patches.flatMap(p => patchFiles(p, cwd)))].slice(0, MAX_FILES)
  // (the row shows input.file, as a Claude Edit row does; every file is in files)
  return { tool: 'Edit', input: clean({ file: files[0], files: files.length ? files : undefined }), diff: patches.length === 1 ? patchDiff(patches[0], cwd) : undefined }
}
const other = (name, raw) => ({ tool: cut(String(name || 'tool'), CAPS.field), input: clean({ ...toolInput(name, {}, undefined), description: typeof raw === 'string' && raw ? cut(raw, CAPS.field) : undefined }) })

/** What a call line shows: { tool, input, diff? } */
function callOf(p, cwd) {
  if (p.type === 'local_shell_call') return bash([commandLine(p.action?.command)])
  if (p.type === 'custom_tool_call') {
    const input = typeof p.input === 'string' ? p.input : ''
    if (p.name === 'apply_patch') return edit([input], cwd)
    if (p.name === 'exec') {
      const patches = scriptArgs(input, 'apply_patch', null)
      if (patches.length) return edit(patches, cwd)
      // a patch passed by a variable: still an Edit, its files read from the headers written in the script
      // (each name ends at a real or an escaped newline, or a quote)
      if (/\btools\.apply_patch\s*\(/.test(input)) {
        const named = [...input.matchAll(/\*\*\* (?:Add|Update|Delete) File: (.+?)(?=\\n|\\r|\r|\n|["'`]|$)/g)].map(m => m[1].replace(/\\\\/g, '\\'))
        return { ...edit([named.map(f => `*** Update File: ${f}`).join('\n')], cwd), diff: undefined }
      }
      const cmds = scriptArgs(input, 'exec_command', 'cmd')
      if (cmds.length) return bash(cmds)
      return { tool: 'exec', input: clean({ command: cut(input, CAPS.command) || undefined }) }
    }
    return other(p.name, input)
  }
  // function_call
  const args = parseJson(p.arguments)
  const a = isObj(args) ? args : {}
  const name = String(p.name ?? '')
  if (name === 'apply_patch') return edit([typeof a.input === 'string' ? a.input : typeof a.patch === 'string' ? a.patch : String(p.arguments ?? '')], cwd)
  if (name === 'update_plan') {
    const plan = Array.isArray(a.plan) ? a.plan.filter(isObj) : null
    const todos = plan && plan.some(s => typeof s.status === 'string') ? { done: plan.filter(s => s.status === 'completed').length, total: plan.length } : undefined
    return { tool: 'TodoWrite', input: clean({ todos }) }
  }
  const tool = gameTool(name)
  if (tool === 'Bash') return bash([commandLine(a.cmd ?? a.command)])
  if (tool === 'WebSearch') return { tool, input: toolInput('WebSearch', { query: a.query }) }
  if (tool === 'Read') return { tool, input: toolInput('Read', { file_path: a.path ?? a.file_path }, cwd) }
  if (/^mcp__/.test(name)) return { tool: name, input: toolInput(name, a) }
  return other(name, typeof p.arguments === 'string' ? p.arguments : '')
}

const SCRIPT_HEAD = /^Script (completed|failed)\b[^\n]*(?:\n[^\n]*)*?\nOutput:\n?$/
const EXIT_LINE = /^(?:Exit code:|Process exited with code)\s*(-?\d+)/m

/**
 * A tool result written as JSON (a function_call_output's `{ output, metadata: { exit_code } }`, or an
 * exec_command result `{ exit_code, output }` a script printed): its text and whether it failed; null when the
 * value is not such a result (no exit code, no success flag).
 */
function jsonResult(v, raw) {
  const o = typeof v === 'string' ? (/^\s*\{/.test(v) ? parseJson(v) : undefined) : v
  if (!isObj(o)) return null
  const code = isObj(o.metadata) && typeof o.metadata.exit_code === 'number' ? o.metadata.exit_code : o.exit_code
  if (typeof code !== 'number' && typeof o.success !== 'boolean') return null
  const text = typeof o.output === 'string' ? o.output : typeof o.content === 'string' ? o.content : typeof raw === 'string' ? raw : ''
  return { text, error: (typeof code === 'number' && code !== 0) || o.success === false }
}

/** An output line's { text, error } (before capping) */
function outputOf(p) {
  const raw = p.output
  if (p.type === 'custom_tool_call_output' || Array.isArray(raw)) {
    const parts = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw.filter(x => isObj(x) && typeof x.text === 'string').map(x => x.text) : []
    let error = false
    const texts = []
    parts.forEach((t, i) => {
      const head = i === 0 ? SCRIPT_HEAD.exec(t) : null
      if (head) { if (head[1] === 'failed') error = true; return }
      if (/^Script error:/.test(t)) error = true
      const r = jsonResult(t)
      if (r) { if (r.error) error = true; texts.push(r.text.replace(/\r?\n$/, '')); return }
      texts.push(t.replace(/\r?\n$/, ''))
    })
    return { text: texts.filter(Boolean).join('\n'), error }
  }
  // function_call_output / local_shell_call_output: a string, maybe JSON { output, metadata: { exit_code } }
  const r = jsonResult(raw, raw)
  if (r) return r
  const text = typeof raw === 'string' ? raw : isObj(raw) && typeof raw.output === 'string' ? raw.output : ''
  const m = EXIT_LINE.exec(text.slice(0, 400))
  return { text, error: !!m && Number(m[1]) !== 0 }
}

const CALLS = new Set(['function_call', 'custom_tool_call', 'local_shell_call'])
const OUTPUTS = new Set(['function_call_output', 'custom_tool_call_output', 'local_shell_call_output'])

function createCodexItemBuilder({ cwd } = {}) {
  /** every item by id */
  const all = new Map()
  /** tool rows by call_id */
  const tools = new Map()
  /** rows a CommandExecution said failed before their output came (the output may still say completed) */
  const failed = new Set()
  const put = (item) => { all.set(item.id, item); return item }
  const copy = (item) => ({ ...item })

  function message(p, id, order, at) {
    if (p.role === 'user') {
      const text = textOf(p.content)
      const images = (Array.isArray(p.content) ? p.content : []).filter(c => isObj(c) && (c.type === 'input_image' || c.type === 'image')).length
      if (text && INJECTED.test(text)) return []
      if (!text && !images) return []
      const capped = cut(text, CAPS.text)
      return [put(clean({ id, order, at, kind: 'user', text: capped, images, truncated: capped.length < text.length ? true : undefined }))]
    }
    if (p.role === 'assistant') {
      const text = (Array.isArray(p.content) ? p.content : []).filter(c => isObj(c) && c.type === 'output_text' && typeof c.text === 'string').map(c => c.text).join('\n')
      if (!text.trim()) return []
      const capped = cut(text, CAPS.text)
      return [put(clean({ id, order, at, kind: 'text', text: capped, truncated: capped.length < text.length ? true : undefined }))]
    }
    return []
  }

  function reasoning(p, id, order, at) {
    const pick = (list, type) => (Array.isArray(list) ? list : []).filter(s => isObj(s) && typeof s.text === 'string' && (!type || s.type === type)).map(s => s.text)
    let parts = pick(p.summary)
    if (!parts.length) parts = pick(p.content, 'reasoning_text')
    const text = parts.join('\n\n').trim()
    if (!text) return []
    const capped = cut(text, CAPS.text)
    return [put(clean({ id, order, at, kind: 'thinking', text: capped, truncated: capped.length < text.length ? true : undefined }))]
  }

  function call(p, order, at) {
    const key = typeof p.call_id === 'string' && p.call_id ? p.call_id : typeof p.id === 'string' && p.id ? p.id : `line:${order}`
    const { tool, input, diff } = callOf(p, cwd)
    let item = tools.get(key)
    if (item) {
      // its output came first: the row takes the call's place and what it shows, and keeps the output's state
      Object.assign(item, clean({ order, at, tool, input, diff }))
    } else {
      // a local_shell_call is written once it is over, unless it says otherwise
      const state = p.type === 'local_shell_call' && p.status === 'completed' && !p.call_id ? 'done' : 'running'
      item = put(clean({ id: `cx:tool:${key}`, order, at, kind: 'tool', tool, input, state, diff }))
      tools.set(key, item)
    }
    return [item]
  }

  function output(p, order, at) {
    if (typeof p.call_id !== 'string' || !p.call_id) return []
    const { text, error } = outputOf(p)
    const out = toolOutput(text, null, error, null, CAPS)
    let item = tools.get(p.call_id)
    const state = error || (item && failed.has(item.id)) ? 'failed' : 'done'
    if (item) Object.assign(item, { state, output: out })
    else {
      item = put({ id: `cx:tool:${p.call_id}`, order, at, kind: 'tool', tool: null, input: {}, state, output: out })
      tools.set(p.call_id, item)
    }
    return [item]
  }

  /**
   * A command that ended non-zero is said only here when the script printed its output alone (`text(r.output)`):
   * the newest running Bash row that ran this command is failed. No call_id to pair on, so the command decides.
   */
  function commandFailed(it) {
    const bad = it.status === 'failed' || (Number.isFinite(it.exit_code) && it.exit_code !== 0)
    if (!bad) return []
    const cmds = [
      ...(Array.isArray(it.parsed_cmd) ? it.parsed_cmd.map(c => (isObj(c) && typeof c.cmd === 'string' ? c.cmd : '')) : []),
      Array.isArray(it.command) && typeof it.command[it.command.length - 1] === 'string' ? it.command[it.command.length - 1] : '',
    ].map(c => c.trim()).filter(Boolean)
    if (!cmds.length) return []
    const rows = [...tools.values()].filter(t => t.tool === 'Bash' && t.state === 'running' && typeof t.input?.command === 'string').sort((a, b) => b.order - a.order)
    const row = rows.find(t => cmds.some(c => t.input.command.includes(c)))
    if (!row) return []
    failed.add(row.id)
    return []
  }

  function line(rec, lineNo) {
    if (!isObj(rec) || !isObj(rec.payload)) return { upserts: [] }
    const p = rec.payload
    const order = Number.isFinite(lineNo) ? lineNo : all.size
    const at = atOf(rec.timestamp)
    const id = `cx:${order}`
    if (rec.type === 'response_item') {
      if (p.type === 'message') return { upserts: message(p, id, order, at) }
      if (p.type === 'reasoning') return { upserts: reasoning(p, id, order, at) }
      if (CALLS.has(p.type)) return { upserts: call(p, order, at) }
      if (OUTPUTS.has(p.type)) return { upserts: output(p, order, at) }
      return { upserts: [] }
    }
    if (rec.type === 'event_msg') {
      if (p.type === 'task_started') return { upserts: [], state: 'working' }
      if (p.type === 'task_complete') {
        let ms = Number(p.duration_ms)
        if (!Number.isFinite(ms) && Number.isFinite(p.started_at) && Number.isFinite(p.completed_at)) ms = (p.completed_at - p.started_at) * 1000
        return { upserts: [put({ id, order, at, kind: 'turn-end', durationMs: Number.isFinite(ms) && ms >= 0 ? ms : 0 })], state: 'idle' }
      }
      if (p.type === 'item_completed' && isObj(p.item) && p.item.type === 'CommandExecution') return { upserts: commandFailed(p.item) }
      if (p.type === 'turn_aborted') {
        const stopped = [...tools.values()].filter(t => t.state === 'running')
        for (const t of stopped) t.state = 'interrupted'
        return { upserts: [...stopped, put({ id, order, at, kind: 'notice', notice: 'interrupted' })], state: 'idle' }
      }
    }
    return { upserts: [] }
  }

  return {
    push(record, lineNo) {
      try {
        const r = line(record, lineNo)
        return { ...r, upserts: r.upserts.map(copy) }
      } catch {
        return { upserts: [] } // one odd line must not stop the rest
      }
    },
    items: () => [...all.values()].sort((a, b) => a.order - b.order).map(copy),
  }
}

module.exports = { createCodexItemBuilder, CODEX_CAPS }
