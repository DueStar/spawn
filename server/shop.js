/**
 * 별의모래 and the shop's table (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): what a released Pokémon
 * leaves behind, a range per tier and random within it (a shiny ×10), and the prices, in one place to tune.
 * 별의모래 is a ledger in the save (`dust`: { id, n, why, at, ... }, n > 0 earned, n < 0 spent): the balance is the
 * sum, and two PCs merge by entry id (server/merge.js), so nothing is counted twice.
 */

/** 별의모래 per release, by tier: [min, max] */
export const DUST = { common: [1, 3], rare: [3, 6], sub: [10, 20], legendary: [30, 50], mythical: [50, 80] }
export const SHINY_DUST = 10

/** Prices in 별의모래 */
export const PRICES = {
  candy: 10, stone: 30, ball: 20, lure: 30, sparkle: 200,
  eggRandom: 40, eggType: 70, eggCommon: 50, eggRare: 100,
  wormholeNear: 400, wormholeFar: 1500, gift: 3000,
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
