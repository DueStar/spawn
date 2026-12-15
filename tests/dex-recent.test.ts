/**
 * The side panel's 도감 card lists the latest Pokémon newly had: catches, and (1.13.6) an evolution that filled a new
 * dex entry. A catch waits until its battle has been told: never while the chat's battle scene for it plays, and not in
 * the first moments after it came (before the scene starts), so the list does not give the result away.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HOLD_MS, battleEnded, battleKey, battleStarted, playingNow, recentMons } from '../src/battleWatch'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const ev = (kind: string, at: number, extra: object = {}) => ({ kind, id: at % 1000, at, ...extra }) as any

describe('the 도감 card\'s recent list', () => {
  it('catches and evolutions into a new entry; not an evolution into a species already had, nor flees', () => {
    const log = [ev('catch', 1000), ev('evolve', 2000, { newSpecies: true }), ev('evolve', 3000, { newSpecies: false }), ev('flee', 4000), ev('evolve', 5000)]
    expect(recentMons(log, new Set(), 100_000).map(e => e.at)).toEqual([2000, 1000])
  })

  it('a catch is held while its battle plays, and for a moment after it comes; an evolution is not held', () => {
    const now = 100_000
    const log = [ev('catch', 10_000), ev('catch', 20_000), ev('catch', now - 1000), ev('evolve', now - 500, { newSpecies: true })]
    const playing = new Set([battleKey(log[1])])
    expect(recentMons(log, playing, now).map(e => e.at)).toEqual([now - 500, 10_000])
    expect(recentMons(log, new Set(), now + HOLD_MS).map(e => e.at)).toEqual([now - 500, now - 1000, 20_000, 10_000])
  })

  it('at most six, newest first', () => {
    const log = Array.from({ length: 9 }, (_, i) => ev('catch', 1000 * (i + 1)))
    expect(recentMons(log, new Set(), 100_000).map(e => e.at)).toEqual([9000, 8000, 7000, 6000, 5000, 4000])
  })

  it('the playing set: a scene started is in it until it ends', () => {
    const e = ev('catch', 7)
    battleStarted(e)
    expect(playingNow().has(battleKey(e))).toBe(true)
    battleEnded(e)
    expect(playingNow().has(battleKey(e))).toBe(false)
  })

  it('wired: the battle log reports its scene, the card uses recentMons, the server marks a new entry on evolving', () => {
    const log = read('src/components/chat/BattleLog.tsx')
    expect(log).toMatch(/battleStarted\(/)
    expect(log).toMatch(/battleEnded\(/)
    expect(read('src/Widget.tsx')).toMatch(/useRecentMons\(dex\?\.log \?\? \[\]\)/)
    expect(read('server/pokedex.js')).toMatch(/const first = !state\.caught\[next\][\s\S]{0,400}kind: 'evolve'[^\n]*newSpecies: first/)
  })
})
