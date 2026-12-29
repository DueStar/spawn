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

describe('chip × → IconButton sm', () => {
  for (const f of ['FileChips.tsx', 'ImageChips.tsx']) {
    it(`${f}: the × is spawn-ui's IconButton sm (still .chat-ichip-x for the harness), no hand-made button`, () => {
      const s = src('components', 'chat', f)
      expect(s).toMatch(/import \{[^}]*\bIconButton\b[^}]*\} from '@spawn-ui\/react'/)
      expect(s).toMatch(/<IconButton size="sm" icon=\{X\} className="chat-ichip-x"/)
      expect(s).not.toMatch(/<button[^>]*chat-ichip-x/)
    })
  }
  it('spawn\'s own .chat-ichip-x rules are gone', () => {
    expect(css('chat.css')).not.toMatch(/\.chat-ichip-x/)
  })
})

describe('HP bar → Meter hp', () => {
  for (const f of ['Widget.tsx', 'QaPage.tsx']) {
    it(`${f}: the HP bars are spawn-ui Meters, no hand-made .w-ctx`, () => {
      const s = src(f)
      expect(s).toMatch(/<SessionRow\b[\s\S]*\bhp=\{/) // (plan 5c: spawn-ui SessionRow draws the Meter)
      expect(s).not.toMatch(/w-ctx/)
    })
  }
  it('the session row keeps its hover text, its exact width and its full state', () => {
    // (plan 5c: SessionRow draws <Meter kind="hp" value={hp} full={hpFull} label={hpTitle} title={hpTitle} />)
    const w = src('Widget.tsx')
    expect(w).toMatch(/hp=\{r\.shell \? undefined : \(compact \? \(ctxLeft \?\? 100\) : \(leftB \?\? 100\)\) \/ 100\} hpFull=\{compact \? ctxLeft === null : leftB === null\}/)
    expect(w).toContain('hpTitle={compact ? undefined : tip}')
  })
  it('spawn\'s own .w-ctx rules are gone', () => {
    expect(css('widget.css')).not.toMatch(/\.w-ctx/)
  })
})

describe('settings switch → Switch', () => {
  it('SettingsView\'s Toggle and the system page draw spawn-ui\'s Switch, no hand-made .set-switch', () => {
    for (const s of [src('components', 'SettingsView.tsx'), src('SystemPage.tsx')]) {
      expect(s).toMatch(/import \{[^}]*\bSwitch\b[^}]*\} from '@spawn-ui\/react'/)
      expect(s).toMatch(/<Switch /)
      expect(s).not.toMatch(/set-switch/)
    }
  })
  it('spawn\'s own .set-switch rules are gone; the narrow row keeps the switch on its line', () => {
    const c = css('widget-expanded.css')
    expect(c).not.toMatch(/\.set-switch/)
    expect(c).toMatch(/\.set-row:has\(> \.sp-switch\) \{ flex-wrap: nowrap; \}/)
  })
})

describe('settings buttons → Button md', () => {
  for (const f of [['components', 'SettingsView.tsx'], ['components', 'LeaderboardView.tsx']]) {
    it(`${f[1]}: every .set-btn is spawn-ui's Button md (outline, ghost, solid for primary)`, () => {
      const s = src(...f)
      expect(s).toMatch(/import \{[^}]*\bButton\b[^}]*\} from '@spawn-ui\/react'/)
      expect(s).not.toMatch(/set-btn/)
      expect(s).toMatch(/<Button size="md"/)
    })
  }
  it('spawn\'s own .set-btn rules are gone; the presets keep their smaller size', () => {
    const c = css('widget-expanded.css')
    expect(c).not.toMatch(/\.set-btn/)
    expect(c).toMatch(/\.set-presets \.sp-button \{ padding: 3px 10px; font-size: var\(--t-meta\); \}/)
  })
})

describe('card buttons → Button sm', () => {
  const files = ['AnswerSurface.tsx', 'DialogCard.tsx', 'PermissionCard.tsx', 'PlanCard.tsx', 'QuestionCard.tsx']
  it('no hand-made chat-card-btn button left; each card button is a Button sm (chat-card-btn stays as its hook)', () => {
    for (const f of files) {
      const s = src('components', 'chat', f)
      expect(s, f).not.toMatch(/className=\{?[`"]chat-btn[^`"]*chat-card-btn/)
      expect(s, f).not.toMatch(/className="chat-btn( solid)? chat-card-btn"/)
    }
    const a = src('components', 'chat', 'AnswerSurface.tsx')
    expect(a).toMatch(/<Button size="sm" variant=\{solid \? 'solid' : 'outline'\} className="chat-card-btn"/)
    expect(src('components', 'chat', 'PermissionCard.tsx')).toMatch(/<AnswerButton solid [^\n]*>\{t\('허용'\)\}/)
  })
  it('spawn\'s own chat-card-btn rule is gone (the Button draws it); the state line still pushes it right', () => {
    const c = css('chat.css')
    expect(c).not.toMatch(/\.chat-card-btn\s*\{/)
    expect(c).toMatch(/\.chat-card-state \+ \.sp-button/)
  })
})

describe('link buttons → Button link', () => {
  const files = [['components', 'chat', 'ChangesPanel.tsx'], ['components', 'chat', 'FullView.tsx'], ['components', 'chat', 'PermissionCard.tsx'], ['components', 'chat', 'PlanCard.tsx'],
    ['components', 'chat', 'QuestionCard.tsx'], ['components', 'chat', 'ShellRow.tsx'], ['components', 'chat', 'UsageCard.tsx'], ['components', 'ChatView.tsx'], ['SystemPage.tsx']]
  it('no hand-made chat-link-btn button left; each is a Button link (the class stays as a hook for find and the harness)', () => {
    for (const f of files) {
      const s = src(...f)
      expect(s, f.join('/')).not.toMatch(/<button[^>]*chat-link-btn/)
      expect(s, f.join('/')).toMatch(/<Button variant="link"/)
    }
  })
  it('spawn\'s own .chat-link-btn base rules are gone; the context rules stay', () => {
    const c = css('chat.css')
    expect(c).not.toMatch(/(^|\n)\.chat-link-btn\s*\{/)
    expect(c).not.toMatch(/(^|\n)\.chat-link-btn:hover\s*\{/)
    expect(c).toMatch(/\.chat-note \.chat-link-btn\.sp-button--link\s*\{/)
  })
  it('a font-size spawn sets on a link outweighs spawn-ui\'s .sp-button--link.sp-button--sm (whatever the CSS order)', () => {
    const c = css('chat.css')
    for (const m of c.matchAll(/([^{}]*)\{([^}]*)\}/g)) {
      if (!/chat-link-btn|chat-card-term|chat-card-more/.test(m[1]) || !/font-size/.test(m[2])) continue
      for (const sel of m[1].split(',')) expect((sel.match(/\.[\w-]+/g) ?? []).length, sel.trim()).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('chat buttons → Button xs', () => {
  const files = [['components', 'chat', 'AgentGroup.tsx'], ['components', 'chat', 'ChatBanner.tsx'], ['components', 'chat', 'Composer.tsx'], ['components', 'chat', 'FullView.tsx'],
    ['components', 'chat', 'ToolRow.tsx'], ['components', 'ChatView.tsx'], ['SystemPage.tsx']]
  it('no hand-made chat-btn button left but the card options; each is a Button xs (the class stays as a hook for find and the harness)', () => {
    for (const f of files) {
      const s = src(...f)
      const left = [...s.matchAll(/<button[^>]*className=\{?[`"]chat-btn[^`"]*/g)].map(m => m[0]).filter(m => !/chat-card-opt/.test(m))
      expect(left, f.join('/')).toEqual([])
      expect(s, f.join('/')).toMatch(/<Button [^>]*size="xs"[^>]*className=\{?[`"]chat-btn/)
    }
  })
  it('spawn\'s own .chat-btn base rules are gone; the card options carry their own', () => {
    const c = css('chat.css')
    expect(c).not.toMatch(/(^|\n)\.chat-btn(\.solid)?(:hover)?\s*\{/)
    expect(c).not.toMatch(/\.chat-card \.chat-btn:disabled/)
    expect(c).toMatch(/(^|\n)\.chat-card-opt\s*\{[^}]*border: 1px solid var\(--line\)/)
    expect(c).toMatch(/\.chat-card \.chat-card-opt:disabled\s*\{/)
  })
})

describe('segmented groups → SegmentedControl', () => {
  const n = (s: string) => (s.match(/<SegmentedControl\b/g) ?? []).length
  it('the dex filters, the box sort and look, the settings choice and the list mode are spawn-ui SegmentedControls', () => {
    expect(n(src('components', 'PokedexView.tsx'))).toBe(2)
    expect(n(src('components', 'BoxView.tsx'))).toBe(3) // (+ 겹친 포켓몬 고르기: which levels go first)
    expect(n(src('components', 'SettingsView.tsx'))).toBe(1)
    expect(n(src('Widget.tsx'))).toBe(0) // (plan 5c: the list mode is inside spawn-ui's ListHead)
    for (const f of ['PokedexView.tsx', 'BoxView.tsx', 'SettingsView.tsx']) expect(src('components', f), f).toMatch(/import \{[^}]*\bSegmentedControl\b[^}]*\} from '@spawn-ui\/react'/)
    expect(src('Widget.tsx')).toMatch(/import \{[^}]*\bListHead\b[^}]*\} from '@spawn-ui\/react'/)
  })
  it('their hooks stay (.dex-seg, .w-list-mode) for the harness; no hand-made group left among them', () => {
    expect(src('components', 'PokedexView.tsx')).not.toMatch(/<div className="dex-seg">/)
    expect((src('components', 'BoxView.tsx').match(/<div className="dex-seg"/g) ?? []).length).toBe(1) // the shiny toggle: one switch, not a choice
    expect(src('Widget.tsx')).not.toMatch(/<span className="w-list-mode"/)
    expect(src('Widget.tsx')).toMatch(/<ListHead className="w-list-head"/) // (plan 5c: ListHead's own xs segment; the harness reaches it as .w-list-head .sp-segmented)
  })
  it('spawn\'s own .w-list-mode rules are gone (the xs look is spawn-ui\'s)', () => {
    expect(css('widget.css')).not.toMatch(/\.w-list-mode button/)
  })
  it('hovering the chosen option leaves it chosen: the dex hover rule skips aria-pressed too (seg-hover)', () => {
    expect(css('pokedex.css')).toMatch(/\.dex-seg button:not\(\.on\):not\(\[aria-pressed="true"\]\):hover/)
  })
})
