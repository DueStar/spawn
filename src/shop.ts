/**
 * The page's side of 별의모래 (server/shop.js holds the same table: tests/shop-client.test.ts keeps them equal):
 * the range a release would leave, and the box's "겹친 포켓몬 고르기".
 */
import type { Tier } from './pokedexStore'

export const DUST: Record<Tier, [number, number]> = { common: [10, 30], rare: [30, 60], sub: [100, 200], legendary: [300, 500], mythical: [500, 800] }
export const SHINY_DUST = 10
export const PRICES = {
  candy: 100, sootheBell: 500, heartScale: 300, ball: 200, sparkle: 2000, lure: 300,
  eggRandom: 400, eggType: 700, eggCommon: 500, eggRare: 1000,
  flute: 4000, ring: 15000, gift: 30000,
} as const
export const EVO_PRICE = { stone: 300, tool: 500, special: 1000 } as const
export type EvoKind = keyof typeof EVO_PRICE
/** The evolution items sold (server/shop.js EVO_ITEMS, kept equal by tests/shop-client.test.ts), with their names */
export const EVO_ITEMS: Record<string, { kind: EvoKind; name: string }> = {
  'fire-stone': { kind: 'stone', name: '불꽃의돌' }, 'water-stone': { kind: 'stone', name: '물의돌' },
  'thunder-stone': { kind: 'stone', name: '천둥의돌' }, 'leaf-stone': { kind: 'stone', name: '리프의돌' },
  'moon-stone': { kind: 'stone', name: '달의돌' }, 'sun-stone': { kind: 'stone', name: '태양의돌' },
  'shiny-stone': { kind: 'stone', name: '빛의돌' }, 'dusk-stone': { kind: 'stone', name: '어둠의돌' },
  'dawn-stone': { kind: 'stone', name: '각성의돌' }, 'ice-stone': { kind: 'stone', name: '얼음의돌' },
  'oval-stone': { kind: 'tool', name: '동글동글돌' }, 'razor-claw': { kind: 'tool', name: '예리한손톱' },
  'razor-fang': { kind: 'tool', name: '예리한이빨' }, 'sweet-apple': { kind: 'tool', name: '달콤한사과' },
  'tart-apple': { kind: 'tool', name: '새콤한사과' }, 'syrupy-apple': { kind: 'tool', name: '꿀맛사과' },
  'cracked-pot': { kind: 'tool', name: '깨진포트' }, 'unremarkable-teacup': { kind: 'tool', name: '범작찻잔' },
  'black-augurite': { kind: 'tool', name: '검은휘석' }, 'peat-block': { kind: 'tool', name: '피트블록' },
  'auspicious-armor': { kind: 'tool', name: '축복받은갑옷' }, 'malicious-armor': { kind: 'tool', name: '저주받은갑옷' },
  'metal-alloy': { kind: 'tool', name: '복합금속' },
  'leaders-crest': { kind: 'special', name: '대장의징표' }, 'meltan-candy': { kind: 'special', name: '멜탄의사탕' },
  'gimmighoul-coin': { kind: 'special', name: '모으령의코인' }, 'scroll-of-darkness': { kind: 'special', name: '악의 족자' },
  'scroll-of-waters': { kind: 'special', name: '물의 족자' },
}

export const EGG_STEPS = { common: 150, rare: 300 } as const

export function dustRange(tier: Tier, shiny: boolean): [number, number] {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const k = shiny ? SHINY_DUST : 1
  return [lo * k, hi * k]
}

/** The range several releases leave, summed */
export function dustRangeOf(list: { tier: Tier; shiny: boolean }[]): [number, number] {
  let lo = 0, hi = 0
  for (const m of list) { const [a, b] = dustRange(m.tier, m.shiny); lo += a; hi += b }
  return [lo, hi]
}

/** A shiny, a legendary or a mythical: asked about before it goes */
export const askFirst = (m: { tier: Tier; shiny: boolean }) => m.shiny || m.tier === 'legendary' || m.tier === 'mythical'

export interface DupMon { uid: string; dex: number; shiny: boolean; tier: Tier; level: number; steps: number }
/**
 * The repeats in the box: of each species one stays (a shiny first, then the highest level, then the most steps,
 * then the earlier in the list); of the rest, the ones not working and not asked about (shiny / legendary / mythical)
 */
export function pickDuplicates(mons: DupMon[], working: Set<string>): string[] {
  const bySpecies = new Map<number, DupMon[]>()
  for (const m of mons) { const l = bySpecies.get(m.dex); if (l) l.push(m); else bySpecies.set(m.dex, [m]) }
  const out: string[] = []
  for (const list of bySpecies.values()) {
    if (list.length < 2) continue
    const keep = [...list].sort((a, b) => Number(b.shiny) - Number(a.shiny) || b.level - a.level || b.steps - a.steps)[0]
    for (const m of list) if (m !== keep && !working.has(m.uid) && !askFirst(m)) out.push(m.uid)
  }
  return out
}

/** Each item's name (Korean; the page translates it) */
export const ITEM_NAME: Record<string, string> = {
  candy: '이상한사탕', sootheBell: '평온의방울', heartScale: '하트비늘', ball: '볼 고르기', lure: '만남파워', sparkle: '반짝파워',
  evo: '진화 아이템', eggRandom: '무작위 알', eggType: '타입 알', eggCommon: '일반 알', eggRare: '희귀 알',
  flute: '무한의피리', ring: '굴레의항아리', gift: '이상한소포',
}
