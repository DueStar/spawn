/**
 * 상점 › 알 (plan Phase C): bought with 별의모래, warmed by the steps sessions take (common 150, rare 300), hatching a
 * base-form species of the pool not caught yet (else any of it, said before buying). Merged by id; a hatched egg never
 * comes back from another PC's copy.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createPokedex } from '../server/pokedex.js'
import { mergeGames } from '../server/merge.js'
import { EGG_STEPS } from '../server/shop.js'

const S = (id: number, ko: string, tier: string, evolvesFrom: number | null, types = ['normal']) => ({ id, ko, types, tier, captureRate: 255, evolvesFrom })
const SPECIES = [
  S(10, '캐터피', 'common', null, ['bug']), S(11, '단데기', 'common', 10, ['bug']),
  S(16, '구구', 'common', null, ['flying']), S(19, '꼬렛', 'common', null),
  S(147, '미뇽', 'rare', null, ['dragon']), S(148, '신뇽', 'rare', 147, ['dragon']),
  S(150, '뮤츠', 'legendary', null, ['psychic']),
]
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
function setup(rand: () => number = () => 0.5) {
  const dir = mkdtempSync(join(tmpdir(), 'eggs-')); dirs.push(dir)
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, broadcast: () => {}, now: () => 1_800_000_000_000, random: rand })
  dex.publicState(); (dex as any)._state().attendedOn = '2099-01-01'
  const st = (dex as any)._state()
  st.dust.push({ id: 'g', n: 100000, u: 10, why: 'test', at: 0 })
  const warm = (n: number) => { for (let i = 0; i < n; i++) (dex as any)._warmEggs() }
  return { dex, st, warm }
}

describe('알', () => {
  it('steps per tier', () => expect(EGG_STEPS).toEqual({ common: 150, rare: 300 }))
  it('a common egg hatches an uncaught base form after 150 steps, as an egg catch at level 1', () => {
    const { dex, st, warm } = setup()
    st.caught = { 10: { count: 1 }, 16: { count: 1 } }
    expect(dex.buy('eggCommon', {}).ok).toBe(true)
    expect(dex.publicState().eggs).toMatchObject([{ tier: 'common', steps: 0, need: 150 }])
    expect(dex.publicState().dust.balance).toBe(95000)
    warm(149)
    expect(Object.values(st.mons).some((m: any) => m.how === 'egg')).toBe(false)
    warm(1)
    const hatched = Object.values(st.mons).find((m: any) => m.how === 'egg') as any
    expect(hatched).toMatchObject({ dex: 19, metLevel: 1 })
    expect(st.box).toContain(hatched.uid)
    expect(dex.publicState().eggs).toEqual([])
    expect(st.log.at(-1)).toMatchObject({ kind: 'hatch', id: 19, newSpecies: true })
  })
  it('a type egg keeps to its type; a rare egg needs 300', () => {
    const { dex, st, warm } = setup()
    expect(dex.buy('eggType', { type: 'dragon' }).ok).toBe(true)
    expect(dex.buy('eggRare', {}).ok).toBe(true)
    const [a, b] = dex.publicState().eggs
    expect(a).toMatchObject({ tier: 'rare', type: 'dragon', need: 300 })
    expect(b).toMatchObject({ tier: 'rare', need: 300 })
    warm(300)
    const out = Object.values(st.mons).filter((m: any) => m.how === 'egg').map((m: any) => m.dex)
    expect(out).toEqual([147, 147])
  })
  it('a pool all caught: said before buying; bought anyway it hatches a repeat', () => {
    const { dex, st, warm } = setup()
    st.caught = { 10: { count: 1 }, 16: { count: 1 }, 19: { count: 1 } }
    expect(dex.buy('eggCommon', {})).toEqual({ ok: false, reason: 'all-caught' })
    expect(dex.publicState().dust.balance).toBe(100000)
    expect(dex.buy('eggCommon', { anyway: true }).ok).toBe(true)
    warm(150)
    expect(Object.values(st.mons).filter((m: any) => m.how === 'egg')).toHaveLength(1)
  })
  it('a type no egg pool has is refused', () => {
    const { dex } = setup()
    expect(dex.buy('eggType', { type: 'psychic' })).toEqual({ ok: false, reason: 'all-caught' })
    expect(dex.buy('eggType', { type: 'nope' })).toEqual({ ok: false, reason: 'bad-type' })
  })
  it('merge: eggs once by id, the warmer copy\'s steps; a hatched egg never comes back', () => {
    const { dex, warm } = setup()
    dex.buy('eggCommon', {}); dex.buy('eggCommon', {})
    const before = JSON.parse(JSON.stringify(dex.exportState()))
    warm(10)
    const local = JSON.parse(JSON.stringify(dex.exportState()))
    let m = mergeGames(local, before)
    expect(m.eggs.map((e: any) => e.steps)).toEqual([10, 10])
    warm(140) // both hatch here
    const after = dex.exportState()
    m = mergeGames(after, before)
    expect(m.eggs).toEqual([])
  })
})
