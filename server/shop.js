/**
 * 별의모래 and the shop's table (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): what a released Pokémon
 * leaves behind, a range per tier and random within it (a shiny ×10), and the prices, in one place to tune.
 * 별의모래 is a ledger in the save (`dust`: { id, n, why, at, ... }, n > 0 earned, n < 0 spent): the balance is the
 * sum, and two PCs merge by entry id (server/merge.js), so nothing is counted twice.
 */

/** 별의모래 per release, by tier: [min, max] (a shiny ×SHINY_DUST) */
export const DUST = { common: [100, 300], rare: [300, 600], sub: [1000, 2000], legendary: [3000, 5000], mythical: [5000, 8000] }
export const SHINY_DUST = 10
/** A little on the way: a step finds some now and then; a Pokémon that gets away drops some. Release stays the big one */
export const WALK_DUST_ODDS = 0.002
export const WALK_DUST = [10, 50]
export const FLEE_DUST = [10, 50]

/** Prices in 별의모래 (evo: an evolution item, by its kind in EVO_ITEMS) */
export const PRICES = {
  candy: 1000, sootheBell: 5000, heartScale: 3000, ball: 2000, sparkle: 20000, lure: 3000,
  eggRandom: 4000, eggType: 7000, eggCommon: 5000, eggRare: 10000,
  flute: 40000, ring: 150000, gift: 300000,
}
export const EVO_PRICE = { stone: 3000, tool: 5000, special: 10000 }

/**
 * The evolution items sold (PokeAPI item names, the games' art): stones; the other items an evolution uses (held
 * ones included, the games' level-up with it held); the special evolutions' items. Not sold: trade items (a swap
 * evolves those), the linking cord, the Galarica ones (regional forms). Of the pots and teacups, one of each pair.
 */
export const EVO_ITEMS = {
  'fire-stone': 'stone', 'water-stone': 'stone', 'thunder-stone': 'stone', 'leaf-stone': 'stone', 'moon-stone': 'stone',
  'sun-stone': 'stone', 'shiny-stone': 'stone', 'dusk-stone': 'stone', 'dawn-stone': 'stone', 'ice-stone': 'stone',
  'oval-stone': 'tool', 'razor-claw': 'tool', 'razor-fang': 'tool', 'sweet-apple': 'tool', 'tart-apple': 'tool',
  'syrupy-apple': 'tool', 'cracked-pot': 'tool', 'unremarkable-teacup': 'tool', 'black-augurite': 'tool',
  'peat-block': 'tool', 'auspicious-armor': 'tool', 'malicious-armor': 'tool', 'metal-alloy': 'tool',
  'leaders-crest': 'special', 'meltan-candy': 'special', 'gimmighoul-coin': 'special', 'scroll-of-darkness': 'special', 'scroll-of-waters': 'special',
}
/** Special evolutions whose item the data does not name (PokeAPI gives the trigger): the item that stands for it */
export const SPECIAL_HOW = { 'three-defeated-bisharp': 'leaders-crest', 'meltan-candies': 'meltan-candy', 'gimmighoul-coins': 'gimmighoul-coin' }
/** Evolutions only an item does (no level stands in) */
export const ITEM_ONLY = new Set(['use-item', 'tower-of-darkness', ...Object.keys(SPECIAL_HOW)])

/** The items sold that evolve into this species (none for a level evolution: those items are regional forms') */
export function evoItemsFor(sp) {
  if (!sp || sp.evolveHow === 'level') return []
  const out = (sp.evolveItems ?? []).filter(i => i in EVO_ITEMS)
  const special = SPECIAL_HOW[sp.evolveHow]
  if (special && !out.includes(special)) out.push(special)
  return out
}

export function rollRange([lo, hi], random = Math.random) {
  return lo + Math.min(hi - lo, Math.floor(random() * (hi - lo + 1)))
}

/** Steps an egg needs, by the tier it hatches into (the steps working sessions take) */
export const EGG_STEPS = { common: 150, rare: 300 }

/** Eggs merged: each id once, the warmer copy's steps; ids already hatched (on either PC) dropped */
export function mergeEggs(a, b, hatched = {}) {
  const byId = new Map()
  for (const side of [a, b]) {
    if (!Array.isArray(side)) continue
    for (const e of side) {
      if (!e || typeof e.id !== 'string' || e.id in hatched) continue
      const cur = byId.get(e.id)
      if (!cur || (Number(e.steps) || 0) > (Number(cur.steps) || 0)) byId.set(e.id, e)
    }
  }
  return [...byId.values()].sort((x, y) => (Number(x.at) || 0) - (Number(y.at) || 0) || (x.id < y.id ? -1 : 1))
}
export function mergeHatched(a, b) {
  const out = {}
  for (const side of [a, b]) if (side && typeof side === 'object') for (const [k, at] of Object.entries(side)) { const t = Number(at) || 0; if (!(k in out) || t < out[k]) out[k] = t }
  return out
}

/** 별의모래 came in ×10 units from 1.13.3 (ledger entries with `u: 10`; older ones count ×10) */
export const DUST_UNIT = 10
/** a release leaves more the later its stage: first, second, third */
export const STAGE_DUST = [1, 1.25, 1.5]

/**
 * A species' evolution stage, 1 to 3: its depth in the line. One that evolves from nothing and into nothing counts as
 * second (the owner: "진화가 없는 포켓몬은 기본적으로 2단계로"); an unknown one as first.
 */
export function stageOf(id, lookup) {
  const me = lookup(id)
  if (!me) return 1
  let depth = 1
  const seen = new Set([id])
  for (let cur = me; cur && cur.from != null && !seen.has(cur.from) && depth < 3;) { seen.add(cur.from); depth++; cur = lookup(cur.from) }
  return depth === 1 && !me.next ? 2 : depth
}

/** × (1 + level/50) × the stage's: Lv.5 ×1.1, Lv.50 ×2, Lv.100 ×3; no level given: ×1 */
export function dustFactor(level, stage = 1) {
  const lv = typeof level === 'number' && Number.isFinite(level) ? 1 + Math.max(1, Math.min(100, level)) / 50 : 1
  return lv * (STAGE_DUST[stage - 1] ?? 1)
}

export function dustRange(tier, shiny, level, stage = 1) {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const k = (shiny ? SHINY_DUST : 1) * dustFactor(level, stage)
  return [Math.round(lo * k), Math.round(hi * k)]
}

export function rollDust(tier, shiny, random = Math.random, level, stage = 1) {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const n = lo + Math.min(hi - lo, Math.floor(random() * (hi - lo + 1)))
  return Math.round(n * (shiny ? SHINY_DUST : 1) * dustFactor(level, stage))
}

const okEntry = (e) => !!e && typeof e === 'object' && typeof e.id === 'string' && Number.isFinite(e.n)

export function dustBalance(ledger) {
  if (!Array.isArray(ledger)) return 0
  let sum = 0
  // (an entry from before the ×10 units has no `u`: it counts ×10; entries are never rewritten, so two PCs merge as before)
  for (const e of ledger) if (okEntry(e)) sum += e.u ? e.n : e.n * DUST_UNIT
  return sum
}

/** Two ledgers as one: each id once (the same entry on both sides is the same release or purchase), by time */
export function mergeDust(a, b) {
  const byId = new Map()
  for (const side of [a, b]) {
    if (!Array.isArray(side)) continue
    for (const e of side) if (okEntry(e) && !byId.has(e.id)) byId.set(e.id, e)
  }
  return [...byId.values()].sort((x, y) => (Number(x.at) || 0) - (Number(y.at) || 0) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
}
