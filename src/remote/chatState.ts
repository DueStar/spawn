/**
 * One stream's conversation on the phone: the PC page's own pure `applyUpdate` (src/chat/store.ts),
 * plus what a single stream needs around it. The server resyncs a view when its stream opens, so the
 * first update of every connection is a reset; until it comes, other updates only carry their status
 * (a status that raced ahead of the reset is not a gap). After the reset a gap means an update was
 * lost: the stream is opened again, which brings a fresh reset.
 */

import { applyUpdate, EMPTY_CHAT, type ChatState } from '../chat/store'
import type { ChatUpdate, LensStatus } from '../chat/types'

export { EMPTY_CHAT, type ChatState }

export interface StreamChat {
  chat: ChatState
  /** This connection has not had its reset yet */
  awaiting: boolean
}

export const freshStream = (chat: ChatState = EMPTY_CHAT): StreamChat => ({ chat, awaiting: true })

/** One update of the stream for `id`: the next state, and whether the stream must be opened again */
export function stepStream(s: StreamChat, u: ChatUpdate, id: string): { next: StreamChat; reopen: boolean } {
  if (!u || u.id !== id || !Array.isArray(u.ops) || typeof u.rev !== 'number') return { next: s, reopen: false }
  const resets = u.ops[0]?.op === 'reset'
  if (s.awaiting && !resets) {
    const st = [...u.ops].reverse().find(o => o.op === 'status') as { status: LensStatus } | undefined
    if (!st) return { next: s, reopen: false }
    return { next: { ...s, chat: { ...s.chat, status: st.status } }, reopen: false }
  }
  const { state, gap } = applyUpdate(s.chat, u)
  if (gap) return { next: s, reopen: true }
  return { next: { chat: state, awaiting: false }, reopen: false }
}
