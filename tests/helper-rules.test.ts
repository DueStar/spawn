/**
 * 진화하지 않기 (a Pokémon's own switch, the Everstone's way) and the subagent helper rules
 * (설정 › 세션 › 서브에이전트 조력자: who goes first, who may go, and no evolving while helping).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createPokedex, levelFrom, minutesForLevel } from '../server/pokedex.js'
import { readHelperRules, HELPER_RULES } from '../server/helperRules.js'

const S = (id: number, ko: string, evolvesFrom: number | null, evolveLevel?: number) =>
  ({ id, ko, types: ['normal'], tier: 'common', captureRate: 255, evolvesFrom, ...(evolveLevel ? { evolveLevel } : {}) })
const SPECIES = [S(1, '이상해씨', null), S(2, '이상해풀', 1, 16), S(3, '이상해꽃', 2, 32), S(19, '꼬렛', null), S(20, '레트라', 19, 20)]

const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

/** One session (s1) out with a partner; the box's other Pokémon are only the ones given */
function setup(rules: any = undefined, box: Record<string, { dex: number; level: number; noEvolve?: boolean }> = {}) {
  let t = new Date('2026-11-06T14:00:00').getTime()
  const dir = mkdtempSync(join(tmpdir(), 'helper-rules-'))
  dirs.push(dir)
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, broadcast: () => {}, random: () => 0, now: () => t, ...(rules ? { helperRules: () => rules } : {}) })
  dex.publicState(); (dex as any)._state().attendedOn = '2026-11-06'
  const st = (dex as any)._state()
  dex.noteEvent({ type: 'session_started', sessionId: 's1' }, {})
  const partner = dex.publicState().assign.s1
  st.box = st.box.filter((u: string) => u === partner)
  for (const [uid, m] of Object.entries(box)) {
    // just short of the next level: one more minute of work levels it up
    st.mons[uid] = { uid, dex: m.dex, steps: 0, evos: 0, shiny: false, how: 'wild', place: 'x', at: 0, metLevel: m.level, workMs: minutesForLevel(m.level) * 60000 - 30_000, ...(m.noEvolve ? { noEvolve: true } : {}) }
    st.box.push(uid)
  }
  const step = (agentId?: string) => { t += 60_000; dex.noteEvent({ type: 'agent_working', sessionId: 's1', tool: 'Edit', ...(agentId ? { agentId } : {}) }, {}) }
  return { dex, st, partner, step }
}

describe('helper rules', () => {
  it('the defaults: random, everyone, no evolving while helping; a bad settings file falls back to them', () => {
    expect(HELPER_RULES).toEqual({ order: 'random', only: 'all', noEvolve: true })
    expect(readHelperRules(undefined)).toEqual(HELPER_RULES)
    expect(readHelperRules(join(tmpdir(), 'no-such-settings.json'))).toEqual(HELPER_RULES)
  })

  it('level high first / low first', () => {
    const box = { a: { dex: 19, level: 10 }, b: { dex: 19, level: 40 }, c: { dex: 19, level: 25 } }
    const hi = setup({ order: 'high', only: 'all', noEvolve: true }, box)
    hi.step('ag1')
    expect(hi.dex.publicState().helpers).toEqual({ s1: ['b'] })
    const lo = setup({ order: 'low', only: 'all', noEvolve: true }, box)
    lo.step('ag1')
    expect(lo.dex.publicState().helpers).toEqual({ s1: ['a'] })
  })

  it('final forms only / not yet evolved only; none fits: no helper, the partner works it', () => {
    const box = { base: { dex: 1, level: 10 }, last: { dex: 3, level: 40 } }
    const fin = setup({ order: 'random', only: 'final', noEvolve: true }, box)
    fin.step('ag1')
    expect(fin.dex.publicState().helpers).toEqual({ s1: ['last'] })
    const yet = setup({ order: 'random', only: 'unevolved', noEvolve: true }, box)
    yet.step('ag1')
    expect(yet.dex.publicState().helpers).toEqual({ s1: ['base'] })
    const none = setup({ order: 'random', only: 'final', noEvolve: true }, { base: { dex: 1, level: 10 } })
    const before = none.st.mons[none.partner].steps
    none.step('ag1')
    expect(none.dex.publicState().helpers).toEqual({})
    expect(none.st.mons[none.partner].steps).toBe(before + 1)
  })

  it('a helper levels up past its evolution level but does not evolve (the default); with it off, it does', () => {
    const keep = setup(undefined, { h: { dex: 19, level: 20 } })
    keep.step('ag1'); keep.step('ag1')
    expect(keep.st.mons.h.dex).toBe(19)
    expect(keep.st.mons.h.workMs).toBeGreaterThanOrEqual(minutesForLevel(20) * 60000)
    const grow = setup({ order: 'random', only: 'all', noEvolve: false }, { h: { dex: 19, level: 20 } })
    grow.step('ag1'); grow.step('ag1')
    expect(grow.st.mons.h.dex).toBe(20)
  })
})

describe('진화하지 않기', () => {
  it('switched on, it levels up without evolving; switched off, it evolves at its next level-up', () => {
    const { dex, st, step } = setup(undefined, { m: { dex: 19, level: 20 } })
    expect(dex.setNoEvolve('m', true)).toEqual({ ok: true })
    expect(dex.publicState().mons.m.noEvolve).toBe(true)
    const sid = 's2'
    dex.noteEvent({ type: 'session_started', sessionId: sid }, {})
    dex.swap(sid, 'm')
    const go = () => { step(); dex.noteEvent({ type: 'agent_working', sessionId: sid, tool: 'Edit' }, {}) }
    go(); go()
    expect(st.mons.m.dex).toBe(19)
    expect(dex.setNoEvolve('m', false)).toEqual({ ok: true })
    expect(dex.publicState().mons.m.noEvolve).toBeUndefined()
    go()
    expect(st.mons.m.dex).toBe(19) // not before its next level-up
    const { into, need } = levelFrom(st.mons.m.metLevel, st.mons.m.workMs) // just short of the next level again
    st.mons.m.workMs += (need! - into) * 60000 - 30_000
    go()
    expect(st.mons.m.dex).toBe(20)
  })

  it('a 이상한사탕 levels it up without evolving; a stone is the trainer\'s own choice and still works', () => {
    const { dex, st } = setup(undefined, { m: { dex: 19, level: 20 } })
    st.dust = [{ id: 'gift', n: 1_000_000, u: 1, why: 'test', at: 0 }]
    dex.setNoEvolve('m', true)
    expect(dex.buy('candy', { uid: 'm' })).toMatchObject({ ok: true })
    expect(st.mons.m.dex).toBe(19)
  })

  it('refuses an unknown Pokémon', () => {
    const { dex } = setup()
    expect(dex.setNoEvolve('nope', true)).toEqual({ ok: false, reason: 'unknown-pokemon' })
  })
})
