/**
 * A session's cast over time: which Pokémon it had from when. The chat draws each answer's head with the Pokémon the
 * session had at the answer's time, so sending out another one changes only what is said after it. Pure: theme.ts keeps
 * the steps (and saves them), the chat asks `stepAt`.
 */

export interface CastStep { at: number; dex: number; shiny: boolean }

/** The newest steps kept for a session (a swap now and then: this is more than a session sees in its life) */
export const HISTORY_MAX = 60

/** A step added to the list: the same Pokémon again adds none; the newest HISTORY_MAX are kept. The list given is not changed. */
export function pushStep(steps: readonly CastStep[], next: CastStep): CastStep[] {
  const last = steps[steps.length - 1]
  if (last && last.dex === next.dex && last.shiny === next.shiny) return [...steps]
  const out = [...steps, next]
  return out.length > HISTORY_MAX ? out.slice(out.length - HISTORY_MAX) : out
}

/**
 * The step a time falls in: the last one that is not after it; before the first, the first (the earliest known: the app
 * could not see further back). Null for no time or no steps: the caller uses the session's current Pokémon.
 */
export function stepAt(steps: readonly CastStep[], at: number | null): CastStep | null {
  if (at === null || !steps.length) return null
  let found = steps[0]
  for (const s of steps) { if (s.at <= at) found = s; else break }
  return found
}
