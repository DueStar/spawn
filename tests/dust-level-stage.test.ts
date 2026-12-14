/**
 * 별의모래 by level and evolution stage, units ×10, short numbers
 * (docs/superpowers/specs/2026-12-14-dust-level-stage-design.md).
 */
import { describe, expect, it } from 'vitest'
import * as server from '../server/shop.js'
import * as client from '../src/shop'

// a little dex: 1 → 2 → 3 (three stages), 4 → 5 (two), 6 alone (no evolution)
const DEX: Record<number, { from: number | null; next: boolean }> = {
  1: { from: null, next: true }, 2: { from: 1, next: true }, 3: { from: 2, next: false },
  4: { from: null, next: true }, 5: { from: 4, next: false }, 6: { from: null, next: false },
}
const lookup = (id: number) => DEX[id]

describe.each([['server', server], ['client', client]] as const)('%s', (_name, m) => {
  it('stage: depth in the line; a species with no evolution counts as second; unknown is first', () => {
    expect([1, 2, 3, 4, 5, 6].map(id => m.stageOf(id, lookup))).toEqual([1, 2, 3, 1, 2, 2])
    expect(m.stageOf(999, lookup)).toBe(1)
  })

  it('factor: × (1 + level/50) × [1, 1.25, 1.5]', () => {
    expect(m.dustFactor(5, 1)).toBeCloseTo(1.1)
    expect(m.dustFactor(50, 1)).toBeCloseTo(2)
    expect(m.dustFactor(100, 3)).toBeCloseTo(4.5)
    expect(m.dustFactor(22, 2)).toBeCloseTo(1.8)
    expect(m.dustFactor(undefined, 1)).toBe(1)
  })

  it('units ×10', () => {
    expect(m.DUST).toEqual({ common: [100, 300], rare: [300, 600], sub: [1000, 2000], legendary: [3000, 5000], mythical: [5000, 8000] })
    expect(m.PRICES.candy).toBe(1000)
    expect(m.PRICES.gift).toBe(300000)
    expect(m.EVO_PRICE).toEqual({ stone: 3000, tool: 5000, special: 10000 })
    expect(m.DUST_UNIT).toBe(10)
  })

  it('range: integers, level and stage and shiny applied (Review Focus 3)', () => {
    expect(m.dustRange('common', false, 50, 3)).toEqual([300, 900])
    expect(m.dustRange('mythical', true, 100, 2)).toEqual([187500, 300000])
    expect(m.dustRange('common', false)).toEqual([100, 300])
  })
})

describe('server only', () => {
  it('rollDust: integers within dustRange', () => {
    for (const r of [0, 0.37, 0.999]) {
      const n = server.rollDust('rare', false, () => r, 33, 2)
      const [lo, hi] = server.dustRange('rare', false, 33, 2)
      expect(Number.isInteger(n)).toBe(true)
      expect(n).toBeGreaterThanOrEqual(lo)
      expect(n).toBeLessThanOrEqual(hi)
    }
  })

  it('walk and flee ×10', () => {
    expect(server.WALK_DUST).toEqual([10, 50])
    expect(server.FLEE_DUST).toEqual([10, 50])
  })

  it('balance: old entries (no u) count ×10, new ones as they are (Review Focus 1)', () => {
    expect(server.dustBalance([{ id: 'a', n: 43 }])).toBe(430)
    expect(server.dustBalance([{ id: 'a', n: 43 }, { id: 'b', n: 100, u: 10 }, { id: 'c', n: -50, u: 10 }])).toBe(480)
  })

  it('merging an old ledger with a new one: each id once, at its own unit (Review Focus 2)', () => {
    const old = [{ id: 'a', n: 43, at: 1 }]
    const neu = [{ id: 'a', n: 43, at: 1 }, { id: 'b', n: 100, u: 10, at: 2 }]
    expect(server.dustBalance(server.mergeDust(old, neu))).toBe(530)
  })
})

describe('formatDust', () => {
  it.each([[0, '0'], [999, '999'], [1000, '1k'], [1234, '1.2k'], [9950, '9.9k'], [30000, '30k'], [123456, '123k'], [1_250_000, '1.2M'], [-1500, '-1.5k']])('%d → %s', (n, s) => {
    expect(client.formatDust(n)).toBe(s)
  })
})
