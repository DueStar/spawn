/**
 * The PC page's half of a send from the phone (docs/superpowers/specs/2026-12-10-phone-access-design.md). Main never
 * types the phone's words blind: it asks this page, which brings that session up (so its terminal is fitted and its
 * screen readable), waits for an empty prompt box, then sends exactly as the composer does (src/chat/send.ts: typed
 * without Enter, Enter only after the echo was seen). One relay at a time; nothing is retried.
 */
import { promptRow } from './chat/promptRow'
import { sendDraft, type SendDeps } from './chat/send'

export interface RelayDeps {
  /** bring that terminal's session up on the PC (the design pick does the same) */
  show(id: string): void
  readScreen(id: string): string | null
  readDim?(id: string): string | null
  /** the composer's own deps for that terminal, built when the send starts */
  sendDeps(id: string): SendDeps
  sleep(ms: number): Promise<void>
  now(): number
}

export type RelayResult = { ok: true } | { ok: false; reason: string }

/** How long the prompt box may take to show once the session is up (a hidden terminal fits, then redraws) */
export const SHOW_WAIT_MS = 3000
const POLL_MS = 100
export const TEXT_CAP = 20_000

let chain: Promise<unknown> = Promise.resolve()

export function relaySend(p: { id: string; text: string }, d: RelayDeps): Promise<RelayResult> {
  const run = chain.then(() => relayOnce(p, d), () => relayOnce(p, d))
  chain = run.catch(() => {})
  return run
}

async function relayOnce(p: { id: string; text: string }, d: RelayDeps): Promise<RelayResult> {
  const id = typeof p?.id === 'string' ? p.id : ''
  const text = typeof p?.text === 'string' ? p.text : ''
  if (!id || !text.trim() || text.length > TEXT_CAP) return { ok: false, reason: 'invalid' }
  d.show(id)
  const until = d.now() + SHOW_WAIT_MS
  for (;;) {
    const row = promptRow(d.readScreen(id), d.readDim?.(id))
    if (row.kind === 'empty') break
    // (words already on the prompt row: the phone's would be added to them; never typed over)
    if (row.kind === 'text') return { ok: false, reason: 'prompt-busy' }
    if (row.why === 'dialog') return { ok: false, reason: 'waiting' }
    if (d.now() >= until) return { ok: false, reason: 'screen' }
    await d.sleep(POLL_MS)
  }
  try {
    const r = await sendDraft({ id, text, images: [] }, d.sendDeps(id))
    return r.ok ? { ok: true } : { ok: false, reason: r.reason }
  } catch { return { ok: false, reason: 'error' } }
}
