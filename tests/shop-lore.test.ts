/**
 * 상점 고증 보강 (docs/superpowers/plans/2026-12-11-shop-lore.md): 별의모래 on the way (a step's find, a flee's drop),
 * the legendary meetings at the next wild meeting, move evolutions by knowing the move.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createPokedex } from '../server/pokedex.js'
import { FLEE_DUST, WALK_DUST } from '../server/shop.js'

const S = (id: number, ko: string, tier: string, evolvesFrom: number | null, extra = {}) => ({ id, ko, types: ['normal'], tier, captureRate: 255, evolvesFrom, ...extra })
const SPECIES = [
  S(16, '구구', 'common', null), S(19, '꼬렛', 'common', null),
  S(144, '프리져', 'sub', null), S(145, '썬더', 'sub', null),
  S(150, '뮤츠', 'legendary', null), S(249, '루기아', 'legendary', null),
  S(193, '왕자리', 'common', null), S(469, '메가자리', 'common', 193, { evolveLevel: 30, evolveHow: 'level-up', evolveMove: 246 }),
]
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
function setup(next: () => number) {
  const dir = mkdtempSync(join(tmpdir(), 'lore-')); dirs.push(dir)
  let t = new Date('2026-12-11T10:00:00').getTime()
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, broadcast: () => {}, now: () => t, random: () => next() })
  dex.publicState(); (dex as any)._state().attendedOn = '2026-12-11'
  const st = (dex as any)._state()
  st.mons.p = { uid: 'p', dex: 19, steps: 0, evos: 0, shiny: false, how: 'wild', place: 'x', at: 1, metLevel: 5, workMs: 0 }; st.box.push('p')
  st.dust.push({ id: 'g', n: 1000000, u: 10, why: 'test', at: 0 })
  dex.noteEvent({ type: 'session_started', sessionId: 's1' }, {})
  const step = () => { t += 10 * 60_000; dex.noteEvent({ type: 'agent_working', sessionId: 's1', tool: 'Edit' }, {}); dex.tick() }
  return { dex, st, step }
}

describe('별의모래 on the way', () => {
  it('a step that meets nothing now and then finds some (the same roll: meetings keep their odds)', () => {
    let r = 0.011 // past ENCOUNTER_PER_STEP 0.01, under it + WALK_DUST_ODDS 0.002
    const { st, step } = setup(() => r)
    step()
    const find = st.log.find((e: any) => e.kind === 'find')
    expect(find).toBeTruthy()
    expect(find.dust).toBeGreaterThanOrEqual(WALK_DUST[0])
    expect(find.dust).toBeLessThanOrEqual(WALK_DUST[1])
    expect(st.dust.some((e: any) => e.why === 'walk' && e.n === find.dust)).toBe(true)
    r = 0.5
    const before = st.log.length
    step()
    expect(st.log.slice(before).some((e: any) => e.kind === 'find')).toBe(false)
  })
  it('one that gets away drops a little; a catch drops none', () => {
    let rolls: number[] = []
    const { st, step } = setup(() => (rolls.length ? rolls.shift()! : 0.99))
    rolls = [0.005] // the step meets one; every roll after is high: a common, and the catch fails
    step()
    const flee = st.log.find((e: any) => e.kind === 'flee')
    expect(flee).toBeTruthy()
    expect(flee.dust).toBeGreaterThanOrEqual(FLEE_DUST[0])
    expect(flee.dust).toBeLessThanOrEqual(FLEE_DUST[1])
    expect(st.dust.some((e: any) => e.why === 'flee')).toBe(true)
  })
})

describe('the legendary meetings, at the next wild meeting', () => {
  it('굴레의항아리: the chosen legendary comes through the ring and is caught; the pity counters stay', () => {
    const { dex, st, step } = setup(() => 0.005)
    expect(dex.buy('ring', { dex: 16 })).toEqual({ ok: false, reason: 'not-legendary' })
    expect(dex.buy('ring', { dex: 249 }).ok).toBe(true)
    expect(dex.buy('flute', {})).toEqual({ ok: false, reason: 'waiting' })
    expect(st.log.some((e: any) => e.id === 249 && e.kind === 'catch')).toBe(false) // not on the spot
    const since = st.sinceLegend
    step()
    const met = st.log.find((e: any) => e.kind === 'catch' && e.id === 249)
    expect(met).toMatchObject({ shop: 'ring', place: '@ring', tier: 'legendary' })
    expect(st.sinceLegend).toBe(since)
    expect(st.shopFx.ring).toBeUndefined()
  })
  it('무한의피리: an uncaught sub-legendary at a 환상의 장소; got away, it comes once more', () => {
    const { dex, st, step } = setup(() => 0.005)
    st.caught[144] = { count: 1, firstAt: 1 }
    expect(dex.buy('flute', {}).ok).toBe(true)
    expect(dex.publicState().shopFx.flute).toEqual({ tries: 2 })
    step()
    const first = st.log.filter((e: any) => e.place === '@mirage')
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ id: 145, tier: 'sub', shop: 'flute' })
    expect(st.shopFx.flute).toBeUndefined() // caught (random 0.005 < 0.5): done
  })
})

describe('무한의피리, got away', () => {
  it('the next wild meeting is the mirage spot again; then it is spent', () => {
    let rolls: number[] = []
    const { dex, st, step } = setup(() => (rolls.length ? rolls.shift()! : 0.99))
    expect(dex.buy('flute', {}).ok).toBe(true)
    rolls = [0.005, 0.1, 0.99, 0.99] // meet, which one, not shiny, the catch fails
    step()
    expect(st.log.filter((e: any) => e.place === '@mirage').map((e: any) => e.kind)).toEqual(['flee'])
    expect(st.shopFx.flute).toEqual({ tries: 1 })
    rolls = [0.005, 0.1, 0.99, 0.99]
    step()
    expect(st.log.filter((e: any) => e.place === '@mirage').map((e: any) => e.kind)).toEqual(['flee', 'flee'])
    expect(st.shopFx.flute).toBeUndefined()
    rolls = [0.005]
    step()
    expect(st.log.filter((e: any) => e.place === '@mirage')).toHaveLength(2) // back to the wild
  })
})

describe('move evolutions', () => {
  it('a level-up while it knows the move evolves it; 하트비늘 teaches it early', () => {
    const { dex, st } = setup(() => 0.99)
    st.mons.y = { uid: 'y', dex: 193, steps: 0, evos: 0, shiny: false, how: 'wild', place: 'x', at: 1, metLevel: 40, workMs: 0 }; st.box.push('y')
    // 왕자리 learns 원시의힘 at 33: at 41 it knows it (among its last four?) — a candy's level-up evolves it if so
    const knows = dex.buy('heartScale', { uid: 'y' })
    const ancientListed = knows.ok === false && knows.reason === 'pick-move' && knows.moves.some((m: any) => m.id === 246)
    expect(dex.buy('candy', { uid: 'y' }).ok).toBe(true)
    if (ancientListed) {
      // forgotten by 40 (four newer moves): no evolution by level; remembering it evolves it at once
      expect(st.mons.y.dex).toBe(193)
      expect(dex.buy('heartScale', { uid: 'y', move: 246 }).ok).toBe(true)
    }
    expect(st.mons.y.dex).toBe(469)
  })
})
