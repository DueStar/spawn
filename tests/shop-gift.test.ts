/** 상점 › 이상한소포 (plan Phase D): the mythical chosen arrives as a gift, in a Cherish Ball, no battle */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createPokedex, BOX_LIMIT } from '../server/pokedex.js'

const S = (id: number, ko: string, tier: string) => ({ id, ko, types: ['psychic'], tier, captureRate: 45, evolvesFrom: null })
const SPECIES = [S(19, '꼬렛', 'common'), S(150, '뮤츠', 'legendary'), S(151, '뮤', 'mythical'), S(251, '세레비', 'mythical')]
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'gift-')); dirs.push(dir)
  const dex = createPokedex({ file: join(dir, 'p.json'), species: SPECIES, broadcast: () => {}, now: () => 1_800_000_000_000, random: () => 0.5 })
  dex.publicState()
  const st = (dex as any)._state()
  st.dust.push({ id: 'g', n: 700000, u: 10, why: 'test', at: 0 })
  return { dex, st }
}

describe('이상한소포', () => {
  it('the mythical chosen arrives, 30,000 spent', () => {
    const { dex, st } = setup()
    expect(dex.buy('gift', { dex: 151 }).ok).toBe(true)
    const m = Object.values(st.mons).find((x: any) => x.dex === 151) as any
    expect(m).toMatchObject({ how: 'mystery', place: '@gift', ball: 'cherish-ball' })
    expect(st.box).toContain(m.uid)
    expect(st.caught[151].count).toBe(1)
    expect(st.log.at(-1)).toMatchObject({ kind: 'gift', id: 151, newSpecies: true })
    expect(dex.publicState().dust.balance).toBe(400000)
  })
  it('only a mythical; not into a full box; not when short', () => {
    const { dex, st } = setup()
    expect(dex.buy('gift', { dex: 150 })).toEqual({ ok: false, reason: 'not-mythical' })
    expect(dex.buy('gift', {})).toEqual({ ok: false, reason: 'not-mythical' })
    const box = st.box; st.box = Array.from({ length: BOX_LIMIT }, (_, i) => `x${i}`)
    expect(dex.buy('gift', { dex: 251 })).toEqual({ ok: false, reason: 'box-full' })
    st.box = box
    dex.buy('gift', { dex: 251 }); dex.buy('gift', { dex: 151 })
    expect(dex.buy('gift', { dex: 151 })).toEqual({ ok: false, reason: 'short' })
  })
})
