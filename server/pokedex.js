/**
 * pokedex.js — the game, trainer style.
 *
 * Every Pokémon the trainer owns lives in one collection, the box. A first run
 * gifts six into it: a starter (any generation's grass / fire / water first
 * form, at random) and five base-form companions. Each Claude Code session goes
 * out with a resting Pokémon (one not working a session or helping a subagent):
 * the one the app threw, else the resting one that went out most recently
 * (byRecentWork). There is no session limit. A session opened while none rests
 * goes without: it meets and catches nothing, and the next Pokémon to rest goes
 * out with it (the oldest waiting session first). Growth belongs to the Pokémon, not
 * the session: every tool call is a step for it; it levels up with work time
 * and evolves at the games' evolution level. A session's Pokémon can be swapped
 * for any resting one, so a busy session can raise someone new.
 *
 * Saves from 1.5.4 and older kept a party of up to six apart from the box; on
 * load (and on a synced game) it is folded into the front of the box, and the
 * save keeps an empty `party` so an older app can still read it.
 *
 * Every step is also a step through tall grass: it may meet a wild Pokémon,
 * rolled on a gacha-style table with pities, and the caught ones go to the box.
 * Everything is kept in <runtime dir>/pokedex.json.
 *
 *   createPokedex({ file, species, broadcast, isActive?, now?, random? })
 *     .noteEvent(event, session)    after the server processed a hook event
 *     .throwBall(sessionId, uid)    send a resting Pokémon out with a session
 *     .swap(sessionId, uid)         put another resting Pokémon on a session
 *     .publicState()                the whole game for the snapshot / GET /pokedex
 */

import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs'
import { randomUUID } from 'crypto'
import { dustBalance, rollDust, stageOf, DUST_UNIT, rollRange, PRICES, EGG_STEPS, EVO_ITEMS, EVO_PRICE, evoItemsFor, ITEM_ONLY, WALK_DUST_ODDS, WALK_DUST, FLEE_DUST } from './shop.js'
import { knownMoves, remindable, battleData } from './moves.js'
import { HELPER_RULES } from './helperRules.js'

/**
 * The starters a new trainer's first partner is drawn from: the first form of every
 * generation's three (grass, fire, water), as the games' "starter Pokémon".
 * Only the ones in the species data count (a test set may hold just Kanto's).
 */
export const STARTERS = [
  1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501,
  650, 653, 656, 722, 725, 728, 810, 813, 816, 906, 909, 912,
]
/**
 * The size of a party in saves from 1.5.4 and older. Used only to read and
 * merge them: the party is folded into the box, and nothing keeps one now.
 */
export const LEGACY_PARTY_SIZE = 6
/**
 * The box holds every Pokémon the trainer owns, up to this many. It keeps one
 * trainer's saved game bounded (about 0.4 MB of individuals at ~360 bytes
 * each) so the free cloud tier lasts. When it is full, a new catch still fills
 * the Pokédex, but the individual is sent to the professor instead of the box.
 */
export const BOX_LIMIT = 1200

/**
 * The rarity table, per encounter (rarest first when rolled). With the
 * encounter chance, new-species boost and pities below, a heavy user (about 11
 * wild encounters a day) has 900 species in about five and a half months,
 * everything but the legendaries and mythicals in about eight, and the whole
 * 1025 in about two years and three months; the legendaries and mythicals are
 * what is left at the end (simulated on a real save).
 */
export const RATES = Object.freeze({
  common: 0.74,
  rare: 0.21,
  sub: 0.036,       // 준전설
  legendary: 0.010, // 전설
  mythical: 0.004,  // 환상
})
export const TIER_ORDER = ['mythical', 'legendary', 'sub', 'rare', 'common']
/** The tiers the daily attendance encounter never brings */
const LEGENDS = new Set(['legendary', 'mythical'])
/** Chance the Poké Ball holds, by tier (a fled one is still "seen"); pities always hold */
export const CATCH = Object.freeze({ common: 0.8, rare: 0.7, sub: 0.5, legendary: 0.4, mythical: 0.3 })
/**
 * Chance a step meets a wild Pokémon. Kept low on purpose (0.03 until 1.3.35
 * felt too frequent: about 34 a day for a heavy user); the daily attendance
 * encounter (below) carries a light user.
 */
export const ENCOUNTER_PER_STEP = 0.01
export const SHINY_ODDS = 1 / 4096
/** Species not caught yet are this many times likelier to show up (a gentle dex assist; 8 until 1.3.35) */
export const NEW_SPECIES_BOOST = 3
/**
 * Encounters without a legendary (or mythical) before the next is a sure
 * legendary. A sure one is a species not caught yet while any is left (the
 * professor's lead), so the end of the dex is not spent on repeats.
 */
export const PITY = 150
/** Encounters without a mythical before the next is a sure mythical */
export const PITY_MYTHICAL = 300
/**
 * A species already caught comes back less within its tier: its weight × this,
 * once per catch (0.9, 0.81, …), never below RECATCH_FLOOR. The tiers' own
 * chances (RATES) stay fixed.
 */
export const RECATCH_DECAY = 0.9
/** The least a caught species' weight falls to (0.9^11 ≈ 0.31: reached after about 11 catches) */
export const RECATCH_FLOOR = 0.3
/** A legendary or mythical catch comes in a Master Ball this often */
export const MASTER_FOR_LEGENDS = 0.01
/** Working with no tool call for this long is a step too (Claude thinking or writing) */
export const THINK_STEP_MS = 60 * 1000
/** A session's waiting steps are taken this far apart at most (the server's setting) */
export const STEP_SPACING_MS = 8 * 1000
const MAX_PENDING_STEPS = 300
/** The saved log keeps this many events */
export const LOG_LIMIT = 600
/** The client gets this many of the newest log events it shows (not sendouts, swaps, exchanges) */
const PUBLIC_LOG = 200
const LOG_HIDDEN = new Set(['sendout', 'swap', 'exchange'])

// ---------------------------------------------------------------------------
// Levels: 1 to 100 like the games. A wild Pokémon is met at level 1–55 (by
// how far it has evolved); every 30 minutes of real work with a trainer adds a
// level. Work time is the time between a session's tool calls, gaps over five
// minutes left out.
// ---------------------------------------------------------------------------
export const MAX_LEVEL = 100
/** Levels a trainer raises a Pokémon to max its friendship (friendship evolutions, Luxury/Friend Balls) */
export const BOND_LEVELS = 20
const EEVEE = 133
const isNight = (t) => { const h = new Date(t).getHours(); return h >= 20 || h < 5 }
export const WILD_MAX_LEVEL = 55
/**
 * Minutes of work from level L to L+1: 20 at the start, rising on a curve to
 * 60 near the top (level 1 → 100 is about 55 hours of work)
 */
export const MIN_MINUTES_PER_LEVEL = 20
export const MAX_MINUTES_PER_LEVEL = 60
export function minutesForLevel(L) {
  const x = Math.max(0, Math.min(1, (L - 1) / (MAX_LEVEL - 2)))
  return MIN_MINUTES_PER_LEVEL + (MAX_MINUTES_PER_LEVEL - MIN_MINUTES_PER_LEVEL) * x * x
}
/** The level reached from `metLevel` after `workMs` of work (and minutes into the next one) */
export function levelFrom(metLevel, workMs) {
  let level = Math.max(1, Math.min(MAX_LEVEL, metLevel ?? 5))
  let left = (workMs ?? 0) / 60000
  while (level < MAX_LEVEL && left >= minutesForLevel(level)) { left -= minutesForLevel(level); level++ }
  return { level, into: left, need: level < MAX_LEVEL ? minutesForLevel(level) : null }
}
const WORK_GAP_MS = 5 * 60 * 1000
const HELPER_IDLE_MS = 10 * 60 * 1000 // a helper whose subagent went quiet this long goes back to the box
export const STARTER_LEVEL = 5
/** Ultra Beasts (Beast Ball): Nihilego … Blacephalon */
export const ULTRA_BEASTS = new Set([793, 794, 795, 796, 797, 798, 799, 803, 804, 805, 806])
/** Session time over which the Timer Ball grows (and the Quick Ball fades) */
const TIMER_FULL_MIN = 120

/** The moon is full (±1 day) on this date: 29.53-day cycle from the new moon of 2000-01-06 18:14 UTC */
export function isFullMoon(t) {
  const age = (((t - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % 29.530588853 + 29.530588853) % 29.530588853
  return Math.abs(age - 14.765) <= 1
}

/**
 * How much more likely each ball is in this situation (a multiplier on its
 * weight; missing = ×1). ctx: wild (species), level (wild level), tier,
 * partner (the working Pokémon, with its level), minutes (since the session
 * opened), first (the session's first encounter), tool, terrain, night, at,
 * caughtBefore, catchNo (today's catch count including this one).
 */
export function ballBoosts(ctx) {
  const b = {}
  const types = ctx.wild?.types ?? []
  const t = Math.min(ctx.minutes ?? 0, TIMER_FULL_MIN) / TIMER_FULL_MIN
  if (types.includes('bug') || types.includes('water')) b['net-ball'] = 3
  if (types.includes('water')) b['dive-ball'] = 3
  // Nest Ball: ×3 at level 1 down to ×0.5 at the wild maximum
  const L = Math.max(1, Math.min(WILD_MAX_LEVEL, ctx.level ?? 1))
  b['nest-ball'] = 3 - 2.5 * (L - 1) / (WILD_MAX_LEVEL - 1)
  if (ctx.caughtBefore) b['repeat-ball'] = 3
  // Timer Ball ×0.5 → ×3 over two hours of session; Quick Ball the other way, ×3 on the first encounter
  b['timer-ball'] = 0.5 + 2.5 * t
  b['quick-ball'] = ctx.first ? 3 : 3 - 2.5 * t
  if (ctx.night || ctx.terrain === '동굴') b['dusk-ball'] = 3
  if (ctx.catchNo && ctx.catchNo % 10 === 0) b['premier-ball'] = 3
  const p = ctx.partner
  if (p) {
    // Luxury and Friend Balls: levels the trainer has raised the working Pokémon
    const raised = (p.level ?? 0) - (p.metLevel ?? p.level ?? 0)
    const bond = raised >= BOND_LEVELS ? 2 : raised >= BOND_LEVELS / 2 ? 1.5 : 1
    b['luxury-ball'] = bond
    b['friend-ball'] = bond
    // Level Ball: the working Pokémon out-levels the wild one
    if (p.level >= 4 * L) b['level-ball'] = 3
    else if (p.level >= 2 * L) b['level-ball'] = 2
    else if (p.level > L) b['level-ball'] = 1.5
    // Love Ball: same species, the other gender
    if (p.dex === ctx.wild?.id && p.gender && ctx.gender && p.gender !== 'none' && ctx.gender !== 'none' && p.gender !== ctx.gender) b['love-ball'] = 3
  }
  if (ctx.night && isFullMoon(ctx.at)) b['moon-ball'] = 3
  if (ctx.terrain === '사파리존') b['safari-ball'] = 3
  if (/^(Grep|Glob)$/.test(ctx.tool ?? '')) b['lure-ball'] = 3
  if ((ctx.wild?.speed ?? 0) >= 100) b['fast-ball'] = 3
  const kg = ctx.wild?.weightKg ?? 0
  if (kg >= 300) b['heavy-ball'] = 3
  else if (kg >= 200) b['heavy-ball'] = 2
  else if (kg >= 100) b['heavy-ball'] = 1.5
  if (ULTRA_BEASTS.has(ctx.wild?.id)) b['beast-ball'] = 50
  return b
}

/**
 * Where the step was taken: the tool decides the terrain, and the terrain favours some types.
 * name: the game's own key (ball boosts, Leafeon/Glaceon); code: what a saved place name carries (the app translates it)
 */
const TERRAIN = [
  { test: t => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t), name: '풀숲', code: 'grass', types: ['grass', 'bug', 'normal'] },
  { test: t => /^(Bash|PowerShell)$/.test(t), name: '동굴', code: 'cave', types: ['rock', 'ground', 'poison', 'steel'] },
  { test: t => /^(Read|Grep|Glob|LS)$/.test(t), name: '숲', code: 'forest', types: ['bug', 'grass', 'psychic', 'fairy'] },
  { test: t => /^(WebFetch|WebSearch)$/.test(t), name: '하늘길', code: 'sky', types: ['flying', 'dragon'] },
  { test: t => /^(Agent|Task)$/.test(t), name: '사파리존', code: 'safari', types: ['normal', 'fighting', 'ground'] },
  { test: t => /^mcp__/.test(t), name: '발전소', code: 'plant', types: ['electric', 'steel'] },
]
const DEFAULT_TERRAIN = { name: '도로', code: 'route', types: ['normal', 'flying'] }

/**
 * Place names are saved as codes, not words, so every language can show them
 * (src/pokedexStore.ts placeText reads both these and the Korean names older
 * saves have): @wild|<project>|<terrain>|<route no.>|<1 at night>,
 * @attendance|<project>, @evolve|<project>, @start.
 */
const field = (s) => String(s ?? '').replace(/\|/g, '/')
export const placeCode = {
  wild: (project, terrain, route, night) => `@wild|${field(project)}|${terrain.code}|${terrain.code === 'route' ? route : ''}|${night ? 1 : 0}`,
  attendance: (project) => `@attendance|${field(project)}`,
  egg: () => '@egg',
  gift: () => '@gift',
  // 상점 › 무한의피리 (a 환상의 장소, soared to) and 굴레의항아리 (Hoopa's ring)
  mirage: () => '@mirage',
  ring: () => '@ring',
  evolve: (project) => `@evolve|${field(project)}`,
  start: () => '@start',
}
const NIGHT_TYPES = ['ghost', 'dark', 'psychic']

/**
 * What brought a Pokémon out: the tool call (a readable label from the hook's
 * status line) and the request the session was working on (its first 40
 * characters, only as much as the server's logPrompts setting keeps).
 */
export function catchSource(ev, session) {
  const tool = String(ev?.tool ?? '')
  const status = String(ev?.status ?? '')
  const after = (prefix) => (status.startsWith(prefix) ? status.slice(prefix.length).trim() : '')
  let label
  // The tool's own name and argument (the same in every language); '#…' codes are words the app translates
  const arg = (s) => (s ? `(${s.slice(0, 32)})` : '')
  if (tool === 'Skill') label = `Skill${arg(after('using /') && `/${after('using /')}`)}`
  else if (tool === 'Bash' || tool === 'PowerShell') label = `${tool}${arg(after('running:'))}`
  else if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) label = `${tool}${arg(after('editing') || after('writing'))}`
  else if (tool === 'Read') label = `Read${arg(after('reading'))}`
  else if (/^mcp__/.test(tool)) label = `MCP ${tool.split('__')[1] ?? ''}`.trim()
  else label = tool || '#session-start'
  const prompt = String(session?.main?.lastPrompt ?? '').replace(/\s+/g, ' ').trim()
  return { tool: tool || null, label, prompt: prompt ? (prompt.length > 40 ? `${prompt.slice(0, 40)}…` : prompt) : null }
}

function terrainFor(tool) {
  return TERRAIN.find(t => tool && t.test(tool)) ?? DEFAULT_TERRAIN
}

function routeNumber(project) {
  let h = 0
  for (const c of String(project || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (h % 30) + 1
}

function localDay(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Who an individual is across PCs (server/merge.js): uids come from each PC's
 * own counter, so the first uid it was given plus the facts fixed at the
 * catch (time to the ms, how, where, ball, met level, shiny).
 */
export function monKey(m) {
  const fixed = [m.at ?? null, m.how ?? null, m.place ?? null, m.ball ?? 'poke-ball', m.metLevel ?? STARTER_LEVEL, !!m.shiny]
  return `${m.originUid ?? m.uid}|${JSON.stringify(fixed)}`
}

/**
 * Pokémon in "most recently worked" order (a new array): the ones that went out
 * with a session (outAt), the latest first; then the rest by work time, the
 * most first; ties keep the given order. The page mirrors it (src/resting.ts).
 */
export function byRecentWork(uids, mons) {
  const outAt = (u) => { const t = mons?.[u]?.outAt; return typeof t === 'number' ? t : null }
  const workMs = (u) => { const w = mons?.[u]?.workMs; return typeof w === 'number' ? w : 0 }
  return uids
    .map((u, i) => ({ u, i, out: outAt(u), work: workMs(u) }))
    .sort((a, b) => {
      if (a.out !== null || b.out !== null) {
        if (a.out === null) return 1
        if (b.out === null) return -1
        if (a.out !== b.out) return b.out - a.out
      } else if (a.work !== b.work) return b.work - a.work
      return a.i - b.i
    })
    .map(x => x.u)
}

/**
 * The log events that mark a Pokémon going out with a session (the source of a
 * missing outAt). An `exchange` counts only with a `sessionId`: a plain PC
 * trade between box and party never went out.
 */
const OUT_KINDS = new Set(['sendout', 'swap', 'exchange'])

/** How many released individuals the save remembers (the oldest are forgotten past this) */
export const RELEASED_LIMIT = 5000

function emptyState() {
  return {
    version: 2,
    caught: {}, seen: {},
    trainer: null,          // { starter, since }
    mons: {},               // uid -> { uid, dex, steps, evos, shiny, how, place, at }
    party: [],              // always empty: kept so an older app can read the save (1.5.4's party, folded into the box)
    box: [],                // uids: every Pokémon the trainer owns
    assign: {},             // sessionId -> uid
    projects: {},           // sessionId -> project (for places)
    nextUid: 1,
    encounters: 0, sinceLegend: 0, sinceMythical: 0,
    attendedOn: null,       // local date (YYYY-MM-DD) of the last attendance encounter
    log: [],
    released: {},           // monKey -> when: individuals let go, so a cloud copy cannot bring them back
    dust: [],               // 별의모래 ledger (server/shop.js): { id, n, why, at, dex? }, merged by id
    shopFx: {},             // this PC's bought effects: { ball?, lure?: { type, left }, sparkle? } (device-local)
    eggs: [],               // 상점 › 알: { id, item, tier, type?, steps, need, at }, warmed by sessions' steps
    hatched: {},            // egg id -> when it hatched, so another PC's copy cannot bring it back
  }
}

export function createPokedex({ file, species, natures = [], balls = [], stepSpacingMs = 0, sessionOf = () => null, broadcast, isActive = () => true, onChange = () => {}, now = () => Date.now(), random = Math.random, stepSaveMs = 30_000, battle = null, helperRules = () => HELPER_RULES }) {
  // level-up moves and move names (server/battle-data.json): what a Pokémon knows, for the move evolutions
  const moveData = () => battle ?? battleData()
  const byId = new Map(species.map(s => [s.id, s]))
  const byTier = {}
  for (const s of species) (byTier[s.tier] ??= []).push(s)
  const nextOf = new Map()
  for (const s of species) if (s.evolvesFrom) (nextOf.get(s.evolvesFrom) ?? nextOf.set(s.evolvesFrom, []).get(s.evolvesFrom)).push(s.id)
  // a species' evolution stage, for the 별의모래 a release leaves (server/shop.js stageOf)
  const stageLookup = (id) => { const sp = byId.get(id); return sp ? { from: sp.evolvesFrom ?? null, next: nextOf.has(id) } : undefined }

  let state = load()
  // A throw holds its Pokémon only while that session starts up in this run: the
  // app and its terminals restart with the server, so a hold saved by the last run
  // would only keep Pokémon "busy" with sessions that are gone (a quick restart
  // after a restore once left all six of the party busy and nothing could open)
  if (state.thrownAt) state.thrownAt = {}
  /** Individuals saved by older versions get the fields added since (on load and on a synced game) */
  function upgradeMons() {
    for (const m of Object.values(state.mons ?? {})) {
      if (m.gender === undefined) m.gender = null
      if (m.nature === undefined) m.nature = null
      if (m.ball === undefined) m.ball = 'poke-ball' // caught before balls were kept
      if (m.metLevel === undefined) { m.metLevel = STARTER_LEVEL; m.workMs = 0 } // before levels
    }
    // The journey's first companions came without a ball in the Pokédex record (kept
    // before balls were): they set out in a plain Poké Ball. Levels are never touched.
    for (const c of Object.values(state.caught ?? {})) {
      if ((c.how === 'starter' || c.how === 'gift') && !c.ball) c.ball = 'poke-ball'
    }
    // When each went out with a session, for saves from before outAt was kept: the
    // newest sendout / swap / exchange onto a session in the log (a helper is not a session's)
    const lastOut = new Map()
    for (const e of Array.isArray(state.log) ? state.log : []) {
      if (!e || !OUT_KINDS.has(e.kind) || typeof e.uid !== 'string' || typeof e.at !== 'number') continue
      if (e.kind === 'exchange' && !e.sessionId) continue
      if (!(lastOut.get(e.uid) >= e.at)) lastOut.set(e.uid, e.at)
    }
    for (const [uid, m] of Object.entries(state.mons ?? {})) {
      if (typeof m.outAt !== 'number' && lastOut.has(uid)) m.outAt = lastOut.get(uid)
    }
  }
  /**
   * A party kept by 1.5.4 and older joins the front of the box, in its order
   * (members that exist and are not in the box already), and the party is left
   * empty. Nothing leaves state.mons. Returns whether anything changed.
   */
  function foldParty() {
    const party = state.party
    if (Array.isArray(party) && party.length === 0) return false
    if (!Array.isArray(state.box)) state.box = []
    const have = new Set(state.box)
    const front = []
    for (const uid of Array.isArray(party) ? party : []) {
      if (typeof uid === 'string' && state.mons?.[uid] && !have.has(uid)) { front.push(uid); have.add(uid) }
    }
    state.box = [...front, ...state.box]
    state.party = []
    return true
  }
  /**
   * The Pokédex's own errors, mended on load and after every sync, so every caught
   * Pokémon has its ball and no record names one that is not there. Returns whether anything changed.
   *  - A starter chosen before this trainer began (an earlier start of the game, before a sync joined the PCs) whose
   *    line has no Pokémon in this game: its caught and seen records go (it was never met in this game: seen only as
   *    that starter). A starter of this trainer, or one with a Pokémon of its line here, stays.
   *  - A caught record without a ball takes the ball of a Pokémon of its species here (the first caught), else a Poké Ball.
   */
  function repairDex() {
    let changed = false
    const since = state.trainer?.since
    const lineHas = (id) => {
      const line = new Set([id])
      for (let grew = true; grew;) { grew = false; for (const [from, tos] of nextOf) if (line.has(from)) for (const to of tos) if (!line.has(to)) { line.add(to); grew = true } }
      return Object.values(state.mons ?? {}).some(m => line.has(m.dex))
    }
    for (const [key, c] of Object.entries(state.caught ?? {})) {
      const id = Number(key)
      if (c?.how === 'starter' && typeof since === 'number' && typeof c.lastAt === 'number' && c.lastAt < since && !lineHas(id)) {
        delete state.caught[key]
        if (state.seen) delete state.seen[key]
        console.log(`[pokedex] mended: the starter ${byId.get(id)?.ko ?? id} of an earlier start (not in this game) left the Pokédex`)
        changed = true
        continue
      }
      if (c && !c.ball) {
        const mine = Object.values(state.mons ?? {}).filter(m => m.dex === id && m.ball).sort((a, b) => (a.at ?? 0) - (b.at ?? 0))[0]
        c.ball = mine?.ball ?? 'poke-ball'
        changed = true
      }
    }
    for (const m of Object.values(state.mons ?? {})) if (m && !m.ball) { m.ball = 'poke-ball'; changed = true }
    return changed
  }
  upgradeMons()
  let traitsBackfilled = false
  function backfillTraits() {
    if (traitsBackfilled) return
    traitsBackfilled = true
    for (const m of Object.values(state.mons)) {
      if (m.gender === null) m.gender = rollGender(m.dex)
      if (m.nature === null) m.nature = rollNature()
    }
  }

  function load() {
    try {
      if (!existsSync(file)) return emptyState()
      const s = JSON.parse(readFileSync(file, 'utf8'))
      if (s.version === 2) return { ...emptyState(), ...s }
      // v1 (one starter per session): keep the dex and the luck, start the trainer fresh
      return { ...emptyState(), caught: s.caught ?? {}, seen: s.seen ?? {}, encounters: s.encounters ?? 0, sinceLegend: s.sinceLegend ?? 0, log: s.log ?? [] }
    } catch {
      return emptyState()
    }
  }

  // Two speeds: a change worth keeping (a catch, a level, a swap…) is written
  // 300 ms on; a step and nothing else waits up to stepSaveMs, since a tool
  // call is a step and rewriting the whole file on every one cost thousands of
  // writes a day. Either write holds everything changed so far; flush() writes
  // whatever waits at once (quitting).
  let saveTimer = null
  let stepTimer = null
  function writeNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
    if (stepTimer) { clearTimeout(stepTimer); stepTimer = null }
    try {
      const tmp = `${file}.tmp`
      writeFileSync(tmp, JSON.stringify(state))
      renameSync(tmp, file)
      onChange(state)
    } catch (err) {
      console.error('[pokedex] could not save:', err.message)
    }
  }
  function save() {
    if (saveTimer) return
    saveTimer = setTimeout(writeNow, 300)
    saveTimer.unref?.()
  }
  function saveSoon() {
    if (saveTimer || stepTimer) return
    stepTimer = setTimeout(writeNow, stepSaveMs)
    stepTimer.unref?.()
  }
  function flush() {
    if (saveTimer || stepTimer) writeNow()
  }
  // After the save timers exist: a 1.5.4 party joins the box, and the save says so
  if (foldParty()) save()
  if (repairDex()) save()

  function publish(event) {
    broadcast({ type: 'pokedex', state: publicState(), ...(event ? { event } : {}) })
  }

  /** Sessions holding a Pokémon right now (ended ones have handed theirs back) */
  /** A throw holds its Pokémon this long while the session starts up (before its first hook event) */
  const THROW_HOLD_MS = 10 * 60 * 1000

  /** The session holds its Pokémon now: it is open, or a throw for it is still starting up */
  function holding(sid) {
    const thrown = state.thrownAt?.[sid]
    return isActive(sid) || !!(thrown && now() - thrown < THROW_HOLD_MS)
  }
  function busyUids() {
    const busy = new Map()
    for (const [sid, uid] of Object.entries(state.assign)) {
      if (holding(sid)) busy.set(uid, sid)
    }
    return busy
  }
  /** `uid` works for a session other than `sessionId`, or helps a subagent */
  function busyElsewhere(uid, sessionId) {
    for (const [sid, u] of Object.entries(state.assign)) if (u === uid && sid !== sessionId && holding(sid)) return true
    return helpingUids().has(uid)
  }

  /**
   * Helpers: a session's subagents are worked by resting box Pokémon, one each,
   * while the subagent runs. Per run only: a
   * helper goes back to the box when its subagent stops, its session ends or
   * it has not worked for HELPER_IDLE_MS. key `${sessionId}
${agentId}` -> { uid, sessionId, lastAt }
   */
  const helpers = new Map()
  const helperKey = (sessionId, agentId) => `${sessionId}
${agentId}`
  const helpingUids = () => new Set([...helpers.values()].map(h => h.uid))
  /** The box Pokémon helping this subagent: the one already out, else a resting one at random (none when the box has none free) */
  function helperFor(sessionId, agentId) {
    const key = helperKey(sessionId, agentId)
    const have = helpers.get(key)
    if (have && state.mons[have.uid]) { have.lastAt = now(); return { uid: have.uid, isNew: false } }
    const busy = busyUids()
    const out = helpingUids()
    const rules = helperRules()
    const fits = (m) => rules.only === 'final' ? isFinal(m.dex) : rules.only === 'unevolved' ? !isFinal(m.dex) : true
    const free = state.box.filter(u => state.mons[u] && !busy.has(u) && !out.has(u) && fits(state.mons[u]))
    if (!free.length) return { uid: null, isNew: false }
    // 설정 › 서브에이전트 조력자: level high or low first (the box's order among equals), else at random
    const uid = rules.order === 'random' ? free[Math.floor(random() * free.length)]
      : free.reduce((best, u) => { const d = levelOf(state.mons[u]) - levelOf(state.mons[best]); return (rules.order === 'high' ? d > 0 : d < 0) ? u : best })
    helpers.set(key, { uid, sessionId, lastAt: now() })
    return { uid, isNew: true }
  }
  /** A session that is not working right now (its turn is over, or it stopped on an error); used only by exchange(), which nothing calls now */
  const HARD_NEEDS_YOU = new Set(['permission', 'agent-input', 'registry'])
  function sessionResting(sid) {
    const m = sessionOf(sid)?.main
    if (!m) return true
    if (m.state === 'working' || m.state === 'compacting' || m.state === 'waiting') return false
    return !(m.state === 'needs-you' && HARD_NEEDS_YOU.has(m.needsYou?.kind))
  }

  function dismissHelpers(test) {
    let any = false
    for (const [key, h] of helpers) if (test(h, key)) { helpers.delete(key); lastWorkAt.delete(key); any = true }
    return any
  }
  // When a subagent finished (by helper key): its tool calls run their hooks in the
  // background, so one from before the end can arrive after it and must not call a
  // helper back for HELPER_IDLE_MS. Kept an hour.
  const finishedAt = new Map()
  function noteFinished(key) {
    const t = now()
    finishedAt.set(key, t)
    for (const [k, at] of finishedAt) if (t - at > 60 * 60_000) finishedAt.delete(k)
  }
  const lateFor = (ev, key) => typeof ev.at === 'number' && ev.at < (finishedAt.get(key) ?? -Infinity)

  function publicState() {
    ensureTrainer()
    backfillTraits()
    const busy = busyUids()
    const assign = {}
    for (const [uid, sid] of busy) assign[sid] = uid
    return {
      caught: state.caught,
      seen: state.seen,
      trainer: state.trainer,
      mons: state.mons,
      box: state.box,
      assign,
      remembered: state.assign,
      // sessionId -> the box Pokémon helping its subagents
      helpers: [...helpers.values()].reduce((m, h) => { (m[h.sessionId] ??= []).push(h.uid); return m }, {}),
      boxLimit: BOX_LIMIT,
      dust: { balance: dustBalance(state.dust) },
      shopFx: state.shopFx ?? {},
      shopCan: shopCan(),
      eggs: state.eggs ?? [],
      encounters: state.encounters,
      sinceLegend: state.sinceLegend,
      sinceMythical: state.sinceMythical,
      pity: PITY,
      pityMythical: PITY_MYTHICAL,
      total: species.length,
      // The log views skip the bookkeeping kinds; drop them before cutting, or a run of
      // sendouts (many sessions opened, restarts) pushes every catch out of the window
      log: state.log.filter(e => !LOG_HIDDEN.has(e.kind)).slice(-PUBLIC_LOG),
      // Today's story (local day): catches, flees, evolutions, level-ups, releases
      today: state.log.filter(e => localDay(e.at) === localDay(now())),
    }
  }

  function markSeen(id) {
    state.seen[id] = (state.seen[id] ?? 0) + 1
  }

  function recordSpecies(id, info) {
    const at = now()
    const c = state.caught[id]
    if (c) {
      c.count += 1
      c.lastAt = at
      if (info.shiny) c.shiny = true
    } else {
      state.caught[id] = { count: 1, firstAt: at, lastAt: at, place: info.place, sessionId: info.sessionId, project: info.project, how: info.how, shiny: !!info.shiny, via: info.via ?? null, ball: info.ball ?? 'poke-ball' }
    }
  }

  /** Gender by the species' official rate (eighths female; -1 genderless) */
  function rollGender(dex) {
    const rate = byId.get(dex)?.genderRate
    if (rate === undefined || rate === null) return null
    if (rate < 0) return 'none'
    return random() * 8 < rate ? 'female' : 'male'
  }
  /** The ball a catch comes in, by the balls' weights (server/balls.json) */
  // Event balls (catch: false) never come from a wild catch
  const wildBalls = balls.filter(b => b.catch !== false && b.weight > 0)
  function pickBall(list) {
    const total = list.reduce((a, b) => a + b.weight, 0)
    if (!total) return 'poke-ball'
    let r = random() * total
    for (const b of list) { r -= b.weight; if (r < 0) return b.id }
    return list[list.length - 1].id
  }
  const notMaster = wildBalls.filter(b => b.id !== 'master-ball')
  /**
   * The ball of a catch: the balls' weights × the situation's boosts (ballBoosts).
   * A legendary or mythical comes in a Master Ball MASTER_FOR_LEGENDS of the time.
   */
  function rollBall(tier, ctx = {}) {
    const boost = ballBoosts(ctx)
    const weigh = (list) => list.map(b => ({ id: b.id, weight: b.weight * (boost[b.id] ?? 1) }))
    if (tier === 'legendary' || tier === 'mythical') {
      return random() < MASTER_FOR_LEGENDS ? 'master-ball' : pickBall(weigh(notMaster))
    }
    return pickBall(weigh(wildBalls))
  }

  /** A Pokémon's level: its met level grown by its work time on the 20 → 60 minute curve */
  function levelOf(m) {
    return levelFrom(m.metLevel ?? STARTER_LEVEL, m.workMs ?? 0).level
  }
  /** A wild Pokémon's level by how far it has evolved (legends and single-stage ones meet higher) */
  function wildLevel(sp, tier) {
    let stage = 0
    for (let s = sp; s?.evolvesFrom; s = byId.get(s.evolvesFrom)) stage++
    const [lo, hi] = tier === 'legendary' || tier === 'mythical' || tier === 'sub' ? [40, WILD_MAX_LEVEL]
      : stage >= 2 ? [30, WILD_MAX_LEVEL]
        : stage === 1 ? [16, 40]
          : nextOf.has(sp.id) ? [2, 25] : [10, 45]
    return lo + Math.floor(random() * (hi - lo + 1))
  }
  function rollNature() {
    return natures.length ? natures[Math.floor(random() * natures.length)].id : null
  }

  function newMon(dex, info) {
    const uid = `m${state.nextUid++}`
    state.mons[uid] = {
      uid, dex, steps: 0, evos: 0, shiny: !!info.shiny, how: info.how, place: info.place, at: now(),
      gender: info.gender !== undefined ? info.gender : rollGender(dex), nature: rollNature(), via: info.via ?? null, ball: info.ball ?? 'poke-ball',
      metLevel: info.level ?? STARTER_LEVEL, workMs: 0,
    }
    markSeen(dex)
    recordSpecies(dex, info)
    return uid
  }

  /**
   * The very first run: one starter (any generation's) and five common base-form
   * companions, all at Lv.5 in a plain Poké Ball, into the box (the starter first)
   */
  const FIRST_GIFTS = 6
  function ensureTrainer() {
    if (state.trainer || species.length === 0) return false
    const starters = STARTERS.filter(id => byId.has(id))
    if (!starters.length) return false
    const starter = starters[Math.floor(random() * starters.length)]
    state.trainer = { starter, since: now() }
    const place = placeCode.start()
    const gifts = [newMon(starter, { how: 'starter', place, ball: 'poke-ball', level: STARTER_LEVEL })]
    // Companions: common base forms that can evolve, so every one has somewhere to grow
    const pool = species.filter(s => s.tier === 'common' && !s.evolvesFrom && nextOf.has(s.id) && !STARTERS.includes(s.id))
    // Draw without replacement (a partial shuffle), so it always ends
    const deck = pool.slice()
    for (let i = 0; i < deck.length && gifts.length < FIRST_GIFTS; i++) {
      const j = i + Math.floor(random() * (deck.length - i))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
      gifts.push(newMon(deck[i].id, { how: 'gift', place, ball: 'poke-ball', level: STARTER_LEVEL }))
    }
    state.box = [...gifts, ...state.box]
    return true
  }

  /**
   * The Pokémon a session goes out with when none was thrown: of the resting ones
   * (in the box, not working a session, not helping a subagent), the one that
   * went out most recently, else the one that worked most (byRecentWork); when
   * none of them has ever worked, any of them at random. null when none rests.
   * `sessionId`'s own remembered Pokémon does not count as busy.
   */
  function pickResting(sessionId) {
    const busy = new Set()
    for (const [sid, uid] of Object.entries(state.assign)) if (sid !== sessionId && holding(sid)) busy.add(uid)
    const out = helpingUids()
    const resting = byRecentWork(state.box.filter(u => state.mons[u] && !busy.has(u) && !out.has(u)), state.mons)
    if (!resting.length) return null
    const first = state.mons[resting[0]]
    if (typeof first.outAt === 'number' || (first.workMs ?? 0) > 0) return resting[0]
    return resting[Math.floor(random() * resting.length)]
  }

  /**
   * A session's Pokémon, on each of its events: the one it remembers while that
   * one is not busy with another session, else a resting one (pickResting), sent
   * out now. With none resting the session goes without (and waits: assignWaiting).
   */
  function ensureAssigned(sessionId) {
    const have = state.assign[sessionId]
    if (have && state.mons[have] && !busyElsewhere(have, sessionId)) return { uid: have, isNew: false }
    const uid = pickResting(sessionId)
    if (!uid) { delete state.assign[sessionId]; return { uid: null, isNew: false } }
    state.assign[sessionId] = uid
    state.mons[uid].outAt = now()
    return { uid, isNew: true }
  }

  /** The session works with a Pokémon now: the one it remembers exists and is held by it */
  function hasPokemon(sessionId) {
    const uid = state.assign[sessionId]
    return !!(uid && state.mons[uid]) && busyUids().get(uid) === sessionId
  }

  /**
   * Sessions opened while no Pokémon rested (per run): sessionId -> since. The
   * map's order is the order they began waiting, the oldest first.
   */
  const waiting = new Map()

  /**
   * Give resting Pokémon to the waiting sessions, the oldest first. One that
   * ended or has a Pokémon already stops waiting; the first that finds none
   * resting ends the round. Returns whether any was sent out (the caller saves).
   */
  function assignWaiting() {
    let any = false
    for (const sid of [...waiting.keys()]) {
      if (!isActive(sid) || hasPokemon(sid)) { waiting.delete(sid); continue }
      const uid = pickResting(sid)
      if (!uid) break
      const mon = state.mons[uid]
      state.assign[sid] = uid
      mon.outAt = now()
      const event = { kind: 'sendout', id: mon.dex, name: byId.get(mon.dex)?.ko, sessionId: sid, uid, shiny: mon.shiny, at: now() }
      pushLog(event)
      publish(event)
      waiting.delete(sid)
      any = true
    }
    return any
  }
  /** A catch that went to the box may go straight to a waiting session */
  const afterCatch = (ev) => (ev?.kind === 'catch' && ev.uid ? assignWaiting() : false)

  /**
   * The encounter's tier. The daily attendance encounter (a sure uncaught
   * species) never brings a legendary or mythical: those are met in the wild
   * only, and a pity that falls due waits for the next wild encounter.
   */
  function rollTier(attendance = false) {
    if (!attendance && state.sinceMythical + 1 >= PITY_MYTHICAL) return { tier: 'mythical', pity: true }
    if (!attendance && state.sinceLegend + 1 >= PITY) return { tier: 'legendary', pity: true }
    const order = attendance ? TIER_ORDER.filter(t => !LEGENDS.has(t)) : TIER_ORDER
    let r = random() * (attendance ? order.reduce((a, t) => a + RATES[t], 0) : 1)
    for (const tier of order) {
      r -= RATES[tier]
      if (r < 0) return { tier, pity: false }
    }
    return { tier: 'common', pity: false }
  }

  /** A species' own weight in its tier before any catch (commons by capture rate) */
  function baseWeight(s, tier) {
    return tier === 'common' ? Math.max(1, s.captureRate ?? 45) : 1
  }


  /**
   * A species of the tier: uncaught ones boosted, each earlier catch of a species
   * ×RECATCH_DECAY down to RECATCH_FLOOR (the rest of the tier shares what it gives up), the terrain's
   * types ×3, commons by capture rate
   */
  function pickSpecies(tier, favoured) {
    const pool = byTier[tier]?.length ? byTier[tier] : byTier.common
    const weights = pool.map(s => {
      let w = baseWeight(s, tier)
      const caughtBefore = state.caught[s.id]?.count ?? 0
      if (!caughtBefore) w *= NEW_SPECIES_BOOST
      else w *= Math.max(RECATCH_FLOOR, RECATCH_DECAY ** caughtBefore)
      if (s.types?.some(t => favoured.includes(t))) w *= 3
      return w
    })
    let r = random() * weights.reduce((a, b) => a + b, 0)
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i]
      if (r < 0) return pool[i]
    }
    return pool[pool.length - 1]
  }

  function placeName(project, terrain, night) {
    return placeCode.wild(project, terrain, routeNumber(project), night)
  }

  /** An uncaught species of the tier, else of the nearest other non-legendary tier that still has one (null when none) */
  function uncaughtSpecies(tier) {
    const order = [tier, ...TIER_ORDER.slice().reverse().filter(t => t !== tier && !LEGENDS.has(t))]
    for (const t of order) {
      const pool = (byTier[t] ?? []).filter(s => !state.caught[s.id])
      if (pool.length) return { tier: t, sp: pool[Math.floor(random() * pool.length)] }
    }
    return null
  }

  /** `helper`: the Pokémon that met it was helping a subagent (the event says helper: true, the chat tags it) */
  function encounter(sessionId, mon, tool, attendance = false, via = null, helper = false) {
    const project = state.projects[sessionId] ?? ''
    const terrain = terrainFor(tool)
    const hour = new Date(now()).getHours()
    const night = hour >= 20 || hour < 5
    // 상점 › 만남파워 (that type ×3, as the terrain's are) and 반짝파워 (shiny ×3): wild meetings only, one each
    const fx = state.shopFx ?? (state.shopFx = {})
    // 상점 › 굴레의항아리 / 무한의피리: the next wild meeting is the one bought (the legendary through the ring, caught;
    // an uncaught sub-legendary at a 환상의 장소, two tries)
    const ringSp = !attendance && fx.ring?.dex ? byId.get(Number(fx.ring.dex)) : null
    const bought = ringSp ? 'ring' : !attendance && fx.flute?.tries > 0 ? 'flute' : null
    const lure = !attendance && !bought && fx.lure?.left > 0 ? fx.lure : null
    const sparkle = !attendance && fx.sparkle > 0
    const favoured = [...(night ? [...terrain.types, ...NIGHT_TYPES] : terrain.types), ...(lure ? [lure.type] : [])]
    let { tier, pity } = bought ? { tier: 'sub', pity: false } : rollTier(attendance)
    let sp
    if (bought === 'ring') {
      sp = ringSp
      tier = sp.tier
    } else if (bought === 'flute') {
      const left = (byTier.sub ?? []).filter(s => !state.caught[s.id])
      sp = left.length ? left[Math.floor(random() * left.length)] : pickSpecies('sub', favoured)
    } else if (attendance) {
      const pick = uncaughtSpecies(tier)
      if (!pick) return null // only legendaries and mythicals left: those come from the wild
      tier = pick.tier
      sp = pick.sp
    } else if (pity) {
      const left = (byTier[tier] ?? []).filter(s => !state.caught[s.id])
      sp = left.length ? left[Math.floor(random() * left.length)] : pickSpecies(tier, favoured)
    } else {
      sp = pickSpecies(tier, favoured)
    }
    const shiny = random() < SHINY_ODDS * (sparkle ? 3 : 1)
    if (lure) { lure.left -= 1; if (lure.left <= 0) delete fx.lure }
    if (sparkle) { fx.sparkle -= 1; if (fx.sparkle <= 0) delete fx.sparkle }
    state.encounters += 1
    // (a bought meeting leaves the pity counters alone)
    if (!bought) {
      state.sinceMythical = tier === 'mythical' ? 0 : state.sinceMythical + 1
      state.sinceLegend = tier === 'legendary' || tier === 'mythical' ? 0 : state.sinceLegend + 1
    }
    markSeen(sp.id)
    const caught = bought === 'ring' || pity || random() < CATCH[tier]
    if (bought === 'ring') delete fx.ring
    if (bought === 'flute') { fx.flute.tries -= 1; if (caught || fx.flute.tries <= 0) delete fx.flute }
    const place = bought === 'ring' ? placeCode.ring() : bought === 'flute' ? placeCode.mirage() : attendance ? placeCode.attendance(project) : placeName(project, terrain, night)
    const level = wildLevel(sp, tier)
    // The session's first encounter (Quick Ball), counted even when it flees
    const first = !attendance && !encounteredIn.has(sessionId)
    if (!attendance) encounteredIn.add(sessionId)
    let uid = null
    let toProfessor = false
    let professorDust = 0
    let ball = null
    if (caught) {
      const day = localDay(now())
      if (state.daily?.day !== day) state.daily = { day, catches: 0 }
      state.daily.catches += 1
      const gender = rollGender(sp.id)
      const caughtBefore = (state.caught[sp.id]?.count ?? 0) > 0
      ball = rollBall(tier, {
        wild: sp, level, tier, gender, first, tool, terrain: terrain.name, night, at: now(), caughtBefore,
        catchNo: state.daily.catches,
        minutes: sessionOpenedAt.has(sessionId) ? (now() - sessionOpenedAt.get(sessionId)) / 60000 : 0,
        partner: mon ? { dex: mon.dex, gender: mon.gender, level: levelOf(mon), metLevel: mon.metLevel ?? STARTER_LEVEL } : null,
      })
      // 상점 › 볼 고르기: this catch comes in the ball bought
      if (fx.ball) { ball = fx.ball; delete fx.ball }
      const info = { place, sessionId, project, how: bought ?? (pity ? 'pity' : attendance ? 'attendance' : 'wild'), shiny, via, ball, level, gender }
      if (state.box.length >= BOX_LIMIT) {
        // A full box: the Pokédex still counts it, the individual goes to the professor
        toProfessor = true
        recordSpecies(sp.id, info)
        // sent to the professor: it leaves 별의모래 as a release would
        professorDust = addDust(`prof:${sp.id}:${now()}:${state.encounters}`, rollDust(tier, !!shiny, random, level, stageOf(sp.id, stageLookup)), 'professor', { dex: sp.id })
      } else {
        // newMon marks it seen again; keep the seen count honest
        state.seen[sp.id] -= 1
        uid = newMon(sp.id, info)
        state.box.push(uid)
      }
    }
    // one that got away drops a little 별의모래
    const fleeDust = caught ? 0 : addDust(`flee:${sp.id}:${now()}:${state.encounters}`, rollRange(FLEE_DUST, random), 'flee', { dex: sp.id })
    const fresh = uid ? state.mons[uid] : null
    const event = { kind: caught ? 'catch' : 'flee', id: sp.id, name: sp.ko, tier, shiny, place, via, gender: fresh?.gender ?? null, nature: fresh?.nature ?? null, ball, level, newSpecies: caught && (state.caught[sp.id]?.count ?? 0) === 1, sessionId, partner: mon?.dex, partnerLevel: mon ? levelOf(mon) : undefined, ...(mon?.moves?.length ? { partnerMoves: [...mon.moves] } : {}), pity, attendance, uid, toProfessor, ...(professorDust || fleeDust ? { dust: professorDust || fleeDust, u: DUST_UNIT } : {}), ...(bought ? { shop: bought } : {}), ...(helper ? { helper: true } : {}), at: now() }
    pushLog(event)
    return event
  }

  // Per run: when each session was first seen, its last tool call, and whether it has met anything yet
  const sessionOpenedAt = new Map()
  const lastWorkAt = new Map()
  const encounteredIn = new Set()
  // Steps: each session's queue, when its last step was taken, and its last activity (tool call or thinking step)
  const pendingSteps = new Map()
  const lastStepAt = new Map()
  const lastActivityAt = new Map()

  /** A step's growth: work time since the last one (a break over 5 minutes is left out), level-up, evolution */
  function workStep(sessionId, mon, tool, workKey = sessionId) {
    if (!mon) return null
    let grown = null
    const last = lastWorkAt.get(workKey)
    if (last !== undefined && now() - last <= WORK_GAP_MS && now() > last) {
      const before = levelOf(mon)
      mon.workMs = (mon.workMs ?? 0) + (now() - last)
      if (levelOf(mon) > before) grown = pushLog({ kind: 'levelup', id: mon.dex, name: byId.get(mon.dex)?.ko, level: levelOf(mon), sessionId, uid: mon.uid, shiny: mon.shiny, at: now() })
    }
    lastWorkAt.set(workKey, now())
    mon.steps += 1
    warmEggs()
    // Evolution comes with a level-up, at the games' level for it
    // (not while helping a subagent when 설정 › 서브에이전트 조력자 says so)
    if (grown && !(workKey !== sessionId && helperRules().noEvolve)) {
      const evo = evolveIfDue(sessionId, mon, { terrain: terrainFor(tool).name, night: isNight(now()) })
      if (evo) { publish(grown); grown = evo }
    }
    return grown
  }

  function queueStep(sessionId, step) {
    const q = pendingSteps.get(sessionId) ?? []
    if (q.length < MAX_PENDING_STEPS) q.push(step)
    pendingSteps.set(sessionId, q)
  }

  /** Take the session's next waiting step, if STEP_SPACING has passed since its last: maybe a wild encounter */
  function drainStep(sessionId) {
    const q = pendingSteps.get(sessionId)
    if (!q?.length) return null
    // An open session with no Pokémon meets nothing: its waiting steps are dropped, not met
    // once it gets one. An ended session's backlog still drains, as before.
    if (isActive(sessionId) && !hasPokemon(sessionId)) { pendingSteps.delete(sessionId); return null }
    const last = lastStepAt.get(sessionId)
    if (last !== undefined && now() - last < stepSpacingMs) return null
    const step = q.shift()
    if (!q.length) pendingSteps.delete(sessionId)
    lastStepAt.set(sessionId, now())
    // A step meets with the Pokémon it was taken with (the partner, or a subagent's helper),
    // even if that one has gone on to another session since; a released one's step is dropped
    const mon = step.uid ? state.mons[step.uid] : null
    if (!mon) return null
    // A helper session meets as often as any: encounters follow the work done (steps), not the session count
    const roll = random()
    if (roll >= ENCOUNTER_PER_STEP) {
      // no meeting: now and then the step finds 별의모래 on the way instead (the same roll, so meetings keep their odds)
      if (roll >= ENCOUNTER_PER_STEP + WALK_DUST_ODDS) return null
      const n = addDust(`walk:${mon.uid}:${mon.steps}:${now()}`, rollRange(WALK_DUST, random), 'walk', { dex: mon.dex })
      return n ? pushLog({ kind: 'find', id: mon.dex, name: byId.get(mon.dex)?.ko, uid: mon.uid, sessionId, dust: n, u: DUST_UNIT, at: now() }) : null
    }
    return encounter(sessionId, mon, step.tool, false, step.via, step.helper === true)
  }

  /**
   * The server calls this every couple of seconds: a session that is working
   * (Claude thinking or writing) with no tool call for THINK_STEP_MS takes a
   * thinking step, and every session's waiting steps are taken in turn.
   */
  function tick() {
    if (species.length === 0) return
    let changed = false
    let worth = false
    if (dismissHelpers(h => now() - h.lastAt > HELPER_IDLE_MS)) publish(null)
    // Pokémon freed without an event here (a session the registry ended, a helper back to rest) go to waiting sessions
    if (waiting.size > 0 && assignWaiting()) worth = true
    for (const sessionId of new Set([...pendingSteps.keys(), ...lastActivityAt.keys()])) {
      const session = sessionOf(sessionId)
      // A session with no Pokémon takes no thinking steps
      if (session?.main?.state === 'working' && now() - (lastActivityAt.get(sessionId) ?? now()) >= THINK_STEP_MS && hasPokemon(sessionId)) {
        lastActivityAt.set(sessionId, now())
        const uid = state.assign[sessionId]
        const grown = workStep(sessionId, uid ? state.mons[uid] : null, null)
        if (grown) { publish(grown); worth = true }
        const prompt = String(session?.main?.lastPrompt ?? '').replace(/\s+/g, ' ').trim()
        queueStep(sessionId, { tool: null, uid, via: { tool: null, label: '#thinking', prompt: prompt ? (prompt.length > 40 ? `${prompt.slice(0, 40)}…` : prompt) : null } })
        changed = true
      }
      const met = drainStep(sessionId)
      if (met) { publish(met); worth = true; afterCatch(met) }
    }
    if (worth) save()
    else if (changed) saveSoon() // a thinking step only
  }

  function pushLog(event) {
    state.log.push(event)
    if (state.log.length > LOG_LIMIT) state.log = state.log.slice(-LOG_LIMIT)
    return event
  }

  function isFinal(dex) {
    return !nextOf.has(dex)
  }

  /** The moves it knows now (its last four by level, and the ones remembered with 하트비늘) */
  function movesOf(mon) {
    return knownMoves(mon.dex, levelOf(mon), moveData(), mon.moves ?? [])
  }
  function knowsType(mon, type) {
    const data = moveData()
    const t = data.types.findIndex(x => x.id === type)
    return movesOf(mon).some(m => data.moves[String(m)]?.t === t)
  }
  /** Friendship maxed: raised BOND_LEVELS levels by the trainer, or 평온의방울 (상점) */
  function bondedOf(mon) {
    return !!mon.friend || levelOf(mon) - (mon.metLevel ?? STARTER_LEVEL) >= BOND_LEVELS
  }
  const genderOk = (mon, sp) => !sp?.evolveGender || mon.gender === (sp.evolveGender === 1 ? 'female' : 'male')

  /**
   * Which form a Pokémon evolves into at this level-up, if any, the games' way:
   *  - level evolutions at their level (Charmander 16), a gender one only for that gender (Combee: female)
   *  - a move it must know (Yanma: Ancient Power): while it knows it (server/moves.js; 하트비늘 remembers one)
   *  - friendship: maxed (raised BOND_LEVELS levels, or 평온의방울); other level-up conditions (a place, a held
   *    item…) stand in the same way
   *  - trade evolutions: after it was traded (a swap onto a session, or a 1.5.4 PC exchange)
   *  - stones and items (and the item-like special ones): never by level — 상점 sells them (buy 'evo')
   *  - the other special ones (spins, critical hits…): level 30 (first evolution) / 40 (second)
   *  - Eevee: friendship maxed → Sylveon if it knows a fairy move, else Espeon by day, Umbreon at night; from
   *    level 30 working in the forest (Read) → Leafeon, in a cave (Bash) at night → Glaceon; stones in the shop
   */
  function evolutionFor(mon, where) {
    const level = levelOf(mon)
    const bonded = bondedOf(mon)
    if (mon.dex === EEVEE) {
      if (bonded) return knowsType(mon, 'fairy') ? 700 : where.night ? 197 : 196
      if (level < 30) return null
      if (where.terrain === '숲') return 470
      if (where.terrain === '동굴' && where.night) return 471
      return null
    }
    const ok = (nextOf.get(mon.dex) ?? []).filter((id) => {
      const sp = byId.get(id)
      if (!genderOk(mon, sp)) return false
      const at = sp?.evolveLevel ?? 30
      const how = sp?.evolveHow
      if (ITEM_ONLY.has(how)) return false
      if (sp?.evolveMove) return movesOf(mon).includes(sp.evolveMove)
      switch (how) {
        case 'level': return level >= at
        case 'level-up': return sp?.evolveMoveType ? bonded && knowsType(mon, sp.evolveMoveType) : bonded
        case 'trade': return !!mon.traded
        default: return level >= at
      }
    })
    if (!ok.length) return null
    return ok[Math.floor(random() * ok.length)]
  }

  /** The forms this item evolves the Pokémon into (상점 › 진화 아이템) */
  function evoTargets(mon, item) {
    if (mon.dex === EEVEE) {
      const forms = { 'water-stone': 134, 'thunder-stone': 135, 'fire-stone': 136, 'leaf-stone': 470, 'ice-stone': 471 }
      return forms[item] && byId.has(forms[item]) ? [forms[item]] : []
    }
    return (nextOf.get(mon.dex) ?? []).filter(id => { const sp = byId.get(id); return evoItemsFor(sp).includes(item) && genderOk(mon, sp) })
  }
  /** A friendship evolution waiting (평온의방울 would do it) */
  function friendWaits(mon) {
    if (bondedOf(mon)) return false
    if (mon.dex === EEVEE) return true
    return (nextOf.get(mon.dex) ?? []).some(id => { const sp = byId.get(id); return sp?.evolveHow === 'level-up' && !sp.evolveMove && genderOk(mon, sp) })
  }
  /** The shop's counts: how many box Pokémon each evolution item, and 평온의방울, would evolve */
  function shopCan() {
    const evo = {}
    let bell = 0
    for (const uid of state.box) {
      const mon = state.mons[uid]
      if (!mon) continue
      for (const item of Object.keys(EVO_ITEMS)) if (evoTargets(mon, item).length) evo[item] = (evo[item] ?? 0) + 1
      if (friendWaits(mon)) bell += 1
    }
    return { evo, sootheBell: bell }
  }

  /**
   * Evolve at the games' level: the next forms whose evolveLevel (from PokeAPI;
   * stone, trade and friendship evolutions get 30 / 40) the Pokémon has reached.
   * A branch (Eevee) picks one of the forms it qualifies for.
   */
  /** `asked`: the trainer's own evolving item (the 평온의방울), which a Pokémon's 진화하지 않기 does not stop */
  function evolveIfDue(sessionId, mon, where = {}, asked = false) {
    if (isFinal(mon.dex)) return null
    if (mon.noEvolve && !asked) return null
    const next = evolutionFor(mon, where)
    if (!next) return null
    return evolveTo(sessionId, mon, next)
  }
  function evolveTo(sessionId, mon, next) {
    const from = mon.dex
    mon.dex = next
    mon.evos += 1
    delete mon.traded
    markSeen(next)
    // (a first of its species: the side panel's 도감 card lists it as it does a catch)
    const first = !state.caught[next]
    recordSpecies(next, { place: placeCode.evolve(state.projects[sessionId]), sessionId, project: state.projects[sessionId], how: 'evolve', shiny: mon.shiny })
    const event = { kind: 'evolve', id: next, from, name: byId.get(next)?.ko, fromName: byId.get(from)?.ko, sessionId, uid: mon.uid, shiny: mon.shiny, newSpecies: first, at: now() }
    pushLog(event)
    return event
  }

  /**
   * A hook event the server just processed. A session's first event sends a
   * resting Pokémon out with it (unless one was thrown); a tool call is a step
   * for that Pokémon.
   */
  function noteEvent(ev, session) {
    const sessionId = ev?.sessionId
    if (!sessionId || species.length === 0) return
    const fresh = ensureTrainer()
    if (session?.project) state.projects[sessionId] = session.project
    else if (ev.project && !state.projects[sessionId]) state.projects[sessionId] = ev.project
    if (ev.type === 'session_ended') {
      if (state.thrownAt) delete state.thrownAt[sessionId]
      waiting.delete(sessionId)
      dismissHelpers(h => h.sessionId === sessionId)
      // Its Pokémon (and helpers) rest now: the oldest waiting session takes one
      assignWaiting()
      save(); publish(null); return
    }
    // Claude Code started outside spawn: listed, never given a Pokémon
    if (session?.hooked === false) return
    // A subagent finished: its helper goes back to the box
    if (ev.type === 'agent_completed' && ev.agentId) {
      noteFinished(helperKey(sessionId, ev.agentId))
      if (dismissHelpers((h, key) => key === helperKey(sessionId, ev.agentId))) {
        publish(null)
        // The helper rests now: the oldest waiting session takes it
        if (assignWaiting()) save()
      }
      return
    }
    // Waiting sessions first, the oldest first (this one too, in its place in line): a Pokémon
    // freed with no call here (a throw's hold ran out, a thrown session let its first one go)
    // must not go to this session's ensureAssigned or a new subagent's helperFor ahead of them
    if (waiting.size > 0 && assignWaiting()) save()
    const { uid, isNew } = ensureAssigned(sessionId)
    // None rests: the session waits for the next one (assignWaiting), and meets nothing meanwhile
    if (!uid && !waiting.has(sessionId)) waiting.set(sessionId, now())
    const mon = uid ? state.mons[uid] : null
    const has = !!mon && hasPokemon(sessionId)
    let event = null
    if (isNew && mon) event = { kind: 'sendout', id: mon.dex, name: byId.get(mon.dex)?.ko, sessionId, uid, shiny: mon.shiny, at: now() }
    // Attendance: the day's first event of a session with a Pokémon meets an uncaught species
    const today = localDay(now())
    if (has && state.attendedOn !== today) {
      state.attendedOn = today
      if (event) { publish(event); event = null }
      const att = encounter(sessionId, mon, ev.tool, true, catchSource(ev, session))
      if (att) { save(); publish(att); if (afterCatch(att)) save() }
    }
    if (!sessionOpenedAt.has(sessionId)) sessionOpenedAt.set(sessionId, now())
    if (ev.type === 'agent_working' && !ev.failed) {
      lastActivityAt.set(sessionId, now())
      // Inside a subagent the work is its helper's (the partner's when the box has no one free)
      const help = ev.agentId && !lateFor(ev, helperKey(sessionId, ev.agentId)) ? helperFor(sessionId, ev.agentId) : { uid: null, isNew: false }
      const worker = help.uid ? state.mons[help.uid] : mon
      if (help.isNew && !event) event = { kind: 'helper', id: worker.dex, name: byId.get(worker.dex)?.ko, sessionId, uid: help.uid, shiny: worker.shiny, at: now() }
      const grown = workStep(sessionId, worker, ev.tool, help.uid ? helperKey(sessionId, ev.agentId) : sessionId)
      if (grown) { if (event) publish(event); event = grown }
      // The step waits its turn: a burst of tool calls is met one step at a time.
      // A session with no Pokémon takes no steps (its subagents' neither)
      if (has) queueStep(sessionId, { tool: ev.tool, via: catchSource(ev, session), uid: help.uid ?? uid, ...(help.uid ? { helper: true } : {}) })
      const met = drainStep(sessionId)
      if (met) { if (event) publish(event); event = met }
    }
    if (fresh || event) {
      save()
      publish(event)
      // A catch goes straight to the oldest waiting session (after the catch is told)
      if (afterCatch(event)) save()
    } else if (ev.type === 'agent_working') {
      saveSoon() // a step only: no broadcast for every call, and no write right away
    }
  }

  /** Put another resting Pokémon (in the box, not working elsewhere, not helping) on a session; nobody moves in the box */
  function swap(sessionId, uid) {
    const current = state.assign[sessionId]
    const cur = current && state.mons[current]
    const next = state.mons[uid]
    if (!next || !state.box.includes(uid)) return { ok: false, reason: 'unknown-pokemon' }
    if (!cur || !holding(sessionId)) return place(sessionId, uid)
    if (uid === current) return { ok: false, reason: 'same' }
    if (busyElsewhere(uid, sessionId)) return { ok: false, reason: 'busy' }
    state.assign[sessionId] = uid
    next.outAt = now()
    next.traded = true // a trade: trade evolutions happen at its next level-up
    const event = { kind: 'swap', id: next.dex, from: cur.dex, name: byId.get(next.dex)?.ko, fromName: byId.get(cur.dex)?.ko, sessionId, uid, shiny: next.shiny, at: now() }
    pushLog(event)
    save()
    publish(event)
    // The one swapped out rests now: the oldest waiting session takes it
    if (assignWaiting()) save()
    return { ok: true }
  }

  /**
   * A session open without a Pokémon (none rested when it started, or it lost its
   * own) gets `uid` by hand: a sendout, as when it starts with one.
   */
  function place(sessionId, uid) {
    if (!isActive(sessionId)) return { ok: false, reason: 'ended' }
    if (busyElsewhere(uid, sessionId)) return { ok: false, reason: 'busy' }
    ensureTrainer()
    const mon = state.mons[uid]
    state.assign[sessionId] = uid
    mon.outAt = now()
    waiting.delete(sessionId)
    const event = { kind: 'sendout', id: mon.dex, name: byId.get(mon.dex)?.ko, sessionId, uid, shiny: mon.shiny, at: now() }
    pushLog(event)
    save()
    publish(event)
    return { ok: true }
  }

  /**
   * The trainer throws a Poké Ball: `uid` (any box Pokémon not working another
   * session and not helping a subagent) goes out with `sessionId`. The app calls
   * this as it opens or resumes the session, before Claude Code's first hook
   * event arrives.
   */
  function throwBall(sessionId, uid) {
    ensureTrainer()
    const mon = state.mons[uid]
    if (!mon || !state.box.includes(uid)) return { ok: false, reason: 'unknown-pokemon' }
    if (busyElsewhere(uid, sessionId)) return { ok: false, reason: 'busy' }
    state.assign[sessionId] = uid
    mon.outAt = now()
    ;(state.thrownAt ??= {})[sessionId] = now()
    const event = { kind: 'sendout', id: mon.dex, name: byId.get(mon.dex)?.ko, sessionId, uid, shiny: mon.shiny, at: now() }
    pushLog(event)
    save()
    publish(event)
    return { ok: true }
  }

  /**
   * Kept for older pages; nothing calls it; always refused now that party is [].
   * (1.5.4: a box Pokémon traded places with a resting party Pokémon.)
   */
  function exchange(boxUid, partyUid) {
    if (!state.mons[boxUid] || !state.mons[partyUid]) return { ok: false, reason: 'unknown-pokemon' }
    const b = state.box.indexOf(boxUid)
    const p = state.party.indexOf(partyUid)
    if (b === -1 || p === -1) return { ok: false, reason: 'bad-request' }
    // A party Pokémon with a session may go while that session rests: the box one takes over its session
    const sid = busyUids().get(partyUid)
    if ((sid && !sessionResting(sid)) || helpingUids().has(boxUid) || (sid && busyUids().has(boxUid))) return { ok: false, reason: 'busy' }
    state.box.splice(b, 1)
    state.party[p] = boxUid
    if (sid) state.assign[sid] = boxUid
    state.mons[boxUid].traded = true
    state.box.push(partyUid)
    const mon = state.mons[boxUid]
    const event = { kind: 'exchange', id: mon.dex, name: byId.get(mon.dex)?.ko, uid: boxUid, from: state.mons[partyUid].dex, ...(sid ? { sessionId: sid, shiny: mon.shiny } : {}), at: now() }
    pushLog(event)
    save()
    publish(event)
    return { ok: true }
  }

  /** The trainer's own box order: `order` holds exactly the box's Pokémon, each once */
  /** 진화하지 않기 (the box's switch, the Everstone's way): it levels up without evolving until switched off */
  function setNoEvolve(uid, on) {
    const mon = state.mons[uid]
    if (!mon) return { ok: false, reason: 'unknown-pokemon' }
    if (on) mon.noEvolve = true
    else delete mon.noEvolve
    save()
    publish(null)
    return { ok: true }
  }

  function arrangeBox(order) {
    if (!Array.isArray(order) || order.length !== state.box.length) return { ok: false, reason: 'bad-request' }
    const have = new Set(state.box)
    const seen = new Set()
    for (const uid of order) {
      if (typeof uid !== 'string' || !have.has(uid) || seen.has(uid)) return { ok: false, reason: 'bad-request' }
      seen.add(uid)
    }
    state.box = [...order]
    save()
    publish(null)
    return { ok: true }
  }

  /**
   * 별의모래 given by hand (a test account; server/index.js reads <runtime>/dust-grant.json at start): one ledger entry
   * per grant id, so the same file never pays twice (and two PCs merge it once)
   */
  function grantDust(id, n) {
    if (typeof id !== 'string' || !/^[\w.-]{1,40}$/.test(id) || !Number.isInteger(n) || n <= 0 || n > 100_000_000) return 0
    ensureTrainer()
    const got = addDust(`grant:${id}`, n, 'grant')
    if (got) { save(); publish(null) }
    return got
  }

  /** 별의모래 earned or spent: one ledger entry (the balance is the sum; server/shop.js) */
  function addDust(id, n, why, extra = {}) {
    if (!Array.isArray(state.dust)) state.dust = []
    if (state.dust.some(e => e?.id === id)) return 0
    state.dust.push({ id, n, u: DUST_UNIT, why, at: now(), ...extra })
    return n
  }

  // 상점 › 알: base forms of a tier (and a type), the ones not caught yet first
  const EGG_TIERS = ['common', 'rare']
  const eggPool = (tier, type) => (byTier[tier] ?? []).filter(s => !s.evolvesFrom && (!type || s.types?.includes(type)))
  const uncaughtIn = (pool) => pool.filter(s => !state.caught[s.id]?.count)
  /** The tier an egg of this item hatches into, or null when its pool has nothing left to catch (and `anyway` is off) */
  function eggTier(item, type, anyway) {
    const tiers = item === 'eggCommon' ? ['common'] : item === 'eggRare' ? ['rare'] : EGG_TIERS
    const open = tiers.filter(t => uncaughtIn(eggPool(t, type)).length)
    const any = tiers.filter(t => eggPool(t, type).length)
    const from = open.length ? open : anyway ? any : []
    if (!from.length) return null
    if (from.length === 1) return from[0]
    return random() < RATES.rare / (RATES.common + RATES.rare) ? 'rare' : 'common'
  }
  /** A step taken: every egg warms by one; a due one hatches (not into a full box: it waits) */
  function warmEggs() {
    if (!Array.isArray(state.eggs) || !state.eggs.length) return
    for (const egg of [...state.eggs]) {
      egg.steps = (egg.steps ?? 0) + 1
      if (egg.steps < egg.need || state.box.length >= BOX_LIMIT) continue
      const pool = eggPool(egg.tier, egg.type)
      const left = uncaughtIn(pool)
      const from = left.length ? left : pool
      if (!from.length) continue
      const sp = from[Math.floor(random() * from.length)]
      const shiny = random() < SHINY_ODDS
      const first = !(state.caught[sp.id]?.count)
      const uid = newMon(sp.id, { how: 'egg', place: placeCode.egg(), shiny, level: 1, ball: 'poke-ball' })
      state.box.push(uid)
      state.eggs = state.eggs.filter(e => e.id !== egg.id)
      state.hatched = { ...(state.hatched ?? {}), [egg.id]: now() }
      const event = { kind: 'hatch', id: sp.id, name: sp.ko, tier: egg.tier, shiny, uid, newSpecies: first, level: 1, at: now() }
      pushLog(event)
      save()
      publish(event)
    }
  }

  const SHOP_BALLS = new Set(wildBalls.filter(b => b.id !== 'master-ball').map(b => b.id))
  const TYPES = new Set(species.flatMap(s => s.types ?? []))
  /**
   * 상점 › 도움 아이템 (server/shop.js PRICES): checked first (short, unknown, cannot work: refused, nothing spent),
   * then one negative ledger entry, then applied. candy { uid }, stone { uid, to? }, ball { ball }, lure { type },
   * sparkle {}.
   */
  /** Box Pokémon (uids) a picker offers */
  const boxWhere = (ok) => state.box.filter(u => state.mons[u] && ok(state.mons[u]))

  /**
   * 상점: refused before paying when it cannot work. An item that needs a Pokémon, a form or a move and was given
   * none answers with what can be picked: { reason: 'pick-mon', uids } / 'pick' (forms) / 'pick-move' (moves)
   */
  function buy(item, arg = {}) {
    const evoItem = item === 'evo' ? String(arg.item ?? '') : null
    const price = item === 'evo' ? EVO_PRICE[EVO_ITEMS[evoItem]] : PRICES[item]
    if (!['candy', 'evo', 'sootheBell', 'heartScale', 'ball', 'lure', 'sparkle', 'eggRandom', 'eggType', 'eggCommon', 'eggRare', 'flute', 'ring', 'gift'].includes(item) || !price) return { ok: false, reason: 'unknown-item' }
    const mon = arg.uid ? state.mons[String(arg.uid)] : null
    if (arg.uid && !mon) return { ok: false, reason: 'unknown-pokemon' }
    let apply
    if (item === 'candy') {
      if (!mon) return { ok: false, reason: 'unknown-pokemon' }
      const { need, into } = levelFrom(mon.metLevel ?? STARTER_LEVEL, mon.workMs ?? 0)
      if (need === null) return { ok: false, reason: 'max-level' }
      apply = () => {
        mon.workMs = (mon.workMs ?? 0) + Math.ceil((need - into) * 60000) + 1
        const lv = pushLog({ kind: 'levelup', id: mon.dex, name: byId.get(mon.dex)?.ko, level: levelOf(mon), uid: mon.uid, shiny: mon.shiny, candy: true, at: now() })
        return evolveIfDue(null, mon, {}) ?? lv
      }
    } else if (item === 'evo') {
      // a stone or another evolution item: only the Pokémon (and the form) it evolves the games' way
      if (!mon) { const uids = boxWhere(m => evoTargets(m, evoItem).length > 0); return uids.length ? { ok: false, reason: 'pick-mon', uids } : { ok: false, reason: 'no-one' } }
      const options = evoTargets(mon, evoItem)
      if (!options.length) return { ok: false, reason: 'cannot-evolve' }
      const to = arg.to === undefined ? (options.length === 1 ? options[0] : null) : Number(arg.to)
      if (to === null) return { ok: false, reason: 'pick', options: [...options] }
      if (!options.includes(to)) return { ok: false, reason: 'bad-form', options: [...options] }
      apply = () => evolveTo(null, mon, to)
    } else if (item === 'sootheBell') {
      // friendship maxed: a friendship evolution happens now
      if (!mon) { const uids = boxWhere(friendWaits); return uids.length ? { ok: false, reason: 'pick-mon', uids } : { ok: false, reason: 'no-one' } }
      if (!friendWaits(mon)) return { ok: false, reason: 'cannot-evolve' }
      apply = () => { mon.friend = true; return evolveIfDue(null, mon, { night: isNight(now()) }, true) }
    } else if (item === 'heartScale') {
      // 기술 떠올리기: a move it can learn by level (or one its evolution needs) kept among its four
      if (!mon) return { ok: false, reason: 'unknown-pokemon' }
      const data = moveData()
      const needs = (nextOf.get(mon.dex) ?? []).map(id => byId.get(id)?.evolveMove).filter(Boolean)
      const knows = movesOf(mon)
      const list = remindable(mon.dex, data, needs).filter(m => !knows.includes(m))
      if (arg.move === undefined) {
        if (!list.length) return { ok: false, reason: 'no-move' }
        const lv = new Map((data.learn[String(mon.dex)] ?? []).map(([m, l]) => [m, l]))
        return { ok: false, reason: 'pick-move', moves: list.map(m => ({ id: m, n: data.moves[String(m)]?.n, t: data.types[data.moves[String(m)]?.t]?.id, lv: lv.get(m) ?? null })) }
      }
      const move = Number(arg.move)
      if (!list.includes(move)) return { ok: false, reason: 'bad-move' }
      apply = () => {
        mon.moves = [...(mon.moves ?? []).filter(m => m !== move), move].slice(-4)
        return evolveIfDue(null, mon, { night: isNight(now()) })
      }
    } else if (item === 'flute' || item === 'ring') {
      // the meeting comes at the next wild one (encounter): one waiting at a time
      if (state.shopFx?.flute || state.shopFx?.ring) return { ok: false, reason: 'waiting' }
      if (item === 'ring') {
        const sp = byId.get(Number(arg.dex))
        if (!sp || sp.tier !== 'legendary') return { ok: false, reason: 'not-legendary' }
        apply = () => { state.shopFx = { ...(state.shopFx ?? {}), ring: { dex: sp.id } }; return null }
      } else {
        apply = () => { state.shopFx = { ...(state.shopFx ?? {}), flute: { tries: 2 } }; return null }
      }
    } else if (item.startsWith('egg')) {
      const type = item === 'eggType' ? String(arg.type ?? '') : null
      if (type !== null && !TYPES.has(type)) return { ok: false, reason: 'bad-type' }
      const tier = eggTier(item, type, arg.anyway === true)
      if (!tier) return { ok: false, reason: 'all-caught' }
      apply = () => {
        state.eggs = [...(state.eggs ?? []), { id: `egg:${randomUUID()}`, item, tier, ...(type ? { type } : {}), steps: 0, need: EGG_STEPS[tier], at: now() }]
        return null
      }
    } else if (item === 'gift') {
      // 이상한소포: mythicals come by distribution in the games; this one arrives, no battle, in a Cherish Ball
      const sp = byId.get(Number(arg.dex))
      if (!sp || sp.tier !== 'mythical') return { ok: false, reason: 'not-mythical' }
      if (state.box.length >= BOX_LIMIT) return { ok: false, reason: 'box-full' }
      apply = () => {
        const first = !(state.caught[sp.id]?.count)
        const shiny = random() < SHINY_ODDS
        const uid = newMon(sp.id, { how: 'mystery', place: placeCode.gift(), shiny, level: wildLevel(sp, 'mythical'), ball: 'cherish-ball' })
        state.box.push(uid)
        return pushLog({ kind: 'gift', id: sp.id, name: sp.ko, tier: 'mythical', shiny, uid, newSpecies: first, level: state.mons[uid].metLevel, at: now() })
      }
    } else if (item === 'ball') {
      if (!SHOP_BALLS.has(String(arg.ball))) return { ok: false, reason: 'bad-ball' }
      apply = () => { state.shopFx = { ...(state.shopFx ?? {}), ball: String(arg.ball) }; return null }
    } else if (item === 'lure') {
      if (!TYPES.has(String(arg.type))) return { ok: false, reason: 'bad-type' }
      apply = () => { state.shopFx = { ...(state.shopFx ?? {}), lure: { type: String(arg.type), left: 10 } }; return null }
    } else {
      apply = () => { state.shopFx = { ...(state.shopFx ?? {}), sparkle: (state.shopFx?.sparkle ?? 0) + 10 }; return null }
    }
    if (dustBalance(state.dust) < price) return { ok: false, reason: 'short' }
    const forDex = mon?.dex ?? (item === 'gift' || item === 'ring' ? Number(arg.dex) : 0)
    addDust(`buy:${randomUUID()}`, -price, item, { ...(forDex ? { dex: forDex } : {}), ...(evoItem ? { item: evoItem } : {}) })
    const bought = { kind: 'buy', item, price, u: DUST_UNIT, id: forDex, uid: mon?.uid, ball: item === 'ball' ? String(arg.ball) : undefined, type: item === 'lure' || item === 'eggType' ? String(arg.type) : undefined, evoItem: evoItem ?? undefined, move: item === 'heartScale' ? Number(arg.move) : undefined, at: now() }
    pushLog(bought)
    const event = apply() ?? bought
    save()
    publish(event)
    return { ok: true, balance: dustBalance(state.dust) }
  }

  /** Let a resting Pokémon go (never one working a session or helping a subagent); it leaves 별의모래 */
  function release(uid) {
    const r = releaseOne(uid)
    if (!r.ok) return r
    save()
    publish(r.event)
    return { ok: true, dust: r.dust }
  }

  const ASK_TIERS = new Set(['legendary', 'mythical'])
  /**
   * Let several go at once (the box's 놓아주기): a shiny, a legendary or a mythical among them is asked first
   * ({ reason: 'ask', ask }) unless `sure`; busy or unknown ones stay (kept), the rest go; one save, one publish
   */
  function releaseMany(uids, { sure = false } = {}) {
    const list = [...new Set((Array.isArray(uids) ? uids : []).map(String))]
    if (!sure) {
      const ask = list.filter(u => { const m = state.mons[u]; return m && (m.shiny || ASK_TIERS.has(byId.get(m.dex)?.tier)) })
      if (ask.length) return { ok: false, reason: 'ask', ask }
    }
    const released = [], kept = []
    let dust = 0, last = null
    for (const u of list) {
      const r = releaseOne(u)
      if (!r.ok) { kept.push({ uid: u, reason: r.reason }); continue }
      released.push(u); dust += r.dust; last = r.event
    }
    if (released.length) { save(); publish(last) }
    return { ok: true, released, kept, dust }
  }

  function releaseOne(uid) {
    const mon = state.mons[uid]
    if (!mon) return { ok: false, reason: 'unknown-pokemon' }
    if (busyUids().has(uid) || helpingUids().has(uid)) return { ok: false, reason: 'busy' }
    const at = state.box.indexOf(uid)
    if (at !== -1) state.box.splice(at, 1)
    delete state.mons[uid]
    for (const [sid, u] of Object.entries(state.assign)) if (u === uid) delete state.assign[sid]
    // Remembered, so the next cloud sync does not bring it back from the copy uploaded before
    state.released = { ...(state.released ?? {}), [monKey(mon)]: now() }
    const tier = byId.get(mon.dex)?.tier ?? 'common'
    const dust = addDust(`rel:${monKey(mon)}`, rollDust(tier, !!mon.shiny, random, levelOf(mon), stageOf(mon.dex, stageLookup)), 'release', { dex: mon.dex })
    const event = { kind: 'release', id: mon.dex, name: byId.get(mon.dex)?.ko, uid, dust, u: DUST_UNIT, at: now() }
    pushLog(event)
    return { ok: true, dust, event }
  }

  /** The whole saved game (for the cloud copy) */
  function exportState() { return state }

  /**
   * Take a synced game: this PC's game merged with the cloud's (server/merge.js),
   * which already carries this PC's own session assignments. A party in it (a
   * copy from 1.5.4 or older) is folded into the box, as on load. The game as
   * it was is copied to pokedex.json.before-sync first, so a bad merge can be
   * undone by hand; without that copy nothing is replaced.
   */
  function importState(next) {
    if (!next || next.version !== 2) return false
    try {
      writeFileSync(`${file}.before-sync`, JSON.stringify(state))
    } catch (err) {
      console.error('[pokedex] could not back up before a sync, keeping this game:', err.message)
      return false
    }
    state = { ...emptyState(), ...next }
    upgradeMons()
    foldParty()
    repairDex()
    traitsBackfilled = false
    // A synced game may bring Pokémon that rest: waiting sessions take them
    assignWaiting()
    save()
    publish(null)
    return true
  }

  return { _warmEggs: warmEggs, noteEvent, tick, swap, throwBall, release, releaseMany, buy, exchange, arrangeBox, setNoEvolve, grantDust, publicState, exportState, importState, flush, _state: () => state }
}
