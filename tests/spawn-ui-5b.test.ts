/**
 * Plan 5b: spawn's small parts drawn by spawn-ui's components, one place at a time, each with no pixel changed
 * (tests/visual/regress.mjs against 1.10.14). This file pins which places have moved.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..')
const src = (...p: string[]) => readFileSync(join(ROOT, 'src', ...p), 'utf8')
const css = (f: string) => readFileSync(join(ROOT, 'src', 'styles', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('이어하기 badges → Tag', () => {
  const tp = src('components', 'TerminalPanel.tsx')
  it('the four badges are spawn-ui Tags (badge, run for 실행 중), no hand-made resume-badge left', () => {
    expect(tp).toMatch(/import \{[^}]*\bTag\b[^}]*\} from '@spawn-ui\/react'/)
    expect(tp).not.toMatch(/resume-badge/)
    expect((tp.match(/<Tag tone="badge" whole/g) ?? []).length).toBe(3)
    expect((tp.match(/<Tag tone="run" whole/g) ?? []).length).toBe(1)
  })
  it('only /clear 전 keeps a hover text (as 1.10.14); the others get none', () => {
    const tags = [...tp.matchAll(/<Tag tone="(?:badge|run)" whole([^>]*)>/g)].map(m => m[1])
    expect(tags.filter(a => /title=\{t\(/.test(a))).toHaveLength(1)
    expect(tags.filter(a => /title=""/.test(a))).toHaveLength(3)
  })
  it('spawn\'s own resume-badge rules are gone (the Tag draws them)', () => {
    expect(css('widget-expanded.css')).not.toMatch(/\.resume-badge/)
  })
})
