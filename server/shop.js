/**
 * 별의모래 and the shop's table (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): what a released Pokémon
 * leaves behind, a range per tier and random within it (a shiny ×10), and the prices, in one place to tune.
 * 별의모래 is a ledger in the save (`dust`: { id, n, why, at, ... }, n > 0 earned, n < 0 spent): the balance is the
 * sum, and two PCs merge by entry id (server/merge.js), so nothing is counted twice.
 */

/** 별의모래 per release, by tier: [min, max] (a shiny ×SHINY_DUST) */
export const DUST = { common: [10, 30], rare: [30, 60], sub: [100, 200], legendary: [300, 500], mythical: [500, 800] }
export const SHINY_DUST = 10
/** A little on the way: a step finds some now and then; a Pokémon that gets away drops some. Release stays the big one */
export const WALK_DUST_ODDS = 0.002
export const WALK_DUST = [1, 5]
export const FLEE_DUST = [1, 5]

/** Prices in 별의모래 (evo: an evolution item, by its kind in EVO_ITEMS) */
export const PRICES = {
  candy: 100, sootheBell: 500, heartScale: 300, ball: 200, sparkle: 2000, lure: 300,
  eggRandom: 400, eggType: 700, eggCommon: 500, eggRare: 1000,
  flute: 4000, ring: 15000, gift: 30000,
}
export const EVO_PRICE = { stone: 300, tool: 500, special: 1000 }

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

export function dustRange(tier, shiny) {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const k = shiny ? SHINY_DUST : 1
  return [lo * k, hi * k]
}

export function rollDust(tier, shiny, random = Math.random) {
  const [lo, hi] = DUST[tier] ?? DUST.common
  const n = lo + Math.min(hi - lo, Math.floor(random() * (hi - lo + 1)))
  return n * (shiny ? SHINY_DUST : 1)
}

const okEntry = (e) => !!e && typeof e === 'object' && typeof e.id === 'string' && Number.isFinite(e.n)

export function dustBalance(ledger) {
  if (!Array.isArray(ledger)) return 0
  let sum = 0
  for (const e of ledger) if (okEntry(e)) sum += e.n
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
