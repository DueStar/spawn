import { describe, expect, it } from 'vitest'
import * as server from '../server/shop.js'
import { DUST, EGG_STEPS, EVO_ITEMS, EVO_PRICE, PRICES, SHINY_DUST, dustRange, dustRangeOf, DUP_DEFAULT, isPrecious, pickDuplicates, readDupOptions } from '../src/shop'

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
    // (a lone Pokémon beside a shiny of its kind stays: the shiny is not counted)
    expect(pickDuplicates(mons, new Set(['a3']))).toEqual(['a1', 'a4'])
    const all = { sub: false, legendary: false, mythical: false, shiny: false }
    expect(pickDuplicates(mons, new Set(), { keep: 2, first: 'low', skip: DUP_DEFAULT.skip })).toEqual(['a1', 'a4'])
    expect(pickDuplicates(mons, new Set(), { keep: 1, first: 'high', skip: DUP_DEFAULT.skip })).toEqual(['a1', 'a2', 'a3'])
    // nothing left out: the shiny is the one that stays, and a legendary's repeat goes
    expect(pickDuplicates(mons, new Set(['a3']), { keep: 1, first: 'low', skip: all })).toEqual(['a1', 'a4', 'b1', 'c1'])
    // the best one works: it is the one that stays
    expect(pickDuplicates(mons, new Set(['a2']))).toEqual(['a1', 'a3', 'a4'])
    const subs = [m('s1', 144, 50, { tier: 'sub' }), m('s2', 144, 40, { tier: 'sub' })]
    expect(pickDuplicates(subs, new Set())).toEqual([])
    expect(pickDuplicates(subs, new Set(), { ...DUP_DEFAULT, skip: { ...DUP_DEFAULT.skip, sub: false } })).toEqual(['s2'])
    expect(isPrecious(subs[0])).toBe(true)
  })
  it('its options are remembered, and odd ones fall back', () => {
    expect(readDupOptions(null)).toEqual(DUP_DEFAULT)
    expect(readDupOptions('{broken')).toEqual(DUP_DEFAULT)
    expect(readDupOptions('{"keep":0,"first":"x"}')).toEqual(DUP_DEFAULT)
    const o = { keep: 3, first: 'high' as const, skip: { sub: false, legendary: true, mythical: true, shiny: false } }
    expect(readDupOptions(JSON.stringify(o))).toEqual(o)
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
  it('the Scarlet/Violet art where it exists (as the Pokémon icons), smooth stand-ins for the rest; a new cache, the page asks anew', async () => {
    const { ITEM_ART, ITEM_CACHE } = await import('../server/sprites.js')
    const SV = 'https://www.serebii.net/itemdex/sprites/sv/'
    for (const n of ['rare-candy', 'fire-stone', 'stardust', 'honey', 'prison-bottle', 'gimmighoul-coin']) expect(ITEM_ART[n]).toBe(`${SV}${n.replace(/-/g, '')}.png`)
    expect(ITEM_ART['meltan-candy']).toBe(`${SV}exp.candyl.png`)
    expect(ITEM_ART['eon-flute']).toBe('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/dream-world/blue-flute.png')
    expect(ITEM_ART['heart-scale']).toBe('https://www.serebii.net/itemdex/sprites/pgl/heartscale.png')
    for (const url of Object.values(ITEM_ART) as string[]) expect(url).toMatch(/^https:\/\/(www\.serebii\.net|raw\.githubusercontent\.com)\//)
    expect(ITEM_CACHE).toBe('items-sv')
    // a picture that failed (the first visit fetches all 36 at once, a flaky line drops some) asks again, a few times
    const art = (await import('node:fs')).readFileSync(require('node:path').join(__dirname, '../src/components/ItemArt.tsx'), 'utf8')
    expect(art).toMatch(/onError/)
    expect(art).toMatch(/RETRIES = \d/)
    const sprites = (await import('node:fs')).readFileSync(require('node:path').join(__dirname, '../server/sprites.js'), 'utf8')
    expect(sprites).toMatch(/ITEM_FETCHES = \d/)
    const shop = (await import('node:fs')).readFileSync(require('node:path').join(__dirname, '../src/components/ShopView.tsx'), 'utf8')
    expect(shop).not.toMatch(/sprites\/items\/[^'"`]*\.png['"`]/)
  })
})
