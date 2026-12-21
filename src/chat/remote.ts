/**
 * Remote Control (/remote-control, /rc) for one session, from its header's 원격 pill (src/components/RemoteChip.tsx):
 * whether it is on (read by the chat worker from the transcript: electron/remoteControl.cjs), and turning it on or off.
 *
 * On: `/rc` sent as the composer sends a command (src/chat/send.ts), so it goes only onto an
 * empty prompt. Off: `/rc` the same way, then its panel's "Disconnect this session" row picked on the screen
 * (src/chat/dialog.ts answerDialog). A panel not seen, or without that row, is left as it is: the chat shows it as a
 * card (DialogCard) and the terminal has it, for the user to pick.
 */

import { answerDialog, parseDialog, type DialogDeps, type Dialog } from './dialog'
import { sendDraft, type SendDeps, type SendResult } from './send'

export type RemoteState = { state: 'on'; url?: string } | { state: 'off'; reason?: string } | { state: 'unknown' }

/** The panel's row that turns it off */
const DISCONNECT = /^Disconnect this session\b/i

/** The /remote-control panel on the screen, and its Disconnect row, or null */
export function disconnectRow(d: Dialog | null): number | null {
  if (!d || d.numbered || !/Remote Control/i.test(d.title)) return null
  const i = d.options.findIndex(o => DISCONNECT.test(o.label.trim()))
  return i >= 0 ? i : null
}

/** Why it went off, in the user's words (the transcript's English reason; anything else as it was said) */
export function reasonWords(reason: string | undefined): string | null {
  if (!reason) return null
  if (/Session creation failed/i.test(reason)) return '시작할 때 연결하지 못했어요'
  if (/Couldn't reconnect/i.test(reason)) return '이어서 열 때 다시 연결하지 못했어요'
  if (/account or organization changed/i.test(reason)) return '로그인한 계정이 바뀌었어요'
  return reason
}

export type ToggleResult =
  | { ok: true }
  | { ok: false; why: 'send'; send: SendResult }
  | { ok: false; why: 'panel' }

/** How long the panel may take to show after `/rc` (Claude Code draws it at once; the screen is read every 100 ms) */
export const PANEL_WAIT_MS = 3000

/**
 * On: `/rc` alone. Since Claude Code 2.1.347 words after it are a message for Claude, not the session's name (a name
 * sent there went in as a prompt, 2026-12-21); the name comes from the widget's own `/rename`.
 */
export async function turnOn(id: string, d: SendDeps): Promise<ToggleResult> {
  const r = await sendDraft({ id, text: '/rc', images: [] }, d)
  return r.ok ? { ok: true } : { ok: false, why: 'send', send: r }
}

/** Off: `/rc`, then its panel's Disconnect row */
export async function turnOff(id: string, d: SendDeps, keys: Omit<DialogDeps, 'read' | 'sleep'>, waitMs = PANEL_WAIT_MS): Promise<ToggleResult> {
  const r = await sendDraft({ id, text: '/rc', images: [] }, d)
  if (!r.ok) return { ok: false, why: 'send', send: r }
  const read = () => d.readScreen(id)
  for (let w = 0; w <= waitMs; w += 100) {
    const row = disconnectRow(parseDialog(read()))
    if (row !== null) {
      const done = await answerDialog(row, { read, sleep: d.sleep, ...keys })
      return done.ok ? { ok: true } : { ok: false, why: 'panel' }
    }
    await d.sleep(100)
  }
  return { ok: false, why: 'panel' }
}
