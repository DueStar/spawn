/**
 * theme.ts — the Pokédex data and who each session is drawn as: the
 * Pokémon the server sent out with it (src/pokedexStore.ts casts it), a Poké
 * Ball until then. The cast is kept in localStorage so a reload does not
 * flash a ball, and shared between the app's windows through the storage event.
 */

import { useSyncExternalStore } from 'react'
// The slim half of src/pokemon/pokedex.json (vite.pokedex.ts); the flavor
// texts are in virtual:pokedex-text, loaded with the Pokédex view
import POKEDEX from 'virtual:pokedex'
import { nameOf } from './i18n'
import { pushStep, stepAt, type CastStep } from './castHistory'

export interface PokemonEntry {
  id: number
  ko: string
  en: string
  /** Official Japanese name (tools/fetch-i18n.mjs) */
  ja?: string
  types: string[]
  evolvesFrom: number | null
  /** Height in decimetres (PokeAPI) */
  heightDm?: number
  gen?: number
  tier?: 'common' | 'rare' | 'sub' | 'legendary' | 'mythical'
}

/** Stand-in while a session waits for the server to send its Pokémon out */
const BALL: PokemonEntry = { id: 0, ko: '몬스터볼', en: 'Poké Ball', ja: 'モンスターボール', types: [], evolvesFrom: null, heightDm: 2 }

export const POKEMON: readonly PokemonEntry[] = POKEDEX
const BY_ID = new Map(POKEMON.map(p => [p.id, p]))
export function pokemonById(id: number): PokemonEntry | undefined { return id === 0 ? BALL : BY_ID.get(id) }

/** The Pokémon HOME artwork of a species (trimmed, fits 128 px); 0 is the Poké Ball */
export function spriteUrl(id: number, shiny = false): string {
  if (!id) return '/sprites/spawn-ball.png'
  return `/sprites/pokemon/${shiny ? 'art-shiny' : 'art'}/${id}.png`
}

/**
 * The Scarlet/Violet box icon of a species (small, facing a little left), for
 * where a session is drawn small: the panel beside the terminal and the tabs
 * above it. The games have no shiny icon, so a shiny session shows ✨ in its
 * name (sessionName) instead. 0 is the Poké Ball.
 */
export function iconUrl(id: number): string {
  if (!id) return '/sprites/spawn-ball.png'
  return `/sprites/pokemon/icon/${id}.png`
}

// ---------------------------------------------------------------------------
// Session cast
// ---------------------------------------------------------------------------

interface Cast { dex: number; shiny: boolean }

const CAST_KEY = 'spawn-session-cast'
// each session's cast over time (castHistory.ts): the chat draws an answer with the Pokémon of its own time
const STEPS_KEY = 'spawn-session-cast-steps'
let cast: Record<string, Cast> = loadCast()
let steps: Record<string, CastStep[]> = loadSteps()
let version = 0
const listeners = new Set<() => void>()

function loadCast(): Record<string, Cast> {
  const out: Record<string, Cast> = {}
  try {
    const saved = JSON.parse(localStorage.getItem(CAST_KEY) ?? 'null')
    if (saved && typeof saved === 'object') {
      for (const [sessionId, c] of Object.entries(saved as Record<string, Partial<Cast>>)) {
        if (c && typeof c.dex === 'number' && BY_ID.has(c.dex)) out[sessionId] = { dex: c.dex, shiny: c.shiny === true }
      }
    }
  } catch {}
  return out
}

/** The saved steps; a session with a cast and no steps (from before they were kept) starts at its current Pokémon, from the beginning */
function loadSteps(): Record<string, CastStep[]> {
  const out: Record<string, CastStep[]> = {}
  try {
    const saved = JSON.parse(localStorage.getItem(STEPS_KEY) ?? 'null')
    if (saved && typeof saved === 'object') {
      for (const [sessionId, list] of Object.entries(saved as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue
        const ok = list.filter((s): s is CastStep => !!s && typeof s.at === 'number' && typeof s.dex === 'number' && BY_ID.has(s.dex)).map(s => ({ at: s.at, dex: s.dex, shiny: s.shiny === true }))
        if (ok.length) out[sessionId] = ok
      }
    }
  } catch {}
  for (const [sessionId, c] of Object.entries(cast)) if (!out[sessionId]) out[sessionId] = [{ at: 0, dex: c.dex, shiny: c.shiny }]
  return out
}

function changed() {
  version++
  try { localStorage.setItem(CAST_KEY, JSON.stringify(cast)) } catch {}
  try { localStorage.setItem(STEPS_KEY, JSON.stringify(steps)) } catch {}
  listeners.forEach(l => l())
}

// Another window of the app changed the cast: pick it up
try {
  window.addEventListener('storage', (e) => {
    if (e.key !== CAST_KEY) return
    cast = loadCast()
    steps = loadSteps()
    version++
    listeners.forEach(l => l())
  })
} catch {}

/** Re-renders when the cast changes (a session sent a new Pokémon). */
export function useTheme(): number {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    () => version,
    () => 0,
  )
}

/** Draw a session as this Pokémon. */
export function castSession(sessionId: string, dex: number, shiny = false) {
  const prev = cast[sessionId]
  if (!BY_ID.has(dex) || (prev && prev.dex === dex && prev.shiny === shiny)) return
  cast = { ...cast, [sessionId]: { dex, shiny } }
  // the first Pokémon a session is seen with has been its from the start; a later one only from now
  steps = { ...steps, [sessionId]: pushStep(steps[sessionId] ?? [], { at: steps[sessionId]?.length ? Date.now() : 0, dex, shiny }) }
  changed()
}

/** The session's Pokémon at a time (an answer's): its step then, null when the time or the steps are not known (the caller uses the current one) */
export function castAt(sessionId: string, at: number | null): Cast | null {
  const s = stepAt(steps[sessionId] ?? [], at)
  return s ? { dex: s.dex, shiny: s.shiny } : null
}

/** The picture and name for a Pokémon of a session's past (what sessionSprite / sessionArt / sessionName say of the current one) */
export function castLook(c: { dex: number; shiny: boolean }): { sprite: string; art: string; name: string } {
  const p = BY_ID.get(c.dex)
  return { sprite: iconUrl(c.dex), art: spriteUrl(c.dex, c.shiny), name: p ? (c.shiny ? `✨${nameOf(p)}` : nameOf(p)) : '' }
}

/** The session's Pokémon, as its box icon (the panel and the terminal tabs). */
export function sessionSprite(sessionId: string): string {
  return iconUrl(cast[sessionId]?.dex ?? 0)
}

/** The session's Pokémon as its large picture (the chat view's empty state); the ball while it has none */
export function sessionArt(sessionId: string): string {
  const c = cast[sessionId]
  return spriteUrl(c?.dex ?? 0, !!c?.shiny)
}

/** The name a session goes by: its Pokémon's (✨ when shiny), or `fallback` while it is a ball. */
export function sessionName(sessionId: string, fallback: string): string {
  const c = cast[sessionId]
  const p = c && BY_ID.get(c.dex)
  if (!p) return fallback
  return c.shiny ? `✨${nameOf(p)}` : nameOf(p)
}
