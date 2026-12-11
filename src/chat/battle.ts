/**
 * The wild battle scene: what a meeting looked like, as beats the chat tells line by line. Your Pokémon (the one that
 * met it, with its level) and the wild one trade the moves each learned by level in the games, with the games' type
 * effects, then the ball. The result is the server's (caught / got away: the odds, the pity, the balls are not touched
 * here); the scene only tells it. Your Pokémon never faints and no HP of yours is shown: it is a story, not a fight.
 *
 * Pure and seeded (the same meeting makes the same scene whenever it is opened): data in, beats out, no words. The
 * words (a move's name, "효과는 굉장했다") are the page's, in the page's language (src/components/chat/WildRow.tsx).
 * The data is server/battle-data.json (tools/fetch-pokemon-moves.py, from PokeAPI).
 */

export interface BattleData {
  types: { id: string; n: string[] }[]
  /** chart[attacking type][defending type]: 0, 0.5, 1 or 2 */
  chart: number[][]
  /** move id -> [ko, en, ja] names, type index, power, class (physical / special / status) */
  moves: Record<string, { n: string[]; t: number; p: number; c: 'p' | 's' | 'x' }>
  /** species id -> [move id, level][] by level-up */
  learn: Record<string, [number, number][]>
  /** species id -> base speed: who moves first */
  speed: Record<string, number>
}

export type Effect = 'super' | 'weak' | 'none' | 'normal'

export type Beat =
  | { t: 'appear' }
  | { t: 'send' }
  /** hp: the wild one's HP after your move (0..1); null on theirs (yours is never shown) */
  | { t: 'move'; by: 'mine' | 'wild'; move: number; eff: Effect; crit: boolean; miss: boolean; hp: number | null }
  | { t: 'ball'; shakes: 1 | 2 | 3 }
  | { t: 'caught' }
  | { t: 'broke' }
  | { t: 'fled' }

export interface BattleInput {
  wild: { dex: number; level: number }
  /** the Pokémon that met it; none known (a session with no partner): no scene */
  mine: { dex: number; level: number; moves?: number[] } | null
  result: 'catch' | 'flee'
  seed: number
}

export type SpeciesLookup = (dex: number) => { types: string[]; speed: number } | undefined

/** The move a Pokémon with nothing to hit with uses: Tackle */
const FALLBACK_MOVE = 33
/** The wild one's HP is never taken below this by a move: a scene does not end in a faint (a ball needs it standing) */
const HP_FLOOR = 0.12
const MISS = 0.08
const CRIT = 0.06

/** A mulberry32 stream from a seed */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The seed of a meeting: its time and the wild species (the same meeting, the same scene) */
export function battleSeed(at: number, wildDex: number): number {
  let h = 2166136261
  for (const n of [Math.floor(at / 1000) >>> 0, at % 1000, wildDex]) {
    h ^= n
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** How a move of a type lands on a defender of one or two types, as the games say it */
export function effectiveness(moveType: number, defending: string[], data: BattleData): Effect {
  let m = 1
  for (const d of defending) {
    const di = data.types.findIndex(t => t.id === d)
    if (di >= 0) m *= data.chart[moveType]?.[di] ?? 1
  }
  return m === 0 ? 'none' : m > 1 ? 'super' : m < 1 ? 'weak' : 'normal'
}

/**
 * What a Pokémon of a level knows: the newest four it learned by then (as the games hold four), newest last. One of
 * them hits (a Pokémon that learned nothing but status moves so far borrows its latest damaging one, or Tackle).
 * `remembered`: moves kept with 하트비늘 (상점), after those. server/moves.js knownMoves is the same (a test keeps them so).
 */
export function learnedMoves(dex: number, level: number, data: BattleData, remembered: number[] = []): number[] {
  const upTo = (data.learn[String(dex)] ?? []).filter(([, lv]) => lv <= level).map(([m]) => m)
  const seen: number[] = []
  for (const m of [...upTo, ...remembered]) { const at = seen.indexOf(m); if (at >= 0) seen.splice(at, 1); seen.push(m) }
  const four = seen.slice(-4)
  const hits = (m: number) => (data.moves[String(m)]?.p ?? 0) > 0
  if (four.some(hits)) return four
  const damaging = seen.filter(hits)
  if (damaging.length) return [...four.slice(-2), ...damaging.slice(-1)]
  return [...four.slice(-3), FALLBACK_MOVE]
}

/** The moves it can hit with, weighted: a super-effective one is likelier, one that does nothing rarely */
function pickMove(moves: number[], foeTypes: string[], data: BattleData, rand: () => number): number {
  const hitters = moves.filter(m => (data.moves[String(m)]?.p ?? 0) > 0)
  const list = hitters.length ? hitters : [FALLBACK_MOVE]
  const weights = list.map(m => {
    const e = effectiveness(data.moves[String(m)].t, foeTypes, data)
    return e === 'super' ? 3 : e === 'none' ? 0.2 : e === 'weak' ? 0.7 : 1
  })
  let r = rand() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r <= 0) return list[i] }
  return list[list.length - 1]
}

/** How much of the wild one's HP a landed move takes, by its effect */
const DAMAGE: Record<Effect, number> = { super: 0.34, normal: 0.24, weak: 0.13, none: 0 }

export function battleBeats(input: BattleInput, data: BattleData, species: SpeciesLookup): Beat[] {
  const { wild, mine } = input
  if (!mine) return []
  const rand = rng(input.seed)
  const mineSp = species(mine.dex)
  const wildSp = species(wild.dex)
  const mineTypes = mineSp?.types ?? []
  const wildTypes = wildSp?.types ?? []
  const mineMoves = learnedMoves(mine.dex, mine.level, data, mine.moves ?? [])
  const wildMoves = learnedMoves(wild.dex, wild.level, data)
  // yours first when as fast
  const mineFirst = (mineSp?.speed ?? 50) >= (wildSp?.speed ?? 50)
  const rounds = rand() < 0.5 ? 2 : 3

  const beats: Beat[] = [{ t: 'appear' }, { t: 'send' }]
  let hp = 1
  const turn = (by: 'mine' | 'wild') => {
    const moves = by === 'mine' ? mineMoves : wildMoves
    const foe = by === 'mine' ? wildTypes : mineTypes
    const move = pickMove(moves, foe, data, rand)
    const eff = effectiveness(data.moves[String(move)].t, foe, data)
    const miss = rand() < MISS
    const crit = !miss && eff !== 'none' && rand() < CRIT
    if (by === 'mine') {
      // a hit takes its share (a little more when the level is higher); a miss or no effect takes none; never to zero
      const edge = Math.max(-0.05, Math.min(0.08, (mine.level - wild.level) / 200))
      const dealt = miss ? 0 : Math.max(0, DAMAGE[eff] + (eff === 'none' ? 0 : edge) + (crit ? 0.08 : 0))
      hp = Math.max(HP_FLOOR, +(hp - dealt).toFixed(3))
      beats.push({ t: 'move', by, move, eff, crit, miss, hp })
    } else {
      beats.push({ t: 'move', by, move, eff, crit, miss, hp: null })
    }
  }
  for (let r = 0; r < rounds; r++) {
    if (mineFirst) { turn('mine'); turn('wild') } else { turn('wild'); turn('mine') }
  }

  if (input.result === 'catch') {
    beats.push({ t: 'ball', shakes: 3 }, { t: 'caught' })
  } else if (rand() < 0.5) {
    beats.push({ t: 'ball', shakes: rand() < 0.5 ? 1 : 2 }, { t: 'broke' })
  } else {
    beats.push({ t: 'fled' })
  }
  return beats
}
