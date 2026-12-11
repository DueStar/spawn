/**
 * The page's side of 별의모래 (server/shop.js holds the same table: tests/shop-client.test.ts keeps them equal):
 * the range a release would leave, and the box's "겹친 포켓몬 고르기".
 */
import type { Tier } from './pokedexStore'

export const DUST: Record<Tier, [number, number]> = { common: [1, 3], rare: [3, 6], sub: [10, 20], legendary: [30, 50], mythical: [50, 80] }
export const SHINY_DUST = 10
export const PRICES = {
  candy: 10, stone: 30, ball: 20, lure: 30, sparkle: 200,
  eggRandom: 40, eggType: 70, eggCommon: 50, eggRare: 100,
  wormholeNear: 400, wormholeFar: 1500, gift: 3000,
} as const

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
  candy: '이상한사탕', stone: '진화의 돌', ball: '볼 고르기', lure: '만남파워', sparkle: '반짝파워',
  eggRandom: '무작위 알', eggType: '타입 알', eggCommon: '일반 알', eggRare: '희귀 알',
  wormholeNear: '울트라워프라이드 · 가까운 웜홀', wormholeFar: '울트라워프라이드 · 먼 웜홀', gift: '이상한소포',
}
