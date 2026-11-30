/**
 * /usage (/cost, /stats) in chat (2026-11-30): it went to the terminal and the chat only said "a screen may have
 * opened there". Now the chat shows a card of its own: the 5-hour and weekly limits (bar, percent, when each
 * resets), the extra-usage limit when there is one, the context left, the model and effort. Nothing goes to the
 * terminal; 터미널에서 열기 still sends the command there (session cost and activity stats live only there).
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { isUsageCommand } from '../src/chat/slash'
import { UsageCard } from '../src/components/chat/UsageCard'
import type { ComposerControl } from '../src/components/chat/ControlRow'
import DICTS from '../src/locales'

const NOW = new Date(2026, 10, 30, 12, 0).getTime()
const at = (d: number, h: number, m = 0) => Math.floor(new Date(2026, 10, d, h, m).getTime() / 1000)

const control = (over: Partial<ComposerControl> = {}): ComposerControl => ({
  model: 'Opus 5.5',
  effort: 'high',
  context: { left: 82, tip: '남은 컨텍스트 164K / 200K (82%)', label: 'HP' },
  usage: { fiveHour: 78, weekly: 31, fiveHourResetsAt: at(30, 14, 30), weeklyResetsAt: at(3 + 30, 9) },
  ...over,
})
const draw = (c: ComposerControl, extra: Partial<React.ComponentProps<typeof UsageCard>> = {}) =>
  renderToStaticMarkup(React.createElement(UsageCard, { control: c, now: NOW, onClose() {}, onTerminal() {}, ...extra }))

describe('which words open the card', () => {
  it('/usage and its aliases, alone (any case, spaces around)', () => {
    for (const s of ['/usage', '/cost', '/stats', '  /usage  ', '/USAGE', '/usage\n']) expect(isUsageCommand(s), s).toBe(true)
  })
  it('anything else goes to the terminal as before', () => {
    for (const s of ['/usage now', 'usage', '/use', '/usages', '/status', 'show /usage', '/cost 2', '']) expect(isUsageCommand(s), s).toBe(false)
  })
})

describe('the card', () => {
  it('shows each limit with its bar, percent and reset', () => {
    const html = draw(control())
    expect(html).toContain('5시간')
    expect(html).toContain('78%')
    expect(html).toContain('14:30')
    expect(html).toContain('주간')
    expect(html).toContain('31%')
    expect(html).toContain('12/3')
    expect((html.match(/role="meter"/g) ?? []).length).toBe(3)
    expect(html).toContain('sp-meter--usage')
  })
  it('the extra-usage limit only when there is one', () => {
    expect(draw(control())).not.toContain('추가 사용량')
    const html = draw(control({ usage: { fiveHour: 10, extra: 95, extraResetsAt: at(30, 18) } }))
    expect(html).toContain('추가 사용량')
    expect(html).toContain('95%')
    expect(html).toContain('sp-meter--danger')
  })
  it('a limit not reported yet reads as not known, never 0', () => {
    const html = draw(control({ usage: {} }))
    expect(html).toContain('아직 몰라요')
    expect(html).not.toContain('>0%<')
  })
  it('a window that reset shows no reset time', () => {
    const html = draw(control({ usage: { fiveHour: 0, weekly: 31, weeklyResetsAt: at(33, 9) } }))
    expect(html).toContain('0%')
    expect(html).not.toContain('14:30')
  })
  it('context left (as the control row labels it), model and effort', () => {
    const html = draw(control())
    expect(html).toContain('HP')
    expect(html).toContain('82%')
    expect(html).toContain('Opus 5.5')
    expect(html).toContain('높음')
  })
  it('context not known: a dash, never full', () => {
    const html = draw(control({ context: { left: null, tip: '남은 컨텍스트', label: '컨텍스트' } }))
    expect(html).toContain('—')
  })
  it('offers 터미널에서 열기 (cost and stats live there) and a close button', () => {
    const html = draw(control())
    expect(html).toContain('터미널에서 열기')
    expect(html).toContain('aria-label="닫기"')
    expect(html).toMatch(/role="dialog"|role="region"/)
  })
})

describe('wiring', () => {
  it('the composer opens the card instead of sending, and Widget gives it the reset times', () => {
    const composer = readFileSync(new URL('../src/components/chat/Composer.tsx', import.meta.url), 'utf8')
    expect(composer).toMatch(/isUsageCommand\(value\)/)
    expect(composer).toMatch(/<UsageCard/)
    const widget = readFileSync(new URL('../src/Widget.tsx', import.meta.url), 'utf8')
    expect(widget).toMatch(/fiveHourResetsAt/)
    expect(widget).toMatch(/weeklyResetsAt/)
  })
  it('every word of the card is in en and ja', () => {
    const card = readFileSync(new URL('../src/components/chat/UsageCard.tsx', import.meta.url), 'utf8')
    const keys = [...card.matchAll(/t\('([^']+)'/g)].map(m => m[1])
    expect(keys.length).toBeGreaterThan(5)
    for (const k of keys) {
      expect(k in DICTS.en, `en: ${k}`).toBe(true)
      expect(k in DICTS.ja, `ja: ${k}`).toBe(true)
    }
  })
})
