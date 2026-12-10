/**
 * The phone page: pair (the PC's one-time code and a name for this device) → the session list → a chat.
 * The phone's back button goes from a chat to the list (one history entry per open chat).
 */

import React, { useCallback, useEffect, useState } from 'react'
import { t } from '../i18n'
import { getToken, NAME_MAX, onAuth, pair, sessions, type RemoteSession } from './api'
import { Chat } from './Chat'
import { reasonText, shortDeviceName, stateText } from './words'

const Pair: React.FC = () => {
  const [code, setCode] = useState('')
  const [name, setName] = useState(() => shortDeviceName(typeof navigator !== 'undefined' ? navigator.userAgent : ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ok = /^\d{6}$/.test(code) && name.trim().length > 0
  const go = () => {
    if (!ok || busy) return
    setBusy(true)
    setError(null)
    pair(code, name).then(r => {
      setBusy(false)
      if (!r.ok) setError(reasonText(r.reason))
    })
  }
  return (
    <div className="screen pair">
      <form className="pair-box" onSubmit={e => { e.preventDefault(); go() }}>
        <h1 className="pair-title">spawn</h1>
        <p className="pair-help">{t('PC의 설정 › 폰에서 쓰기에서 연결 코드를 만들고, 그 6자리 숫자를 적어 주세요')}</p>
        <label className="label">
          <span>{t('연결 코드')}</span>
          <input className="field code" value={code} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6}
            placeholder="000000" onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        <label className="label">
          <span>{t('이 기기의 이름')}</span>
          <input className="field" value={name} maxLength={NAME_MAX} onChange={e => setName(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn solid wide" disabled={!ok || busy}>{busy ? t('연결하는 중…') : t('연결하기')}</button>
      </form>
    </div>
  )
}

const Sessions: React.FC<{ onOpen(s: RemoteSession): void }> = ({ onOpen }) => {
  const [list, setList] = useState<RemoteSession[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setBusy(true)
    sessions().then(r => {
      setBusy(false)
      if (r.ok) { setList(Array.isArray(r.sessions) ? r.sessions : []); setError(null) }
      else setError(reasonText(r.reason))
    })
  }, [])
  useEffect(() => { load() }, [load])
  // coming back to the page (the phone woke, the tab came forward): read the list again
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [load])

  return (
    <div className="screen sessions">
      <header className="bar">
        <div className="bar-title"><span className="bar-name">{t('세션')}</span></div>
        <button type="button" className="btn ghost" disabled={busy} onClick={load}>{busy ? t('읽는 중…') : t('새로고침')}</button>
      </header>
      <div className="list">
        {error && <p className="error">{error}</p>}
        {list && !list.length && <p className="notice">{t('열린 세션이 없어요')}</p>}
        {list?.map(s => (
          <button key={s.id} type="button" className="session" onClick={() => onOpen(s)}>
            <span className="session-title">{s.title || s.id}</span>
            <span className="session-state">
              {s.waiting && <span className="dot" aria-hidden="true" />}
              {s.waiting ? t('답 기다림') : stateText(s.state)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export const App: React.FC = () => {
  const [token, setTok] = useState(getToken)
  const [open, setOpen] = useState<{ id: string; title: string } | null>(null)
  useEffect(() => onAuth(tok => { setTok(tok); if (!tok) setOpen(null) }), [])
  useEffect(() => {
    const back = () => setOpen(null)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  if (!token) return <Pair />
  if (open) {
    return <Chat key={open.id} id={open.id} title={open.title} onBack={() => { if (history.state?.chat) history.back(); else setOpen(null) }} />
  }
  return <Sessions onOpen={s => { history.pushState({ chat: s.id }, ''); setOpen({ id: s.id, title: s.title || s.id }) }} />
}
