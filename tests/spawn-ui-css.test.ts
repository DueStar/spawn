/**
 * Plan 5a, Task 5: spawn-ui's component CSS is loaded, and it can never restyle spawn by itself.
 *
 * Every rule in @spawn-ui/react's styles.css is scoped to its own `sp-` classes, except the few it shares
 * with spawn (the tokens, the text steps, the tier colours, the tier dot). Those must say exactly what
 * spawn 1.10.14 said (tests/fixtures/tokens-1.10.14.css): if a later spawn-ui changes one, this fails
 * before spawn's screen does. Its keyframes are all `sp-` too. And each page loads it before spawn's own
 * CSS, so where the two meet, spawn's rule comes last.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..')
const resolve = (spec: string) => createRequire(join(ROOT, 'package.json')).resolve(spec)

/** A selector list split at its top-level commas (not the ones inside :where() or :not()) */
function splitTop(list: string): string[] {
  const out: string[] = []; let depth = 0; let cur = ''
  for (const ch of list) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && !depth) { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean)
}

type Rule = { sel: string; decls: Record<string, string>; at: string[] }

/** Rules with the at-rules they sit in; keyframes' insides are not rules (their names are returned apart) */
export function parse(text: string): { rules: Rule[]; keyframes: string[] } {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  const keyframes: string[] = []
  const at: string[] = []
  let buf = ''
  let skip = 0 // depth inside a @keyframes block
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') {
      const pre = buf.trim(); buf = ''
      if (skip) { skip++; continue }
      const kf = /^@(?:-webkit-)?keyframes\s+(\S+)/.exec(pre)
      if (kf) { keyframes.push(kf[1]); skip = 1; continue }
      if (pre.startsWith('@')) { at.push(pre); continue }
      const end = src.indexOf('}', i)
      const decls: Record<string, string> = {}
      for (const d of src.slice(i + 1, end).split(';')) { const c = d.indexOf(':'); if (c > 0) decls[d.slice(0, c).trim()] = d.slice(c + 1).trim().replace(/\s+/g, ' ') }
      for (const one of splitTop(pre)) rules.push({ sel: one, decls, at: [...at] })
      i = end
    } else if (ch === '}') {
      if (skip) skip--
      else at.pop()
      buf = ''
    } else if (ch === ';' && !skip && buf.trim().startsWith('@')) {
      buf = '' // @import / @charset
    } else buf += ch
  }
  return { rules, keyframes }
}

/** A selector that can only match spawn-ui's own elements or ones inside them: some part of it (outside :not()) names an sp- class */
const scoped = (sel: string) => /\.sp-[\w-]/.test(sel.replace(/:not\([^)]*\)/g, ''))

const ui = parse(readFileSync(resolve('@spawn-ui/react/styles.css'), 'utf8'))
const was = parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'tokens-1.10.14.css'), 'utf8')).rules

/** Rules spawn-ui shares with spawn, by what they are (each must equal spawn 1.10.14's) */
const SHARED = /^(:root(\.ts-\d+)?|\.tier-[a-z]+|\.tdot)$/

describe('spawn-ui component CSS (plan 5a)', () => {
  it('every rule is sp- scoped, or one spawn 1.10.14 has with the same declarations', () => {
    const loose = ui.rules.filter(r => !scoped(r.sel))
    expect(loose.length).toBeGreaterThan(0) // the shared ones are there: the check below really runs
    for (const r of loose) {
      expect(r.sel, `${r.sel} is not sp- scoped and not one spawn shares`).toMatch(SHARED)
      expect(r.at, `${r.sel} sits in ${r.at.join(' ')}`).toEqual([])
      const theirs = was.filter(w => w.sel === r.sel)
      expect(theirs.length, `${r.sel}: spawn 1.10.14 has no such rule`).toBeGreaterThan(0)
      const merged = Object.assign({}, ...theirs.map(t => t.decls))
      for (const [k, v] of Object.entries(r.decls)) {
        if (r.sel === ':root' && ['--ease', '--dur-fast', '--dur-base'].includes(k)) continue // spawn-ui's own; spawn has none
        expect(v, `${r.sel} { ${k} } drifted from spawn 1.10.14`).toBe(merged[k])
      }
    }
  })
  it('a drifted copy is caught (the check bites)', () => {
    const drift = parse(':root { --ink: #fff; } .tdot { width: 7px; }')
    const bad = drift.rules.filter(r => Object.entries(r.decls).some(([k, v]) => was.filter(w => w.sel === r.sel).every(w => w.decls[k] !== v)))
    expect(bad.map(r => r.sel)).toEqual([':root', '.tdot'])
    expect(scoped('.w-row')).toBe(false)
    expect(scoped('button')).toBe(false)
    expect(scoped(':where(.sp-button, .sp-switch):focus-visible')).toBe(true)
    expect(scoped('a:not(.sp-x)')).toBe(false)
    expect(splitTop(':where(.a, .b):hover, .c')).toEqual([':where(.a, .b):hover', '.c'])
    expect(scoped('.sp-tool--open > .sp-tool__head .sp-tool__chev')).toBe(true)
  })
  it('its keyframes are all sp-, and spawn names none sp-', () => {
    for (const k of ui.keyframes) expect(k).toMatch(/^sp-/)
    for (const f of ['widget.css', 'widget-expanded.css', 'pokedex.css', 'chat.css', 'chat-game.css', 'toast.css', 'feedback.css', 'system.css', 'terminal.css']) {
      for (const k of parse(readFileSync(join(ROOT, 'src', 'styles', f), 'utf8')).keyframes) expect(k, f).not.toMatch(/^sp-/)
    }
  })
  for (const page of ['Widget.tsx', 'SystemPage.tsx', 'Toast.tsx', 'QaPage.tsx']) {
    it(`${page} loads it before spawn's own CSS`, () => {
      const src = readFileSync(join(ROOT, 'src', page), 'utf8')
      const imports = [...src.matchAll(/^import\s+'([^']+\.css)'/gm)].map(m => m[1])
      expect(imports[0], `${page}: ${imports.join(', ')}`).toBe('@spawn-ui/react/styles.css')
      expect(imports.filter(i => i.startsWith('./styles/')).length).toBeGreaterThan(0)
    })
  }
})
