/**
 * One session's chat on the phone: the conversation (newest at the bottom), the cards it waits on, the composer
 * and 멈추기. Fed by /api/stream; a gap after the reset opens the stream again (src/remote/chatState.ts).
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { toolLabel } from '../chat/toolLabel'
import type { ChatItem, NoticeItem, ToolItem } from '../chat/types'
import { interrupt, send, stream, TEXT_MAX, type StreamState } from './api'
import { freshStream, stepStream, type StreamChat } from './chatState'
import { Markdown } from './markdown'
import { Asks } from './Asks'
import { reasonText, stateText } from './words'

const NOTICES: Partial<Record<NoticeItem['notice'], string>> = {
  interrupted: '멈췄어요', compact: '대화를 요약했어요', summary: '대화를 요약했어요', 'agent-done': '보조 에이전트가 끝났어요',
  model: '모델이 바뀌었어요', 'prompt-blocked': '플러그인이 메시지를 막았어요', 'command-output': '명령 결과',
}

function noticeText(it: NoticeItem): string {
  const base = NOTICES[it.notice]
  if (base && it.text) return `${t(base)} · ${it.text}`
  return it.text ?? (base ? t(base) : '')
}

function ToolLine({ item, children }: { item: ToolItem; children: number }) {
  const l = toolLabel(item)
  const label = l.label === item.tool ? l.label : t(l.label, l.vars)
  const mark = item.state === 'running' ? '…' : item.state === 'failed' ? ' ✕' : item.state === 'rejected' ? ` · ${t('거절됨')}` : item.state === 'interrupted' ? ` · ${t('멈춤')}` : ''
  return (
    <div className={`tool${item.state === 'failed' ? ' failed' : ''}`}>
      <span className="tool-name">{label}</span>
      {l.detail && <span className={`tool-detail${l.mono ? ' mono' : ''}`}>{l.detail}</span>}
      {children > 0 && <span className="tool-detail">{t('도구 {n}개', { n: children })}</span>}
      {mark && <span className="tool-state">{mark}</span>}
    </div>
  )
}

function Item({ item, kids }: { item: ChatItem; kids: number }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="bubble-row">
          <div className={`bubble${item.pending ? ' pending' : ''}`}>
            {item.text}
            {item.images > 0 && <span className="bubble-sub">{t('그림 {n}개', { n: item.images })}</span>}
          </div>
        </div>
      )
    case 'text':
      return <div className="assistant"><Markdown text={item.text} /></div>
    case 'tool':
      return <ToolLine item={item}>{kids}</ToolLine>
    case 'thinking':
      if (item.update && item.text) return <div className="assistant quiet"><Markdown text={item.text} /></div>
      return (
        <details className="thinking">
          <summary>{t('생각')}</summary>
          {item.text ? <div className="thinking-text">{item.text}</div> : <div className="thinking-text">{t('기록에 내용이 없어요')}</div>}
        </details>
      )
    case 'notice': {
      const text = noticeText(item)
      return text ? <div className="notice">{text}</div> : null
    }
    case 'shell':
      return <div className="tool"><span className="tool-name mono">! {item.command}</span>{item.state === 'running' && <span className="tool-state">…</span>}</div>
    default:
      // turn-end, live and kinds this page does not know
      return null
  }
}

export const Chat: React.FC<{ id: string; title: string; onBack(): void }> = ({ id, title, onBack }) => {
  const [s, setS] = useState<StreamChat>(() => freshStream())
  const [conn, setConn] = useState<StreamState | 'connecting'>('connecting')
  const [refusal, setRefusal] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const ref = useRef(s)
  ref.current = s

  // the stream: opened again (round + 1) when an update shows a gap
  useEffect(() => {
    const ctl = new AbortController()
    setS(cur => freshStream(cur.chat))
    ref.current = freshStream(ref.current.chat)
    stream(id, u => {
      if (ctl.signal.aborted) return
      const { next, reopen } = stepStream(ref.current, u, id)
      if (reopen) { ctl.abort(); setRound(r => r + 1); return }
      if (next !== ref.current) { ref.current = next; setS(next) }
    }, ctl.signal, (st, reason) => {
      if (ctl.signal.aborted) return
      setConn(st)
      setRefusal(st === 'refused' ? reason ?? 'refused' : null)
    })
    return () => ctl.abort()
  }, [id, round])

  const { items, status } = s.chat
  // a sub-agent's items stay under their Agent row (counted there), never in the main list
  const kids = new Map<string, number>()
  for (const it of items) if (it.parent) kids.set(it.parent, (kids.get(it.parent) ?? 0) + 1)
  const shown = items.filter(it => !it.parent)

  // newest at the bottom; follow it when the list was already at the bottom
  const list = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const onScroll = () => {
    const el = list.current
    if (el) stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }
  useLayoutEffect(() => {
    const el = list.current
    if (el && stuck.current) el.scrollTop = el.scrollHeight
  }, [items, status?.asks])

  const asks = status?.asks ?? []
  const working = status?.state === 'working'

  return (
    <div className="screen chat">
      <header className="bar">
        <button type="button" className="btn ghost back" onClick={onBack} aria-label={t('세션 목록')}>‹</button>
        <div className="bar-title">
          <span className="bar-name">{title}</span>
          <span className="bar-sub">
            {conn === 'retry' ? t('다시 연결하는 중…') : conn === 'gone' ? t('세션이 없어요') : conn === 'refused' ? t('열지 못했어요') : conn === 'connecting' ? t('연결하는 중…') : status ? stateText(status.state) : ''}
          </span>
        </div>
        {working && <StopButton id={id} />}
      </header>

      <div className="list" ref={list} onScroll={onScroll}>
        {refusal && <p className="error">{reasonText(refusal)}</p>}
        {status?.hasOlder && <div className="notice">{t('앞의 대화는 PC에서 보세요')}</div>}
        {!s.awaiting && !shown.length && <div className="notice">{t('아직 대화가 없어요')}</div>}
        {shown.map(it => <Item key={it.id} item={it} kids={kids.get(it.id) ?? 0} />)}
        {asks.length > 0 && <Asks id={id} asks={asks} />}
        {status?.state === 'waiting' && !asks.length && <div className="ask-note center">{t('PC에서 답해 주세요')}</div>}
        {status?.banner && <div className="notice">{t('이 세션의 대화를 읽지 못하고 있어요. PC에서 확인해 주세요')}</div>}
      </div>

      <Composer id={id} />
    </div>
  )
}

const StopButton: React.FC<{ id: string }> = ({ id }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stop = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    interrupt(id).then(r => { setBusy(false); if (!r.ok) setError(reasonText(r.reason)) })
  }
  return (
    <div className="stop">
      <button type="button" className="btn danger" disabled={busy} onClick={stop}>{t('멈추기')}</button>
      {error && <span className="stop-error" role="status">{error}</span>}
    </div>
  )
}

const Composer: React.FC<{ id: string }> = ({ id }) => {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = () => {
    if (busy || !text.trim()) return
    setBusy(true)
    setError(null)
    send(id, text).then(r => {
      setBusy(false)
      if (r.ok) setText('')
      else setError(reasonText(r.reason))
    })
  }
  return (
    <form className="composer" onSubmit={e => { e.preventDefault(); go() }}>
      {error && <p className="composer-error" role="alert">{error}</p>}
      <div className="composer-row">
        <textarea className="field" value={text} rows={2} maxLength={TEXT_MAX} disabled={busy} placeholder={t('지시하기…')}
          aria-label={t('보낼 글')} onChange={e => setText(e.target.value)} />
        <button type="submit" className="btn solid" disabled={busy || !text.trim()}>{busy ? t('보내는 중…') : t('보내기')}</button>
      </div>
    </form>
  )
}
