/**
 * carry — what the page should still show when the app swaps its window
 * (widget <-> window builds a new one) or starts again: the open tab, the
 * chosen session, an unsent instruction and where the Pokédex was scrolled.
 * Per PC, in localStorage.
 */

export interface Carried {
  view?: 'terminal' | 'dex' | 'box' | 'today' | 'rank' | 'board' | 'shop'; target?: string | null; text?: string; dexScroll?: number; dexPick?: { id: number; at: number } | null
  /** The chat view: each session's 채팅 / 터미널 choice (session ids only, at most 24: src/chat/lensMode.ts) */
  chatModes?: Record<string, 'chat' | 'terminal'>
  /** the one 채팅 / 터미널 choice for every session, and the session tabs on the right (src/sessionTabs.ts) */
  chatModeAll?: 'chat' | 'terminal'
  tabs?: string[]
}

/** A species to open the Pokédex at, if it was asked for in the last few seconds (a clicked notification) */
export function freshDexPick(): number | null {
  const p = readCarry().dexPick
  return p && typeof p.id === 'number' && Date.now() - p.at < 5000 ? p.id : null
}

const KEY = 'spawn-carry'

export function readCarry(): Carried {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}')
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}

export function writeCarry(patch: Carried) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...readCarry(), ...patch })) } catch { /* not kept */ }
}

/** The mode the window was built for (?mode=), so the first paint is already right. */
export function modeFromUrl(): 'widget' | 'window' | 'fullscreen' {
  const m = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('mode') : null
  return m === 'window' || m === 'fullscreen' ? m : 'widget'
}
