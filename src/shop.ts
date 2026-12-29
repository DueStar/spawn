/**
 * The page's side of 별의모래 (server/shop.js holds the same table: tests/shop-client.test.ts keeps them equal):
 * the range a release would leave, and the box's "겹친 포켓몬 고르기".
 */
import type { Tier } from './pokedexStore'

export const DUST: Record<Tier, [number, number]> = { common: [100, 300], rare: [300, 600], sub: [1000, 2000], legendary: [3000, 5000], mythical: [5000, 8000] }
export const SHINY_DUST = 10
export const PRICES = {
  candy: 1000, sootheBell: 5000, heartScale: 3000, ball: 2000, sparkle: 20000, lure: 3000,
  eggRandom: 4000, eggType: 7000, eggCommon: 5000, eggRare: 10000,
  flute: 40000, ring: 150000, gift: 300000,
} as const
export const EVO_PRICE = { stone: 3000, tool: 5000, special: 10000 } as const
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

/** 별의모래 came in ×10 units from 1.13.3 (ledger entries with `u: 10`; older ones count ×10) */
export const DUST_UNIT = 10
/** a release leaves more the later its stage: first, second, third */
export const STAGE_DUST = [1, 1.25, 1.5]

/**
 * A species' evolution stage, 1 to 3: its depth in the line. One that evolves from nothing and into nothing counts as
 * second (the owner: "진화가 없는 포켓몬은 기본적으로 2단계로"); an unknown one as first.
 */
export function stageOf(id: number, lookup: (id: number) => { from: number | null; next: boolean } | undefined): number {
  const me = lookup(id)
  if (!me) return 1
  let depth = 1
  const seen = new Set([id])
  for (let cur: ReturnType<typeof lookup> = me; cur && cur.from != null && !seen.has(cur.from) && depth < 3;) { seen.add(cur.from); depth++; cur = lookup(cur.from) }
  return depth === 1 && !me.next ? 2 : depth
}

/** × (1 + level/50) × the stage's: Lv.5 ×1.1, Lv.50 ×2, Lv.100 ×3; no level given: ×1 */
export function dustFactor(level: number | undefined, stage = 1): number {
  const lv = typeof level === 'number' && Number.isFinite(level) ? 1 + Math.max(1, Math.min(100, level)) / 50 : 1
  return lv * (STAGE_DUST[stage - 1] ?? 1)
}

export function dustRange(tier: Tier, shiny: boolean, level?: number, stage = 1): [number, number] {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const k = (shiny ? SHINY_DUST : 1) * dustFactor(level, stage)
  return [Math.round(lo * k), Math.round(hi * k)]
}

/** The range several releases leave, summed */
export function dustRangeOf(list: { tier: Tier; shiny: boolean; level?: number; stage?: number }[]): [number, number] {
  let lo = 0, hi = 0
  for (const m of list) { const [a, b] = dustRange(m.tier, m.shiny, m.level, m.stage); lo += a; hi += b }
  return [lo, hi]
}

/** A shiny, a sub-legendary, a legendary or a mythical: the bar says how many are among the picked */
export const isPrecious = (m: { tier: Tier; shiny: boolean }) => m.shiny || m.tier === 'sub' || m.tier === 'legendary' || m.tier === 'mythical'

export interface DupMon { uid: string; dex: number; shiny: boolean; tier: Tier; level: number; steps: number }
export type DupSkip = 'sub' | 'legendary' | 'mythical' | 'shiny'
export interface DupOptions {
  /** how many of each species stay */
  keep: number
  /** which go first: the low levels or the high ones */
  first: 'low' | 'high'
  /** never picked, and not counted in `keep` */
  skip: Record<DupSkip, boolean>
}
export const DUP_KEEP_MAX = 99
export const DUP_DEFAULT: DupOptions = { keep: 1, first: 'low', skip: { sub: true, legendary: true, mythical: true, shiny: true } }
/** The options as remembered; anything missing or odd falls back to the default */
export function readDupOptions(raw: string | null): DupOptions {
  let v: any = null
  try { v = JSON.parse(raw ?? 'null') } catch { /* the default */ }
  const s = v?.skip ?? {}
  return {
    keep: Number.isInteger(v?.keep) ? Math.max(1, Math.min(DUP_KEEP_MAX, v.keep)) : DUP_DEFAULT.keep,
    first: v?.first === 'high' ? 'high' : 'low',
    skip: { sub: s.sub !== false, legendary: s.legendary !== false, mythical: s.mythical !== false, shiny: s.shiny !== false },
  }
}

/**
 * The repeats in the box. The skipped kinds are left out altogether; of each species `keep` stay (a shiny first,
 * then the highest level, or the lowest when the high ones go first, then the most steps, then the earlier in the
 * list) and the rest are picked, but never a working one
 */
export function pickDuplicates(mons: DupMon[], working: Set<string>, { keep, first, skip }: DupOptions = DUP_DEFAULT): string[] {
  const bySpecies = new Map<number, DupMon[]>()
  for (const m of mons) {
    if ((m.shiny && skip.shiny) || (m.tier !== 'common' && m.tier !== 'rare' && skip[m.tier])) continue
    const l = bySpecies.get(m.dex)
    if (l) l.push(m); else bySpecies.set(m.dex, [m])
  }
  const up = first === 'high' ? -1 : 1
  const out: string[] = []
  for (const list of bySpecies.values()) {
    const stay = new Set([...list].sort((a, b) => Number(b.shiny) - Number(a.shiny) || up * (b.level - a.level) || b.steps - a.steps).slice(0, keep))
    for (const m of list) if (!stay.has(m) && !working.has(m.uid)) out.push(m.uid)
  }
  return out
}

/** Each item's name (Korean; the page translates it) */
export const ITEM_NAME: Record<string, string> = {
  candy: '이상한사탕', sootheBell: '평온의방울', heartScale: '하트비늘', ball: '볼 고르기', lure: '만남파워', sparkle: '반짝파워',
  evo: '진화 아이템', eggRandom: '무작위 알', eggType: '타입 알', eggCommon: '일반 알', eggRare: '희귀 알',
  flute: '무한의피리', ring: '굴레의항아리', gift: '이상한소포',
}

/** 별의모래 short: as is under 1,000, then 1.2k, 30k, 1.2M (cut, never rounded up: never more than there is) */
export function formatDust(n: number): string {
  const sign = n < 0 ? '-' : ''
  const a = Math.abs(Math.trunc(n))
  if (a < 1000) return sign + a
  const [d, u] = a < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M']
  const v = a / d
  const shown = v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)
  return `${sign}${shown}${u}`
}

/** An item's picture (server/sprites.js ITEM_ART); `v` asks anew whenever the art changes (the server caches a day) */
export const itemArt = (name: string) => `/sprites/items/${name}.png?v=sv`
