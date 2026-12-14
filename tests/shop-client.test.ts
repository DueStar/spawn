import { describe, expect, it } from 'vitest'
import * as server from '../server/shop.js'
import { DUST, EGG_STEPS, EVO_ITEMS, EVO_PRICE, PRICES, SHINY_DUST, dustRange, dustRangeOf, pickDuplicates } from '../src/shop'

describe('the page\'s 별의모래 table', () => {
  it('is the server\'s', () => {
    expect(DUST).toEqual(server.DUST)
    expect(PRICES).toEqual(server.PRICES)
    expect(SHINY_DUST).toBe(server.SHINY_DUST)
    expect(EGG_STEPS).toEqual(server.EGG_STEPS)
    expect(EVO_PRICE).toEqual(server.EVO_PRICE)
    expect(Object.fromEntries(Object.entries(EVO_ITEMS).map(([k, v]) => [k, v.kind]))).toEqual(server.EVO_ITEMS)
  })
  it('sums the range of several', () => {
    expect(dustRange('sub', false)).toEqual([1000, 2000])
    expect(dustRangeOf([{ tier: 'common', shiny: false }, { tier: 'rare', shiny: true }])).toEqual([3100, 6300])
  })
  it('겹친 포켓몬 고르기 keeps the best of each species and never picks working, shiny or legendary ones', () => {
    const m = (uid: string, dex: number, level: number, extra: Partial<{ shiny: boolean; tier: any; steps: number }> = {}) =>
      ({ uid, dex, level, shiny: false, tier: 'common' as const, steps: 0, ...extra })
    const mons = [
      m('a1', 10, 5), m('a2', 10, 9), m('a3', 10, 7), m('a4', 10, 3),
      m('b1', 16, 4), m('b2', 16, 4, { shiny: true }),
      m('c1', 150, 50, { tier: 'legendary' }), m('c2', 150, 60, { tier: 'legendary' }),
      m('d1', 19, 3),
    ]
    expect(pickDuplicates(mons, new Set(['a3']))).toEqual(['a1', 'a4', 'b1'])
  })
})

describe('the shop\'s pictures', () => {
  it('every item picture is one server/sprites.js fetches (never a file in the repository)', async () => {
    const { ITEM_ART } = await import('../server/sprites.js')
    const src = (await import('node:fs')).readFileSync(require('node:path').join(__dirname, '../src/components/ShopView.tsx'), 'utf8')
    const names = [...src.matchAll(/item: '([a-z-]+)' \}/g)].map(m => m[1])
    expect(names.length).toBeGreaterThanOrEqual(4)
    for (const n of [...names, 'stardust']) expect(ITEM_ART).toHaveProperty(n)
    expect((await import('node:fs')).existsSync(require('node:path').join(__dirname, '../public/sprites/items'))).toBe(false)
  })
})
