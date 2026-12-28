/**
 * A session moved to another folder, from the folder name in its header (src/components/FolderMenu.tsx): Claude Code's
 * own `/cd`, so the conversation goes on. It may first ask whether the folder is trusted: that is the user's to answer,
 * so this only waits. Once the screen says "Moved to", main learns the tab's new folder (terminals.cjs moved).
 */
import { sendDraft, type SendDeps, type SendResult } from './send'

const flat = (s: string) => s.replace(/\s+/g, '').toLowerCase()

/** The screen's last `/cd <dir>` is followed by Claude Code's "Moved to" (a long path wraps: spaces do not count) */
export function movedTo(screen: string | null, dir: string): boolean {
  const s = flat(screen ?? '')
  const asked = s.lastIndexOf(flat(`/cd ${dir}`))
  return asked >= 0 && s.indexOf('movedto', asked) >= 0
}

/** The trust question may wait for the user this long */
export const MOVE_WAIT_MS = 180_000
const POLL_MS = 300

export type MoveResult = { ok: true } | { ok: false; why: 'send'; reason: string } | { ok: false; why: 'wait' }

export interface MoveDeps {
  /** the chat's send (an empty prompt only), or the plain one of a session without the chat */
  send(text: string): Promise<{ ok: true } | { ok: false; reason: string }>
  read(): string | null
  sleep(ms: number): Promise<void>
  /** the terminal is still there */
  alive(): boolean
}

export async function moveFolder(dir: string, d: MoveDeps, waitMs = MOVE_WAIT_MS): Promise<MoveResult> {
  const r = await d.send(`/cd ${dir}`)
  if (!r.ok) return { ok: false, why: 'send', reason: r.reason }
  for (let w = 0; w <= waitMs && d.alive(); w += POLL_MS) {
    if (movedTo(d.read(), dir)) return { ok: true }
    await d.sleep(POLL_MS)
  }
  return { ok: false, why: 'wait' }
}

/** moveFolder's send through the chat (src/chat/send.ts) */
export const chatSend = (id: string, d: SendDeps) => async (text: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
  const r: SendResult = await sendDraft({ id, text, images: [] }, d)
  return r.ok ? { ok: true } : { ok: false, reason: r.reason }
}

/** Why it was not sent, in the user's words */
export function sendNote(reason: string): string {
  if (reason === 'prompt-busy' || reason === 'typing') return '입력 줄에 글이 있어서 폴더를 바꾸지 않았어요. 비운 뒤 다시 해 주세요'
  if (reason === 'waiting') return '답을 기다리는 질문이 있어서 폴더를 바꾸지 않았어요'
  return '폴더를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요'
}
