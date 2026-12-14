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
  S(29, '니드런♀', 'common', null, ['poison']), S(30, '니드리나', 'common', 29, ['poison'], { evolveLevel: 16, evolveHow: 'level' }),
  S(31, '니드퀸', 'common', 30, ['poison'], { evolveLevel: 40, evolveHow: 'use-item', evolveItems: ['moon-stone'] }),
  S(32, '불꽃니드', 'common', 30, ['poison'], { evolveLevel: 40, evolveHow: 'use-item', evolveItems: ['fire-stone', 'moon-stone'] }),
  S(280, '랄토스', 'common', null, ['psychic']), S(281, '킬리아', 'common', 280, ['psychic'], { evolveLevel: 20, evolveHow: 'level' }),
  S(475, '엘레이드', 'common', 281, ['psychic'], { evolveLevel: 30, evolveHow: 'use-item', evolveItems: ['dawn-stone'], evolveGender: 2 }),
  S(172, '피츄', 'common', null, ['electric']), S(25, '피카츄', 'common', 172, ['electric'], { evolveLevel: 30, evolveHow: 'level-up', evolveFriend: true }),
  S(193, '왕자리', 'common', null, ['bug']), S(469, '메가자리', 'common', 193, ['bug'], { evolveLevel: 30, evolveHow: 'level-up', evolveMove: 246 }),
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
  const give = (n: number) => st.dust.push({ id: `g${st.dust.length}`, n: n * 10, u: 10, why: 'test', at: 0 }) // (in the old units: ×10)
  return { dex, st, put, give, tick: (ms: number) => { t += ms } }
}

describe('도움 아이템', () => {
  it('refused when short, nothing spent', () => {
    const { dex, put, give } = setup()
    put('a', 10); give(99)
    expect(dex.buy('candy', { uid: 'a' })).toEqual({ ok: false, reason: 'short' })
    expect(dex.publicState().dust.balance).toBe(990)
  })
  it('이상한사탕: one level up, 100 spent, evolves when that level is its evolution level', () => {
    const { dex, st, put, give } = setup()
    put('a', 10, { metLevel: 6 }); give(250)
    const r = dex.buy('candy', { uid: 'a' })
    expect(r.ok).toBe(true)
    expect(st.mons.a.dex).toBe(11) // level 7: 캐터피 → 단데기
    expect(dex.publicState().dust.balance).toBe(1500)
    put('b', 16, { metLevel: 100 })
    expect(dex.buy('candy', { uid: 'b' })).toEqual({ ok: false, reason: 'max-level' })
    expect(dex.buy('candy', { uid: 'zzz' })).toEqual({ ok: false, reason: 'unknown-pokemon' })
    expect(dex.publicState().dust.balance).toBe(1500)
  })
  it('진화 아이템: only the Pokémon its item evolves; asks for the Pokémon, then the form; refused before paying', () => {
    const { dex, st, put, give } = setup()
    put('a', 10); put('e', 133); put('n', 30); give(1000)
    expect(dex.buy('evo', { item: 'nope' })).toEqual({ ok: false, reason: 'unknown-item' })
    expect(dex.buy('evo', { item: 'fire-stone' })).toEqual({ ok: false, reason: 'pick-mon', uids: ['n'] }) // (no 부스터 in this list)
    expect(dex.buy('evo', { item: 'water-stone', uid: 'a' })).toEqual({ ok: false, reason: 'cannot-evolve' })
    expect(dex.buy('evo', { item: 'moon-stone' })).toEqual({ ok: false, reason: 'pick-mon', uids: ['n'] })
    expect(dex.buy('evo', { item: 'dusk-stone' })).toEqual({ ok: false, reason: 'no-one' })
    expect(dex.publicState().dust.balance).toBe(10000)
    expect(dex.publicState().shopCan.evo).toMatchObject({ 'water-stone': 1, 'thunder-stone': 1, 'fire-stone': 1, 'moon-stone': 1 })
    expect(dex.buy('evo', { item: 'thunder-stone', uid: 'e' }).ok).toBe(true)
    expect(st.mons.e.dex).toBe(135)
    expect(dex.publicState().dust.balance).toBe(7000)
    // a branch by one item asks which form
    expect(dex.buy('evo', { item: 'moon-stone', uid: 'n' })).toMatchObject({ ok: false, reason: 'pick', options: [31, 32] })
    expect(dex.buy('evo', { item: 'moon-stone', uid: 'n', to: 32 }).ok).toBe(true)
    expect(st.mons.n.dex).toBe(32)
  })
  it('stones never work by level: a stone species waits for its stone; a gender one only for that gender', () => {
    const { dex, st, put, give } = setup()
    put('s', 30, { metLevel: 80 }) // far past 30 / 40
    put('m', 281, { metLevel: 40, gender: 'female' })
    give(1000)
    expect(dex.buy('candy', { uid: 's' }).ok).toBe(true) // a level-up: no evolution comes of it
    expect(dex.buy('evo', { item: 'dawn-stone' })).toEqual({ ok: false, reason: 'no-one' })
    st.mons.m.gender = 'male'
    expect(dex.buy('evo', { item: 'dawn-stone' })).toEqual({ ok: false, reason: 'pick-mon', uids: ['m'] })
    expect(st.mons.s.dex).toBe(30)
  })
  it('평온의방울: friendship maxed, a friendship evolution now; nothing to do elsewhere', () => {
    const { dex, st, put, give } = setup()
    put('p', 172); put('c', 10); give(1000)
    expect(dex.buy('sootheBell', {})).toEqual({ ok: false, reason: 'pick-mon', uids: ['p'] })
    expect(dex.buy('sootheBell', { uid: 'c' })).toEqual({ ok: false, reason: 'cannot-evolve' })
    expect(dex.buy('sootheBell', { uid: 'p' }).ok).toBe(true)
    expect(st.mons.p.dex).toBe(25)
    expect(st.mons.p.friend).toBe(true)
  })
  it('하트비늘: lists what it can remember, keeps the one chosen; a move evolution happens then', () => {
    const { dex, st, put, give } = setup()
    put('y', 193); give(1000) // 왕자리 (Yanma) at level 5: does not know 원시의힘 (246) yet
    const r = dex.buy('heartScale', { uid: 'y' })
    expect(r).toMatchObject({ ok: false, reason: 'pick-move' })
    const ancient = r.moves.find((m: any) => m.id === 246)
    expect(ancient).toMatchObject({ n: ['원시의힘', 'Ancient Power', expect.any(String)], lv: 33 })
    expect(ancient).not.toHaveProperty('evolves') // no hints: which move evolves it is the player's to know
    expect(dex.buy('heartScale', { uid: 'y', move: 99999 })).toEqual({ ok: false, reason: 'bad-move' })
    expect(dex.buy('heartScale', { uid: 'y', move: 246 }).ok).toBe(true)
    expect(st.mons.y.moves).toEqual([246])
    expect(st.mons.y.dex).toBe(469)
  })
  it('볼 고르기: the next catch comes in it; never the Master Ball', () => {
    const { dex, put, give } = setup()
    put('a', 10); give(1000)
    expect(dex.buy('ball', { ball: 'master-ball' })).toEqual({ ok: false, reason: 'bad-ball' })
    expect(dex.buy('ball', { ball: 'luxury-ball' }).ok).toBe(true)
    expect(dex.publicState().shopFx).toMatchObject({ ball: 'luxury-ball' })
  })
  it('만남파워 and 반짝파워 count down per encounter', () => {
    const { dex, st, give, tick, put } = setup(() => 0.005)
    give(10000); put('p', 19)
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
    give(3000)
    dex.buy('sparkle', {})
    const buys = st.dust.filter((e: any) => e.n < 0)
    expect(buys).toHaveLength(1)
    expect(buys[0]).toMatchObject({ n: -20000, u: 10, why: 'sparkle' })
    const local = dex.exportState()
    const remote = { ...JSON.parse(JSON.stringify(local)), shopFx: { sparkle: 3 } }
    const m = mergeGames(local, remote)
    expect(dustBalance(m.dust)).toBe(10000)
    expect(m.shopFx).toEqual(local.shopFx)
  })
})
