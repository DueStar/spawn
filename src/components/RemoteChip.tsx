/**
 * RemoteChip — the session header's 원격 pill: whether this Claude Code session's Remote Control (/remote-control)
 * is on, and a click that turns it on or off (src/chat/remote.ts). The state is read from the transcript by the chat
 * worker (electron/remoteControl.cjs), asked every few seconds while the window is in front and more often for a
 * while after a click; the pill shows the new state only once the transcript says it.
 *
 * Shown only for a Claude Code session the chat can speak to (armed); in 업무 모드 too (no game words).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { bridge } from '../desktop'
import { t } from '../i18n'
import { RemoteIcon } from './Icons'
import { chatStore } from '../chat/store'
import { outboxFor } from '../chat/outbox'
import { newSendId, type SendDeps } from '../chat/send'
import { termDim, termText } from '../termMetrics'
import { reasonWords, turnOff, turnOn, type RemoteState, type ToggleResult } from '../chat/remote'

const POLL_MS = 4000
const POLL_FAST_MS = 1000
const FAST_FOR_MS = 15_000
const NOTE_MS = 5000

/** What a refused click says */
function noteOf(r: ToggleResult): string | null {
  if (r.ok) return null
  if (r.why === 'panel') return '/rc를 보냈지만 끄는 줄을 찾지 못했어요. 터미널이나 채팅의 원격 제어 창에서 Disconnect this session을 골라 주세요'
  const reason = r.send.ok ? null : r.send.reason
  if (reason === 'prompt-busy') return '입력 줄에 글이 있어서 보내지 않았어요. 비운 뒤 다시 눌러 주세요'
  if (reason === 'waiting') return '답을 기다리는 질문이 있어서 보내지 않았어요'
  return '보내지 못했어요. 잠시 뒤 다시 눌러 주세요'
}

export const RemoteChip: React.FC<{ id: string; name: string | null }> = ({ id, name }) => {
  const [rc, setRc] = useState<RemoteState | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fastUntil = useRef(0)
  const alive = useRef(true)

  const ask = useCallback(async () => {
    if (!bridge?.chat?.remote) return
    try {
      const r = await bridge.chat.remote(id)
      if (alive.current && r && r.ok) setRc(r.state === 'on' ? { state: 'on', url: r.url } : r.state === 'off' ? { state: 'off', reason: r.reason } : { state: 'unknown' })
    } catch { /* asked again on the next tick */ }
  }, [id])

  // another session in the header: its own state, asked at once
  useEffect(() => {
    alive.current = true
    setRc(null); setNote(null); setBusy(false); fastUntil.current = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      if (!alive.current) return
      if (document.visibilityState === 'visible') void ask()
      timer = setTimeout(tick, Date.now() < fastUntil.current ? POLL_FAST_MS : POLL_MS)
    }
    tick()
    return () => { alive.current = false; if (timer) clearTimeout(timer) }
  }, [id, ask])

  useEffect(() => { if (!note) return; const timer = setTimeout(() => setNote(null), NOTE_MS); return () => clearTimeout(timer) }, [note])

  const click = async () => {
    const chat = bridge?.chat
    if (busy || !chat) return
    setBusy(true)
    setNote(null)
    const deps: SendDeps = {
      bridge: chat,
      readScreen: termText,
      readDim: termDim,
      now: Date.now,
      sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      outbox: outboxFor(id),
      newId: newSendId,
      status: chatStore.get(id)?.status ?? null,
      baseline: 0,
    }
    try {
      const r = rc?.state === 'on'
        ? await turnOff(id, deps, {
          key: async k => { try { return (await chat.dialogKey({ id, key: k })).ok } catch { return false } },
          paste: async text => { try { return (await chat.dialogKey({ id, key: 'text', text })).ok } catch { return false } },
        })
        : await turnOn(id, name, deps)
      fastUntil.current = Date.now() + FAST_FOR_MS
      const said = noteOf(r)
      if (alive.current && said) setNote(said)
      void ask()
    } finally { if (alive.current) setBusy(false) }
  }

  // (until the first answer: unknown, so the pill never pops in late on a long transcript)
  const rcNow: RemoteState = rc ?? { state: 'unknown' }
  const on = rcNow.state === 'on'
  const why = rcNow.state === 'off' ? reasonWords(rcNow.reason) : null
  const title = busy ? t('원격 제어를 바꾸는 중…')
    : rcNow.state === 'on' ? `${t('원격 제어 켜짐 · 누르면 꺼요')}${rcNow.url ? `\n${rcNow.url}` : ''}`
    : rcNow.state === 'off' ? `${t('원격 제어 꺼짐 · 누르면 켜요')}${why ? `\n${t(why)}` : ''}`
    : t('원격 제어 상태를 아직 몰라요 · 누르면 켜요')
  return (
    <div className="w-remote">
      <button type="button" className={`w-remote-btn ${rcNow.state}${busy ? ' busy' : ''}`} aria-pressed={on} aria-busy={busy || undefined}
        title={title} aria-label={title} onClick={() => { void click() }}>
        <RemoteIcon size={13} />
        <i className="w-remote-dot" aria-hidden="true" />
        <span className="w-remote-word">{t('원격')}</span>
      </button>
      <span className="w-lens-note w-remote-note" role="status">{note ? t(note) : ''}</span>
    </div>
  )
}

export default RemoteChip
