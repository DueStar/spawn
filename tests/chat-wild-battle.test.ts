/**
 * The wild battle scene in the chat's wild row: a meeting that knows which Pokémon of yours met it (partner, level) can
 * be opened as a scene (src/chat/battle.ts, battleText.ts) under its one-line summary; open for a meeting seen live,
 * folded (with "전투 보기") for older ones. A meeting with no partner keeps exactly the old row. Nothing in 업무 모드.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { wildEntries, type WildEntry } from '../src/chat/wild'
import type { DexEvent } from '../src/pokedexStore'
import type { BattleData } from '../src/chat/battle'

vi.mock('../src/i18n', async (orig) => ({
  ...(await orig<typeof import('../src/i18n')>()),
  t: (k: string, v?: Record<string, unknown>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)),
  nameOf: (e: { ko: string } | null | undefined) => e?.ko ?? '',
  tierName: (k: string) => k,
  useLang: () => 'ko',
}))

const ROOT = join(__dirname, '..')
const data = JSON.parse(readFileSync(join(ROOT, 'server', 'battle-data.json'), 'utf8')) as BattleData

const ev = (over: Partial<DexEvent> = {}): DexEvent => ({ kind: 'catch', id: 120, sessionId: 's1', at: 1000, level: 12, partner: 1, partnerLevel: 14, ...over } as DexEvent)
const entry = (over: Partial<WildEntry> = {}): WildEntry => ({ key: 'catch:1000:120', at: 1000, kind: 'catch', dex: 120, shiny: false, tier: 'common', level: 12, newSpecies: false, ball: 'poke-ball', partner: 1, partnerLevel: 14, ...over })

describe('the entries carry who met it', () => {
  it('partner and its level come from the event; absent ones stay null (an old event, a session with no Pokémon)', () => {
    const [a] = wildEntries([ev()], 's1', { from: 0, to: 5000 })
    expect(a.partner).toBe(1)
    expect(a.partnerLevel).toBe(14)
    const [b] = wildEntries([ev({ partner: undefined, partnerLevel: undefined })], 's1', { from: 0, to: 5000 })
    expect(b.partner).toBeNull()
    expect(b.partnerLevel).toBeNull()
  })
})

describe('WildRow with a scene', async () => {
  const { WildRow } = await import('../src/components/chat/WildRow')
  const { ChatContext } = await import('../src/components/chat/context')
  const { setBattleData } = await import('../src/chat/battleData')
  setBattleData(data)
  const base = { id: 't1', onTerminal() {}, onLink() {}, onPath() {}, loadAgent: () => Promise.resolve({ ok: true }), waitingAgents: [] }
  const html = (e: WildEntry, over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(React.createElement(ChatContext.Provider, { value: { ...base, ...over } }, React.createElement(WildRow, { rowKey: `wild:${e.key}`, entry: e })))

  it('seen live: the log is open and starts with its first row; the summary keeps the result back until the end', () => {
    const h = html(entry(), { wildNew: () => true })
    expect(h).toContain('chat-battle')
    expect(h).not.toContain('야생의 별가사리가 나타났다!')
    expect(h).not.toContain('가랏! 이상해씨!')
    expect(h).toMatch(/이상해씨의 [^<]+!|별가사리의 [^<]+!/)
    // the line keeps no result while the log is open: the last card tells it
    expect(h).not.toContain('chat-wild-got')
    expect(h).not.toContain('잡았다 · Lv.12')
    expect(h).toMatch(/aria-expanded="true"/)
  })
  it('the whole log (as a reduced-motion page draws it): sent out, moves with how they were taken, the ball, the end', async () => {
    const { BattleLog } = await import('../src/components/chat/BattleLog')
    const h = renderToStaticMarkup(React.createElement(BattleLog, { entry: entry(), data, shown: Infinity }))
    expect(h).not.toContain('가랏! 이상해씨!')
    expect(h).not.toContain('나타났다!')
    expect(h).toMatch(/이상해씨의 [^<]+!/)
    expect(h).toMatch(/별가사리에게 \d+% 피해/)
    expect(h).toContain('신난다! 별가사리를 붙잡았다!')
    expect((h.match(/chat-battle-row side-mine kind-move/g) ?? []).length).toBeGreaterThan(1)
    expect((h.match(/chat-battle-row side-wild kind-move/g) ?? []).length).toBeGreaterThan(1)
    // one card for the ball, its 딸깍 inside it; the result last, with the level
    expect((h.match(/kind-ball/g) ?? []).length).toBe(1)
    expect(h).not.toContain('kind-shake')
    expect(h).toMatch(/kind-ball[\s\S]*딸깍…/)
    expect(h).toMatch(/kind-end[\s\S]*별가사리 · Lv\.12/)
  })
  it('older: folded, with the button that opens it; the summary line is unchanged', () => {
    const h = html(entry())
    expect(h).not.toContain('chat-battle"')
    expect(h).toMatch(/<button[^>]*chat-wild-more[^>]*aria-expanded="false"[^>]*>전투 보기<\/button>/)
    expect(h).toContain('야생의 <b>별가사리</b>가 나타났다')
    // folded, the old one-line row: its result on the line
    expect(h).toContain('잡았다 · Lv.12')
  })
  it("a meeting that names its partner but not its level still has a scene (the wild one's level stands in)", () => {
    const h = html(entry({ partnerLevel: null }), { wildNew: () => true })
    expect(h).toContain('chat-battle')
  })
  it('a meeting with no partner is exactly the old row: no button, no scene', () => {
    const h = html(entry({ partner: null, partnerLevel: null }), { wildNew: () => true })
    expect(h).not.toContain('chat-wild-more')
    expect(h).not.toContain('chat-battle')
  })
  it('got away: the scene ends with it breaking free or running (never a catch)', async () => {
    const { BattleLog } = await import('../src/components/chat/BattleLog')
    const h = renderToStaticMarkup(React.createElement(BattleLog, { entry: entry({ kind: 'flee', ball: null }), data, shown: Infinity }))
    expect(h).not.toContain('붙잡았다')
    expect(h).toMatch(/나와버렸다|도망쳤다/)
  })
  it("a getaway with no ball thrown ends on the wild one's own card, not a ball", async () => {
    const { BattleLog } = await import('../src/components/chat/BattleLog')
    let seen = 0
    for (let at = 1000; at < 1060; at++) {
      const h = renderToStaticMarkup(React.createElement(BattleLog, { entry: entry({ kind: 'flee', ball: null, at }), data, shown: Infinity }))
      if (h.includes('kind-ball')) continue
      seen++
      const end = h.slice(h.indexOf('kind-end'))
      expect(end).not.toContain('chat-battle-ball')
    }
    expect(seen).toBeGreaterThan(0)
  })
  it('while the battle data is on its way the line keeps its result (nothing would tell it otherwise)', () => {
    setBattleData(null)
    try {
      const h = html(entry(), { wildNew: () => true })
      expect(h).not.toContain('chat-battle"')
      expect(h).toContain('잡았다 · Lv.12')
    } finally { setBattleData(data) }
  })
  it('the same meeting draws the same scene every time', () => {
    const a = html(entry(), { wildNew: () => true })
    const b = html(entry(), { wildNew: () => true })
    expect(a).toBe(b)
  })
  it('nothing in 업무 모드', () => {
    expect(html(entry(), { workMode: true, wildNew: () => true })).toBe('')
  })
  it('the wild one\'s HP is a thin bar on the move rows, hidden from a screen reader; none of yours', async () => {
    const { BattleLog } = await import('../src/components/chat/BattleLog')
    const h = renderToStaticMarkup(React.createElement(BattleLog, { entry: entry(), data, shown: Infinity }))
    // one HP: the wild one's card on top, not on the action cards
    expect((h.match(/class="chat-battle-hp"/g) ?? []).length).toBe(1)
    expect(h).toMatch(/<div class="chat-battle-foe">[\s\S]*<span class="chat-battle-hp" aria-hidden="true"><i( class="(mid|low)")? style="width:\d+(\.\d+)?%"><\/i><\/span>/)
    expect(h).not.toContain('이상해씨 HP')
  })
})

describe('sources', () => {
  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8')
  it('the data is loaded only when a scene is open (a dynamic import: not in the first bundle)', () => {
    const src = read('src', 'chat', 'battleData.ts')
    expect(src).toMatch(/import\('\.\.\/\.\.\/server\/battle-data\.json'\)/)
    expect(src).not.toMatch(/^import .*battle-data\.json/m)
  })
  it('calm: a row only fades in (chat-battle-in), stopped under reduced motion; the fold is a Button link', () => {
    const css = read('src', 'styles', 'chat-game.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(m => /\.chat-battle/.test(m[1]))
    expect(rules.length).toBeGreaterThan(2)
    for (const m of rules) if (/animation/.test(m[2])) expect(m[2]).toMatch(/animation: (chat-battle-in|none)/)
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.chat-battle-row[^{]*\{ animation: none/)
    expect(read('src', 'components', 'chat', 'WildRow.tsx')).toMatch(/<Button variant="link" className="chat-link-btn chat-wild-more"/)
  })
})
