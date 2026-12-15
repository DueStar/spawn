/**
 * 실행 중 패널 (electron/procs.cjs): opened from the top bar's memory figure. What runs under each spawn session (a
 * dev server and its ports, a test run) and outside spawn (the biggest first), each with its memory and 끄기. A program
 * outside spawn asks once before it goes (it may be another app's). Read while open only: a look, then 3 s, then the
 * next (one look can take seconds on a busy PC). × / Esc / a click outside closes it.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import { memText, memUse, type ProcRow, type ProcsList } from '../procs'

const GAP_MS = 3000

export const ProcessPanel: React.FC<{ names: Record<string, string>; onClose(): void; focus?: string | null; onAll?(): void }> = ({ names, onClose, focus = null, onAll }) => {
  const [list, setList] = useState<ProcsList | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState<number | null>(null)
  const [gone, setGone] = useState<Set<number>>(() => new Set())
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    let timer = 0
    const look = async () => {
      try {
        const r = await bridge!.procs!.list()
        if (!alive.current) return
        setList(r); setFailed(false); setGone(new Set())
      } catch { if (alive.current) setFailed(true) }
      if (alive.current) timer = window.setTimeout(look, GAP_MS)
    }
    if (bridge?.procs) void look()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); if (asking !== null) setAsking(null); else onClose() } }
    window.addEventListener('keydown', key, true)
    return () => { alive.current = false; clearTimeout(timer); window.removeEventListener('keydown', key, true) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const kill = async (pid: number) => {
    setAsking(null)
    const r = await bridge?.procs?.kill(pid).catch(() => ({ ok: false }))
    if (r?.ok) setGone(g => new Set(g).add(pid))
  }
  const use = memUse(list)

  const row = (p: ProcRow, outside: boolean) => {
    if (gone.has(p.pid)) return null
    const confirm = asking === p.pid
    return (
      <li key={p.pid} className={`procs-row${confirm ? ' confirm' : ''}`}>
        <span className="procs-name" title={p.cmd}>
          <b>{p.label}</b>
          {p.ports.length > 0 && <span className="procs-port">:{p.ports.slice(0, 3).join(' :')}</span>}
        </span>
        <span className="procs-mem">{memText(p.mem)}</span>
        {!p.killable ? <span className="procs-lock" title={t('PC가 쓰는 프로그램이라 끌 수 없어요')}>{t('시스템')}</span>
          : confirm ? <span className="procs-ask">
            <Button size="xs" className="procs-danger" onClick={() => void kill(p.pid)}>{t('끄기')}</Button>
            <Button size="xs" onClick={() => setAsking(null)}>{t('취소')}</Button>
          </span>
          : <Button size="xs" onClick={() => (outside ? setAsking(p.pid) : void kill(p.pid))}>{t('끄기')}</Button>}
        {confirm && <span className="procs-warn">{t('{name}을(를) 끌까요? 다른 프로그램이 쓰고 있을 수 있어요', { name: p.label })}</span>}
      </li>
    )
  }

  return (
    <div className="procs-backdrop" onClick={onClose}>
      <aside className="procs-panel" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('실행 중')}>
        <div className="resume-head">
          <span>{t('실행 중')}</span>
          <button onClick={onClose} aria-label={t('닫기')} autoFocus>×</button>
        </div>
        {use && (
          <div className={`procs-total${use.high ? ' high' : ''}`}>
            <span>{t('메모리')} <b>{memText(use.used)}</b> / {memText(list!.total)}</span>
            <span className="procs-bar" aria-hidden="true"><i style={{ width: `${Math.round(use.share * 100)}%` }} /></span>
          </div>
        )}
        <div className="procs-body">
          {!list && !failed && <p className="procs-note"><span className="w-limit-wait" aria-hidden="true" />{t('읽는 중… 몇 초 걸려요')}</p>}
          {failed && !list && <p className="procs-note">{t('목록을 읽지 못했어요')}</p>}
          {list && <>
            <h3 className="procs-head">{t('spawn 세션')}{focus && <button type="button" className="board-link procs-all" onClick={onAll}>{t('전체 보기')}</button>}</h3>
            {list.sessions.length === 0 && <p className="procs-note">{t('열린 세션이 없어요')}</p>}
            {list.sessions.filter(s => !focus || s.id === focus).map(s => (
              <section key={s.id} className="procs-sess">
                <div className="procs-sess-head"><b>{names[s.id] ?? t('세션')}</b><span className="procs-mem">{memText(s.mem)}</span></div>
                {s.children.length === 0 ? <p className="procs-note small">{t('따로 켠 프로그램 없음')}</p> : <ul>{s.children.map(c => row(c, false))}</ul>}
              </section>
            ))}
            {!focus && <>
              <h3 className="procs-head">{t('spawn 밖')}</h3>
              <ul>{list.outside.map(o => row(o, true))}</ul>
            </>}
          </>}
        </div>
      </aside>
    </div>
  )
}

export default ProcessPanel
