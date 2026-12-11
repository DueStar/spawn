/**
 * The moves a Pokémon knows: the last four it learned by level (as the chat's battle scenes pick them,
 * src/chat/battle.ts learnedMoves: tests/moves-known.test.ts keeps the two equal), and the ones remembered with
 * 하트비늘 (상점) after those. Evolutions that need a move (server/pokedex.js evolutionFor) ask this.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const FALLBACK_MOVE = 33 // 몸통박치기: a Pokémon that learns nothing that hits still has it

let cached = null
/** server/battle-data.json, read once ({ moves, learn, types, ... }) */
export function battleData() {
  if (!cached) cached = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'battle-data.json'), 'utf8'))
  return cached
}

/** `remembered`: move ids kept with 하트비늘, oldest first (they stay among the four, the newest last) */
export function knownMoves(dex, level, data = battleData(), remembered = []) {
  const upTo = (data.learn[String(dex)] ?? []).filter(([, lv]) => lv <= level).map(([m]) => m)
  const seen = []
  for (const m of [...upTo, ...(Array.isArray(remembered) ? remembered : [])]) {
    const at = seen.indexOf(m)
    if (at >= 0) seen.splice(at, 1)
    seen.push(m)
  }
  const four = seen.slice(-4)
  const hits = (m) => (data.moves[String(m)]?.p ?? 0) > 0
  if (four.some(hits)) return four
  const damaging = seen.filter(hits)
  if (damaging.length) return [...four.slice(-2), ...damaging.slice(-1)]
  return [...four.slice(-3), FALLBACK_MOVE]
}

/** Moves a species can be reminded of: its level-up moves, and a move one of its evolutions needs */
export function remindable(dex, data = battleData(), evolveMoves = []) {
  const out = []
  for (const [m] of data.learn[String(dex)] ?? []) if (!out.includes(m)) out.push(m)
  for (const m of evolveMoves) if (m && !out.includes(m) && data.moves[String(m)]) out.push(m)
  return out
}
