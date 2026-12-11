/**
 * 별의모래 (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): a released Pokémon leaves some behind, a range
 * per tier and random within it (shiny ×10); the save keeps it as a ledger so two PCs merging never count it twice.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DUST, dustRange, rollDust, dustBalance, mergeDust } from '../server/shop.js'
import { createPokedex } from '../server/pokedex.js'
import { mergeGames } from '../server/merge.js'

const S = (id: number, ko: string, tier: string) => ({ id, ko, types: ['normal'], tier, captureRate: 45, evolvesFrom: null })
const SPECIES = [S(1, '이상해씨', 'rare'), S(4, '파이리', 'rare'), S(7, '꼬부기', 'rare'), S(10, '캐터피', 'common'), S(144, '프리져', 'sub'), S(150, '뮤츠', 'legendary'), S(151, '뮤', 'mythical')]
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
function setup(r = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'dust-')); dirs.push(dir)
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, broadcast: () => {}, now: () => new Date('2026-12-11T10:00:00').getTime(), random: () => r })
  dex.publicState(); (dex as any)._state().attendedOn = '2026-12-11'
  const st = (dex as any)._state()
  const put = (uid: string, d: number, shiny = false) => { st.mons[uid] = { uid, dex: d, steps: 0, evos: 0, shiny, how: 'wild', place: 'x', at: 1 }; st.box.push(uid) }
  return { dex, st, put }
}

describe('별의모래', () => {
  it('a range per tier, ×10 for a shiny', () => {
    expect(DUST).toEqual({ common: [10, 30], rare: [30, 60], sub: [100, 200], legendary: [300, 500], mythical: [500, 800] })
    expect(dustRange('rare', true)).toEqual([300, 600])
    expect(rollDust('common', false, () => 0)).toBe(10)
    expect(rollDust('common', false, () => 0.9999)).toBe(30)
    expect(rollDust('legendary', true, () => 0)).toBe(3000)
  })
  it('a release leaves one ledger entry and says how much', () => {
    const { dex, st, put } = setup(0)
    put('a', 10)
    const r = dex.release('a')
    expect(r).toEqual({ ok: true, dust: 10 })
    expect(st.dust).toHaveLength(1)
    expect(st.dust[0]).toMatchObject({ n: 10, why: 'release', dex: 10 })
    expect(dex.publicState().dust).toEqual({ balance: 10 })
    expect(dex.publicState().log.at(-1)).toMatchObject({ kind: 'release', dust: 10 })
  })
  it('releasing many: busy ones stay, shiny / legendary / mythical ask first', () => {
    const { dex, put } = setup(0)
    dex.noteEvent({ type: 'session_started', sessionId: 's1' }, {})
    const working = dex.publicState().assign.s1
    put('c', 10); put('sh', 4, true); put('lg', 150)
    const asked = dex.releaseMany(['c', 'sh', 'lg', working])
    expect(asked).toMatchObject({ ok: false, reason: 'ask', ask: ['sh', 'lg'] })
    expect(dex.publicState().box).toContain('c') // nothing went
    const r = dex.releaseMany(['c', 'sh', 'lg', working, 'nope'], { sure: true })
    expect(r.ok).toBe(true)
    expect(r.released).toEqual(['c', 'sh', 'lg'])
    expect(r.kept).toEqual([{ uid: working, reason: 'busy' }, { uid: 'nope', reason: 'unknown-pokemon' }])
    expect(r.dust).toBe(10 + 300 + 300)
    expect(dex.publicState().dust.balance).toBe(610)
  })
  it('the ledger merges by id: an entry on both sides counts once', () => {
    const a = [{ id: 'x', n: 3, why: 'release', at: 1 }, { id: 'y', n: 5, why: 'release', at: 2 }]
    const b = [{ id: 'y', n: 5, why: 'release', at: 2 }, { id: 'z', n: -4, why: 'buy', at: 3 }]
    expect(dustBalance(mergeDust(a, b))).toBe(4)
    expect(mergeDust(a, b).map(e => e.id)).toEqual(['x', 'y', 'z'])
    expect(dustBalance(undefined)).toBe(0)
    expect(dustBalance([{ id: 'q', n: 'bad' } as any])).toBe(0)
  })
  it('the cloud merge carries the ledger, once', () => {
    const { dex, put } = setup(0)
    put('a', 10); dex.release('a')
    const local = dex.exportState()
    const remote = { ...JSON.parse(JSON.stringify(local)), dust: [...local.dust, { id: 'other', n: 6, why: 'release', at: 5 }] }
    expect(dustBalance(mergeGames(local, remote).dust)).toBe(16)
  })
})
