/**
 * The page's half of a chat send. Main types the
 * text without Enter (chat.send) and presses Enter only on a submit whose echo the page saw
 * (chat.submit); this is everything in between:
 *
 *   0. the session waits on the user → refused here (`waiting`)
 *   1. the prompt row read from the page's own terminal buffer; not readable → refused here (`screen`)
 *   2. the provisional bubble (not for a slash command), chat.send
 *   3. the echo watched every 50 ms for 10 s (+ 2 s an image): a dialog stops at once; a row not right yet
 *      (empty, half drawn, another text) is watched on — a slow PC drew it late and lost the Enter (1.13.6);
 *      once it is right, main's minimum before Enter is waited out here and the screen read once more
 *   4. chat.submit with what was seen last; the bubble is sent, or it goes and the text is said to be
 *      left on the terminal's prompt row (`leftOnPrompt`: sending again would double it)
 *
 * One send at a time per terminal, decided before anything is awaited (a double click, a key
 * repeat). Nothing is ever retried. Bridge, screen and clock are injected (tests, the QA page).
 */

import { echoState, promptRow, screenShape, type EchoState } from './promptRow'
import { parseDialog } from './dialog'
import type { Outbox, OutboxImage } from './outbox'
import type { EchoVerdict, Expect, LensStatus, ScreenVerdict, SendRefusal, SubmitRefusal } from './types'

export interface SendDeps {
  bridge: {
    send(p: { id: string; sendId: string; text: string; images: string[]; screen: ScreenVerdict; shell?: boolean; noDialog?: boolean }): Promise<{ ok: true; expect: Expect; command: boolean; minEnterMs?: number } | { ok: false; reason: SendRefusal }>
    submit(p: { id: string; sendId: string; echo: EchoVerdict }): Promise<{ ok: true } | { ok: false; reason: SubmitRefusal }>
    /** spawn.log only (1.5.3): why the page found no prompt box, and the masked shape it read */
    diag?(p: { id: string; why: string; shape: string }): void
  }
  /** the terminal's last lines as text (src/termMetrics.ts termText) */
  readScreen(id: string): string | null
  /** (1.6.2) the same lines' dim marks (src/termMetrics.ts termDim), read right after the text; absent: none */
  readDim?(id: string): string | null
  now(): number
  sleep(ms: number): Promise<void>
  outbox: Outbox
  newId(): string
  status: LensStatus | null
  /** the largest transcript order the page has (src/chat/outbox.ts baselineOf) */
  baseline: number
}

/** `row` (1.6.2): with main's prompt-busy, the text on the terminal's prompt row, so the note can say what is there */
export type SendResult = { ok: true; command: boolean } | { ok: false; reason: SendRefusal | SubmitRefusal; leftOnPrompt: boolean; row?: string }

// (1.13.6: 1.5 s + 0.5 s lost sends on a busy PC — the text drawn late was left on the prompt row, no Enter)
const ECHO_MS = 10_000
const ECHO_IMAGE_MS = 2000
const POLL_MS = 50

/** A margin over main's minimum before Enter (two processes, one clock, rounding) */
const ENTER_MARGIN_MS = 20

/** As main sanitises the start: blank lines before the first one with text go (electron/chatInput.cjs sanitize) */
const dropLeadingBlank = (s: string) => s.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '')

/**
 * The same test main makes (electron/chatInput.cjs isCommand): a one-line slash command, typed as
 * is. Main's answer decides; the page uses this for the hint and the bubble shown before it.
 */
export function isCommandText(text: string): boolean {
  const s = dropLeadingBlank(String(text ?? '')).replace(/\s+$/, '')
  return !s.includes('\n') && !s.includes('\t') && /^\/[A-Za-z][\w:.-]{0,63}(?:[ \t]|$)/.test(s)
}

/** A lone surrogate (half of a pair) as the terminal and main show it: U+FFFD */
export function wellFormed(s: string): string {
  return s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�')
}

/** Terminals with a send running on this page */
const busy = new Set<string>()

/** A random id for one send (main accepts each once) */
export function newSendId(): string {
  const b = new Uint8Array(12)
  crypto.getRandomValues(b)
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

export async function sendDraft(draft: { id: string; text: string; images: OutboxImage[]; shell?: boolean }, d: SendDeps): Promise<SendResult> {
  const { id } = draft
  const text = draft.text.replace(/\s+$/, '')
  if (busy.has(id)) return { ok: false, reason: 'sending', leftOnPrompt: false }
  // (the text and its dim marks read one after the other, in one task: both of one buffer)
  const rowScreen = d.readScreen(id)
  const dim = d.readDim?.(id) ?? null
  const row = promptRow(rowScreen, dim)
  // (the screen shows the prompt box and no dialog over it: main may let a stale wait go)
  const noDialog = row.kind !== 'unknown' && parseDialog(rowScreen) === null
  // (a card open for this session: it is answered first; Enter here never answers it)
  // (a wait whose dialog the screen no longer shows — a question dismissed with Esc in the terminal, no
  // hook after it — never holds the composer: only a card still answerable here, or a dialog on the screen, does)
  const asks = d.status?.asks ?? []
  const waits = d.status?.state === 'waiting' || asks.length > 0
  if (waits && (!noDialog || asks.some(a => a.state === 'open'))) return { ok: false, reason: 'waiting', leftOnPrompt: false }
  if (row.kind === 'unknown') {
    try { d.bridge.diag?.({ id, why: row.why, shape: screenShape(d.readScreen(id)) }) } catch { /* only a log line */ }
    return { ok: false, reason: 'screen', leftOnPrompt: false }
  }
  busy.add(id)
  try {
    const sendId = d.newId()
    // the bubble shows at once, from the page's own guess; main's answer decides (a command has none)
    // (a `!` command shows as its shell row once the record has it: no bubble)
    let bubble = !draft.shell && !(isCommandText(text) && !draft.images.length)
    const local = `${sendId}`
    const shown = wellFormed(dropLeadingBlank(text))
    const addBubble = () => d.outbox.add({ local, text: shown, images: draft.images, state: 'sending', at: d.now(), baseline: d.baseline })
    if (bubble) addBubble()
    let sent: Awaited<ReturnType<SendDeps['bridge']['send']>>
    // (1.6.2) text whose dim marks were read says whether anyone typed it; without marks main's ledger decides
    const screen: ScreenVerdict = row.kind !== 'text' ? row.kind : row.typed === undefined ? 'text' : row.typed ? 'typed' : 'suggestion'
    try {
      sent = await d.bridge.send({ id, sendId, text, images: draft.images.map(i => i.token), screen, shell: draft.shell || undefined, ...(noDialog ? { noDialog: true } : {}) })
    } catch {
      sent = { ok: false, reason: 'no-session' }
    }
    if (!sent.ok) {
      // nothing was typed: the draft and its chips stay in the composer, so do their pictures
      if (bubble) d.outbox.remove(local, false)
      if (sent.reason === 'prompt-busy' || sent.reason === 'prompt-unknown') {
        // spawn.log: what the row looked like, masked, and which of its characters were dim (~)
        const marks = typeof dim === 'string' ? screenShape(dim.replace(/d/g, '~')) : '(no dim marks)'
        try { d.bridge.diag?.({ id, why: sent.reason, shape: `${screenShape(rowScreen)}\n-- dim --\n${marks}` }) } catch { /* only a log line */ }
      }
      if ((sent.reason === 'prompt-busy' || sent.reason === 'prompt-unknown') && row.kind === 'text') return { ok: false, reason: sent.reason, leftOnPrompt: false, row: row.text }
      return { ok: false, reason: sent.reason, leftOnPrompt: false }
    }
    const answeredAt = d.now()
    // what the row showed before the paste (a suggestion, the placeholder): seen again, it is not drawn yet
    const before = row.kind === 'text' ? row.text : null
    if (sent.command && bubble) { d.outbox.remove(local, false); bubble = false }
    else if (!sent.command && !bubble) { addBubble(); bubble = true }
    // the echo, on the page's own screen
    const limit = ECHO_MS + ECHO_IMAGE_MS * sent.expect.images
    // (counted in polls, so a clock set back or stopped never makes it endless; and by the clock, at
    // twice the limit, so slow reads of the screen never outlast main's patience)
    let seen: EchoState = 'pending'
    for (let waited = 0; ; waited += POLL_MS) {
      seen = echoState(d.readScreen(id), sent.expect, before)
      // (only ok or a dialog ends it early: a mismatch may be the text half drawn, and is said only at the end)
      if (seen === 'ok' || seen === 'blocked' || waited >= limit || d.now() - answeredAt >= 2 * limit) break
      await d.sleep(POLL_MS)
    }
    // the echo is there: wait out main's minimum before Enter, then look once more (a dialog that
    // opened meanwhile, another text) — the screen is read last right before Enter is asked for
    if (seen === 'ok') {
      const rest = answeredAt + (typeof sent.minEnterMs === 'number' ? sent.minEnterMs : 150) + ENTER_MARGIN_MS - d.now()
      if (rest > 0) await d.sleep(rest)
      seen = echoState(d.readScreen(id), sent.expect, before)
    }
    const echo: EchoVerdict = seen === 'pending' ? 'timeout' : seen
    let done: Awaited<ReturnType<SendDeps['bridge']['submit']>>
    try {
      done = await d.bridge.submit({ id, sendId, echo })
    } catch {
      done = { ok: false, reason: 'no-session' }
    }
    if (!done.ok) {
      if (bubble) d.outbox.remove(local)
      return { ok: false, reason: done.reason, leftOnPrompt: true }
    }
    if (bubble) d.outbox.mark(local, 'sent', d.now())
    return { ok: true, command: sent.command }
  } finally {
    busy.delete(id)
  }
}
