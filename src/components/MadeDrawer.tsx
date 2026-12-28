/**
 * 만든 것 서랍: the artifacts, local pages, sites and .html files the sessions made, beside the sessions, so a lost link
 * is a click away and not a question to Claude. ★ on top, the open sessions next (the shown one first), past ones
 * folded. A click opens it in the browser. Read from the sessions' records (electron/made.cjs) while open, every 15 s.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import { clampMade, MADE_DEFAULT, MADE_MAX, MADE_MIN, madeText, type MadeItem, type MadeList, type MadeSession } from '../made'
import { copyText } from './chat/CodeBlock'
import { ArtifactIcon, CloseIcon, CopyIcon, FileHtmlIcon, HideIcon, LocalPageIcon, SiteIcon, StarIcon, StarOnIcon } from './Icons'

const EVERY_MS = 15_000
/** Shown per session before 더 보기 */
const FEW = 5

const KIND = {
  artifact: { icon: ArtifactIcon, label: '아티팩트' },
  local: { icon: LocalPageIcon, label: '로컬 페이지' },
  site: { icon: SiteIcon, label: '배포한 사이트' },
  file: { icon: FileHtmlIcon, label: 'HTML 파일' },
} as const

export const MadeDrawer: React.FC<{ names: Record<string, string>; current: string | null; width: number; over: boolean; onWidth(px: number): void; onDragging(on: boolean): void; onClose(): void }> = ({ names, current, width, over, onWidth, onDragging, onClose }) => {
  const [list, setList] = useState<MadeList | null>(null)
  const [failed, setFailed] = useState(false)
  const [past, setPast] = useState(false)
  const [more, setMore] = useState<Set<string>>(() => new Set())
  const [note, setNote] = useState<{ key: string; text: string } | null>(null)
  const alive = useRef(true)

  const look = useCallback(async () => {
    try { const r = await bridge!.made!.list(); if (alive.current) { setList(r); setFailed(false) } } catch { if (alive.current) setFailed(true) }
  }, [])
  useEffect(() => {
    alive.current = true
    let timer = 0
    const go = async () => { if (document.visibilityState === 'visible') await look(); if (alive.current) timer = window.setTimeout(go, EVERY_MS) }
    if (bridge?.made) void go()
    return () => { alive.current = false; clearTimeout(timer) }
  }, [look])
  useEffect(() => {
    if (!note) return
    const id = window.setTimeout(() => setNote(null), 1600)
    return () => clearTimeout(id)
  }, [note])

  const mark = async (key: string, what: 'pin' | 'unpin' | 'hide' | 'unhide-all') => { await bridge?.made?.mark(key, what).catch(() => false); await look() }
  const open = async (i: MadeItem) => {
    if (i.kind === 'local' && !i.up) { setNote({ key: i.key, text: t('지금 꺼져 있어요') }); return }
    const ok = await bridge?.made?.open(i.key).catch(() => false)
    if (!ok) setNote({ key: i.key, text: t('열지 못했어요') })
  }

  const row = (i: MadeItem) => {
    const { icon: Icon, label } = KIND[i.kind]
    const { name, where } = madeText(i)
    const off = i.kind === 'local' && !i.up
    return (
      <li key={i.key} className={`made-row${off ? ' off' : ''}`}>
        <button type="button" className="made-open" onClick={() => void open(i)} title={i.url}>
          <span className="made-kind" role="img" aria-label={t(label)}><Icon size={14} /></span>
          <span className="made-text">
            <span className="made-name">{name || t(label)}</span>
            {note?.key === i.key ? <span className="made-where" role="status">{note.text}</span>
              : off ? <span className="made-where">{t('꺼짐')}{where && ` · ${where}`}</span>
              : where && <span className="made-where">{where}</span>}
          </span>
          {i.kind === 'local' && i.up && <span className="made-live" title={t('켜져 있어요')} />}
        </button>
        <span className="made-acts">
          <button type="button" className="w-icon" title={i.kind === 'file' ? t('경로 복사') : t('링크 복사')} aria-label={i.kind === 'file' ? t('경로 복사') : t('링크 복사')}
            onClick={() => void copyText(i.url).then(ok => setNote({ key: i.key, text: ok ? t('복사했어요') : t('복사하지 못했어요') }))}><CopyIcon size={14} /></button>
          {!i.pinned && <button type="button" className="w-icon" title={t('목록에서 숨기기')} aria-label={t('목록에서 숨기기')} onClick={() => void mark(i.key, 'hide')}><HideIcon size={14} /></button>}
        </span>
        <button type="button" className={`w-icon made-star${i.pinned ? ' on' : ''}`} aria-pressed={i.pinned} title={i.pinned ? t('즐겨찾기 해제') : t('즐겨찾기')} aria-label={i.pinned ? t('즐겨찾기 해제') : t('즐겨찾기')}
          onClick={() => void mark(i.key, i.pinned ? 'unpin' : 'pin')}>{i.pinned ? <StarOnIcon size={14} /> : <StarIcon size={14} />}</button>
      </li>
    )
  }
  const group = (s: MadeSession) => {
    const items = s.items.filter(i => !i.pinned)
    if (!items.length) return null
    const all = more.has(s.conv)
    return (
      <section key={s.conv} className="made-sess">
        <h4>{(s.tab && names[s.tab]) || s.title || t('세션')}{!s.tab && s.folder && <span>{s.folder}</span>}</h4>
        <ul>{(all ? items : items.slice(0, FEW)).map(row)}</ul>
        {items.length > FEW && <button type="button" className="made-more" onClick={() => setMore(m => { const n = new Set(m); if (all) n.delete(s.conv); else n.add(s.conv); return n })}>
          {all ? t('접기') : t('{n}개 더 보기', { n: items.length - FEW })}</button>}
      </section>
    )
  }

  const opened = (list?.sessions ?? []).filter(s => s.tab).sort((a, b) => Number(b.tab === current) - Number(a.tab === current))
  const gone = (list?.sessions ?? []).filter(s => !s.tab)
  const empty = list && !list.pins.length && !opened.length && !gone.length

  // the left edge: dragged, or ← → on it; a double-click goes back to the default
  const from = useRef<{ x: number; w: number } | null>(null)
  return (
    <aside className={`made${over ? ' over' : ''}`} aria-label={t('만든 것')}>
      <div className="made-rz" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('만든 것 폭')} aria-valuemin={MADE_MIN} aria-valuemax={MADE_MAX} aria-valuenow={width}
        title={t('끌어서 폭 조절 · 두 번 누르면 기본')}
        onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, w: width }; onDragging(true) }}
        onPointerMove={e => { if (from.current) e.currentTarget.closest<HTMLElement>('.w-term')?.style.setProperty('--made-w', `${clampMade(from.current.w + from.current.x - e.clientX)}px`) }}
        onPointerUp={e => { if (!from.current) return; onWidth(clampMade(from.current.w + from.current.x - e.clientX)); from.current = null; onDragging(false) }}
        onLostPointerCapture={() => { if (from.current) { from.current = null; onDragging(false) } }}
        onDoubleClick={() => onWidth(MADE_DEFAULT)}
        onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onWidth(clampMade(width + (e.key === 'ArrowLeft' ? 16 : -16))) } }} />
      <header className="made-head">
        <b>{t('만든 것')}</b>
        <button type="button" className="w-icon" onClick={onClose} title={t('닫기')} aria-label={t('닫기')}><CloseIcon size={14} /></button>
      </header>
      <div className="made-body">
        {!list && !failed && <p className="made-note"><span className="w-limit-wait" aria-hidden="true" />{t('세션 기록에서 링크를 모으는 중이에요. 처음 한 번만 조금 걸려요')}</p>}
        {!list && failed && <p className="made-note">{t('목록을 읽지 못했어요')}</p>}
        {empty && <p className="made-note">{t('세션이 만든 페이지와 아티팩트가 여기 모여요')}</p>}
        {!!list?.pins.length && <section className="made-sess"><h4>{t('즐겨찾기')}</h4><ul>{list.pins.map(row)}</ul></section>}
        {opened.map(group)}
        {gone.length > 0 && <button type="button" className="made-past" aria-expanded={past} onClick={() => setPast(p => !p)}>{t('지난 세션')} <span>{gone.length}</span></button>}
        {past && gone.map(group)}
        {!!list?.hidden && <button type="button" className="made-more" onClick={() => void mark('', 'unhide-all')}>{t('숨긴 {n}개 다시 보기', { n: list.hidden })}</button>}
      </div>
    </aside>
  )
}

export default MadeDrawer
