/**
 * 상점 › 도움 아이템 (docs/superpowers/plans/2026-12-11-stardust-shop.md Phase B): bought with 별의모래 (a negative
 * ledger entry), refused before paying when short or when it cannot work, the powers counting down per encounter.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createPokedex } from '../server/pokedex.js'
import { mergeGames } from '../server/merge.js'
import { dustBalance } from '../server/shop.js'

const S = (id: number, ko: string, tier: string, evolvesFrom: number | null, types = ['normal'], extra = {}) => ({ id, ko, types, tier, captureRate: 255, evolvesFrom, ...extra })
const SPECIES = [
  S(10, '캐터피', 'common', null, ['bug']), S(11, '단데기', 'common', 10, ['bug'], { evolveLevel: 7, evolveHow: 'level' }), S(12, '버터플', 'common', 11, ['bug'], { evolveLevel: 10, evolveHow: 'level' }),
  S(16, '구구', 'common', null, ['flying']), S(19, '꼬렛', 'common', null),
  S(133, '이브이', 'rare', null), S(134, '샤미드', 'rare', 133, ['water']), S(135, '쥬피썬더', 'rare', 133, ['electric']),
  S(150, '뮤츠', 'legendary', null, ['psychic']),
]
const BALLS = [{ id: 'poke-ball', weight: 10, tier: 'basic' }, { id: 'great-ball', weight: 5, tier: 'basic' }, { id: 'master-ball', weight: 0.1, tier: 'rare' }, { id: 'luxury-ball', weight: 1, tier: 'rare' }]
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
function setup(rand: () => number = () => 0.5) {
  const dir = mkdtempSync(join(tmpdir(), 'items-')); dirs.push(dir)
  let t = new Date('2026-12-11T10:00:00').getTime()
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, balls: BALLS, broadcast: () => {}, now: () => t, random: rand })
  dex.publicState(); (dex as any)._state().attendedOn = '2026-12-11'
  const st = (dex as any)._state()
  const put = (uid: string, d: number, extra = {}) => { st.mons[uid] = { uid, dex: d, steps: 0, evos: 0, shiny: false, how: 'wild', place: 'x', at: 1, metLevel: 5, workMs: 0, ...extra }; st.box.push(uid) }
  const give = (n: number) => st.dust.push({ id: `g${st.dust.length}`, n, why: 'test', at: 0 })
  return { dex, st, put, give, tick: (ms: number) => { t += ms } }
}

describe('도움 아이템', () => {
  it('refused when short, nothing spent', () => {
    const { dex, put, give } = setup()
    put('a', 10); give(9)
    expect(dex.buy('candy', { uid: 'a' })).toEqual({ ok: false, reason: 'short' })
    expect(dex.publicState().dust.balance).toBe(9)
  })
  it('이상한사탕: one level up, 10 spent, evolves when that level is its evolution level', () => {
    const { dex, st, put, give } = setup()
    put('a', 10, { metLevel: 6 }); give(25)
    const r = dex.buy('candy', { uid: 'a' })
    expect(r.ok).toBe(true)
    expect(st.mons.a.dex).toBe(11) // level 7: 캐터피 → 단데기
    expect(dex.publicState().dust.balance).toBe(15)
    put('b', 16, { metLevel: 100 })
    expect(dex.buy('candy', { uid: 'b' })).toEqual({ ok: false, reason: 'max-level' })
    expect(dex.buy('candy', { uid: 'zzz' })).toEqual({ ok: false, reason: 'unknown-pokemon' })
    expect(dex.publicState().dust.balance).toBe(15)
  })
  it('진화의 돌: evolves now; a final form is refused before paying; a branch asks which', () => {
    const { dex, st, put, give } = setup()
    put('a', 10); put('f', 12); put('e', 133); give(100)
    expect(dex.buy('stone', { uid: 'f' })).toEqual({ ok: false, reason: 'cannot-evolve' })
    expect(dex.buy('stone', { uid: 'a' }).ok).toBe(true)
    expect(st.mons.a.dex).toBe(11)
    expect(dex.buy('stone', { uid: 'e' })).toMatchObject({ ok: false, reason: 'pick', options: [134, 135] })
    expect(dex.buy('stone', { uid: 'e', to: 135 }).ok).toBe(true)
    expect(st.mons.e.dex).toBe(135)
    expect(dex.publicState().dust.balance).toBe(40)
  })
  it('볼 고르기: the next catch comes in it; never the Master Ball', () => {
    const { dex, put, give } = setup()
    put('a', 10); give(100)
    expect(dex.buy('ball', { ball: 'master-ball' })).toEqual({ ok: false, reason: 'bad-ball' })
    expect(dex.buy('ball', { ball: 'luxury-ball' }).ok).toBe(true)
    expect(dex.publicState().shopFx).toMatchObject({ ball: 'luxury-ball' })
  })
  it('만남파워 and 반짝파워 count down per encounter', () => {
    const { dex, st, give, tick, put } = setup(() => 0.005)
    give(1000); put('p', 19)
    expect(dex.buy('lure', { type: 'nope' })).toEqual({ ok: false, reason: 'bad-type' })
    expect(dex.buy('lure', { type: 'flying' }).ok).toBe(true)
    expect(dex.buy('sparkle', {}).ok).toBe(true)
    expect(dex.buy('ball', { ball: 'luxury-ball' }).ok).toBe(true)
    expect(dex.publicState().shopFx).toMatchObject({ lure: { type: 'flying', left: 10 }, sparkle: 10, ball: 'luxury-ball' })
    dex.noteEvent({ type: 'session_started', sessionId: 's1' }, {})
    const before = st.encounters
    for (let i = 0; i < 40 && st.encounters - before < 2; i++) { tick(10 * 60_000); dex.noteEvent({ type: 'agent_working', sessionId: 's1', tool: 'Edit' }, {}); dex.tick() }
    const met = st.encounters - before
    expect(met).toBeGreaterThan(0)
    expect(dex.publicState().shopFx.lure.left).toBe(10 - met)
    expect(dex.publicState().shopFx.sparkle).toBe(10 - met)
    const catches = st.log.filter((e: any) => e.kind === 'catch')
    expect(catches[0].ball).toBe('luxury-ball')
    expect(dex.publicState().shopFx.ball).toBeUndefined()
    if (catches[1]) expect(catches[1].ball).not.toBe('luxury-ball')
  })
  it('a purchase is one negative entry; two PCs merging keep it once; powers stay this PC\'s', () => {
    const { dex, st, give } = setup()
    give(300)
    dex.buy('sparkle', {})
    const buys = st.dust.filter((e: any) => e.n < 0)
    expect(buys).toHaveLength(1)
    expect(buys[0]).toMatchObject({ n: -200, why: 'sparkle' })
    const local = dex.exportState()
    const remote = { ...JSON.parse(JSON.stringify(local)), shopFx: { sparkle: 3 } }
    const m = mergeGames(local, remote)
    expect(dustBalance(m.dust)).toBe(100)
    expect(m.shopFx).toEqual(local.shopFx)
  })
})
