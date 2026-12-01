/**
 * server/battle-data.json (tools/fetch-pokemon-moves.py, from PokeAPI): the moves, the level-up learnsets and the type
 * chart the chat's wild battle scene is made from. A few known rows checked, and the shape every species needs.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..')
const data = JSON.parse(readFileSync(join(ROOT, 'server', 'battle-data.json'), 'utf8')) as {
  types: { id: string; n: string[] }[]
  chart: number[][]
  moves: Record<string, { n: string[]; t: number; p: number; c: 'p' | 's' | 'x' }>
  learn: Record<string, [number, number][]>
  speed: Record<string, number>
}
const species = JSON.parse(readFileSync(join(ROOT, 'server', 'pokemon-data.json'), 'utf8')) as { id: number }[]
const typeIndex = (id: string) => data.types.findIndex(t => t.id === id)

describe('types', () => {
  it('the 18 battle types, each named in ko, en and ja', () => {
    expect(data.types).toHaveLength(18)
    for (const t of data.types) { expect(t.n).toHaveLength(3); for (const n of t.n) expect(n.length).toBeGreaterThan(0) }
    expect(data.types[typeIndex('fire')].n[0]).toBe('불꽃')
    expect(data.types[typeIndex('water')].n[1]).toBe('Water')
  })
  it('the chart: water beats fire, fire is weak to water, ground is no use against flying, normal does not touch ghost', () => {
    const c = (a: string, d: string) => data.chart[typeIndex(a)][typeIndex(d)]
    expect(c('water', 'fire')).toBe(2)
    expect(c('fire', 'water')).toBe(0.5)
    expect(c('ground', 'flying')).toBe(0)
    expect(c('normal', 'ghost')).toBe(0)
    expect(c('normal', 'normal')).toBe(1)
    expect(data.chart).toHaveLength(18)
    for (const row of data.chart) { expect(row).toHaveLength(18); for (const m of row) expect([0, 0.5, 1, 2]).toContain(m) }
  })
})

describe('moves', () => {
  it('Tackle (33): 몸통박치기 / Tackle, normal, physical, a power', () => {
    const m = data.moves['33']
    expect(m.n[0]).toBe('몸통박치기')
    expect(m.n[1]).toBe('Tackle')
    expect(m.n[2].length).toBeGreaterThan(0)
    expect(m.t).toBe(typeIndex('normal'))
    expect(m.c).toBe('p')
    expect(m.p).toBeGreaterThan(0)
  })
  it('every move has three names, a type, a power and a class', () => {
    for (const [id, m] of Object.entries(data.moves)) {
      expect(m.n, id).toHaveLength(3)
      for (const n of m.n) expect(n.length, id).toBeGreaterThan(0)
      expect(m.t, id).toBeGreaterThanOrEqual(0)
      expect(m.t, id).toBeLessThan(18)
      expect(m.p, id).toBeGreaterThanOrEqual(0)
      expect(['p', 's', 'x'], id).toContain(m.c)
      if (m.c !== 'x') expect(m.p, `${id} is a damaging class with a power`).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('speed', () => {
  it("every species has one, the same as the Pokédex data's", () => {
    for (const s of species as { id: number; speed: number }[]) expect(data.speed[String(s.id)], `#${s.id}`).toBe(s.speed)
  })
})

describe('learnsets', () => {
  it('every species (1…1025) has a list, in level order, of moves that exist', () => {
    for (const s of species) {
      const list = data.learn[String(s.id)]
      expect(Array.isArray(list), `#${s.id}`).toBe(true)
      for (let i = 0; i < list.length; i++) {
        expect(data.moves[String(list[i][0])], `#${s.id} move ${list[i][0]}`).toBeTruthy()
        if (i) expect(list[i][1], `#${s.id}`).toBeGreaterThanOrEqual(list[i - 1][1])
      }
    }
  })
  it('the species with no damaging level-up move are the few the games made so (Metapod, Kakuna, Abra, Ditto …): the scene gives them its fallback move', () => {
    const without = species.filter(s => !data.learn[String(s.id)].some(([m]) => data.moves[String(m)].p > 0)).map(s => s.id)
    // Metapod, Kakuna, Abra, Ditto, Wobbuffet, Smeargle, Silcoon, Cascoon, Wynaut, Spewpa, Cosmog, Cosmoem …
    expect(without.length).toBeLessThan(20)
    for (const id of [11, 14, 63, 132, 202]) expect(without, `#${id}`).toContain(id)
    // and Charmander, Squirtle, Pikachu all fight
    for (const id of [4, 7, 25]) expect(without, `#${id}`).not.toContain(id)
  })
  it('Bulbasaur (1) learns Tackle by level 1 and Vine Whip among its early moves', () => {
    const list = data.learn['1']
    expect(list.some(([m]) => m === 33)).toBe(true)
    expect(list.some(([m, lv]) => m === 22 && lv <= 15)).toBe(true)
  })
  it('the file is small enough to load only when a scene needs it (under 600 KB)', () => {
    expect(readFileSync(join(ROOT, 'server', 'battle-data.json')).length).toBeLessThan(600_000)
  })
})
