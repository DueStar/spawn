/**
 * Which wild battles the chat is playing right now (src/components/chat/BattleLog.tsx reports each scene), so the side
 * panel's 도감 card does not tell a catch before its battle has: the user's words, "아직 잡은지 안잡은지 모르는 싸우는
 * 상태에서 이미 … 도감갱신목록에 떠있으니까 스포당하는기분이야". A catch also waits HOLD_MS after it comes, the moment
 * before its scene can start.
 */
import { useEffect, useState } from 'react'
import type { DexEvent } from './pokedexStore'

/** A catch waits this long before the card lists it (the chat's scene starts within it) */
export const HOLD_MS = 4000
const SHOWN = 6

/** A meeting's key: when it happened and who */
export const battleKey = (e: { at: number; id?: number; dex?: number }): string => `${e.at}:${e.id ?? e.dex}`

const playing = new Set<string>()
const listeners = new Set<() => void>()
const changed = () => { for (const f of listeners) f() }

export function battleStarted(e: { at: number; id?: number; dex?: number }): void { playing.add(battleKey(e)); changed() }
export function battleEnded(e: { at: number; id?: number; dex?: number }): void { if (playing.delete(battleKey(e))) changed() }
export const playingNow = (): ReadonlySet<string> => playing

/** The card's Pokémon, newest first: catches told, and evolutions that filled a new entry */
export function recentMons(log: DexEvent[], busy: ReadonlySet<string>, now: number): DexEvent[] {
  return log.filter(e => (e.kind === 'catch' && !busy.has(battleKey(e)) && now - e.at >= HOLD_MS) || (e.kind === 'evolve' && e.newSpecies === true))
    .slice(-SHOWN).reverse()
}

/** The scenes playing, and a tick when a held catch comes due (the card is drawn again then) */
export function useRecentMons(log: DexEvent[]): DexEvent[] {
  const [, setTick] = useState(0)
  useEffect(() => {
    const f = () => setTick(n => n + 1)
    listeners.add(f)
    return () => { listeners.delete(f) }
  }, [])
  const now = Date.now()
  const due = log.filter(e => e.kind === 'catch' && now - e.at < HOLD_MS).map(e => HOLD_MS - (now - e.at))
  const next = due.length ? Math.max(50, Math.min(...due) + 20) : 0
  useEffect(() => {
    if (!next) return
    const timer = setTimeout(() => setTick(n => n + 1), next)
    return () => clearTimeout(timer)
  })
  return recentMons(log, playing, now)
}
