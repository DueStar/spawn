#!/usr/bin/env node
/**
 * What went wrong in spawn since the last Claude Code session here: read <runtime dir>/issues.jsonl
 * (electron/issues.cjs), print the troubles new or seen again since the mark, then move the mark.
 * The repository's SessionStart hook runs it (.claude/settings.json), so its output opens the session:
 * Claude reports them first, finds the causes and fixes them (pushing only when told).
 *
 *   node tools/issues-digest.mjs            print and move the mark
 *   node tools/issues-digest.mjs --all      every entry, the mark left alone
 *   node tools/issues-digest.mjs --peek     print, the mark left alone
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function digest(entries, since, { max = 15 } = {}) {
  const fresh = entries.filter(e => e && e.lastAt > since).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
  if (!fresh.length) return ''
  const day = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16)
  const lines = fresh.slice(0, max).map(e => `- [${e.source}${e.where ? ` ${e.where}` : ''}] ×${e.count} (${e.firstAt > since ? 'new' : 'again'}, last ${day(e.lastAt)}, v${e.version || '?'}): ${e.text}`)
  return [
    `spawn issues since ${since ? day(since) : 'the start'} (${fresh.length} kinds; electron/issues.cjs → ${'~/.spawn/issues.jsonl'}):`,
    ...lines,
    ...(fresh.length > max ? [`… and ${fresh.length - max} more (node tools/issues-digest.mjs --all)`] : []),
    'Report these to the user first (in Korean), find the causes and propose or make fixes; push only when told.',
  ].join('\n')
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}` || process.argv[1]?.endsWith('issues-digest.mjs')) {
  const dir = process.env.SPAWN_HOME || join(homedir(), '.spawn')
  const file = join(dir, 'issues.jsonl')
  const mark = join(dir, 'issues.seen')
  const all = process.argv.includes('--all')
  const peek = all || process.argv.includes('--peek')
  let entries = []
  try { entries = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) } catch { /* none */ }
  const since = all ? 0 : existsSync(mark) ? Number(readFileSync(mark, 'utf8')) || 0 : 0
  const out = digest(entries, since, { max: all ? 1000 : 15 })
  if (out) process.stdout.write(out + '\n')
  if (!peek) { try { writeFileSync(mark, String(Date.now())) } catch { /* read-only: next time again */ } }
}
