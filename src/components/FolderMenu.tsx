/**
 * The folder name in a session's header, a button: its menu shows the whole path, the folders used lately and
 * 다른 폴더 선택… (the system's folder window). A Claude Code session moves there and goes on (src/chat/folder.ts); another
 * tool's cannot, so a new session opens there. Not while the session works or waits for an answer.
 */
import React, { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import { FolderIcon } from './Icons'

const nameOf = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir

export const FolderMenu: React.FC<{ name: string; cwd: string; moves: boolean; busy: boolean; moving: boolean; onPick(dir: string): void }> = ({ name, cwd, moves, busy, moving, onPick }) => {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const [recent, setRecent] = useState<string[]>([])
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = () => setAt(null)
  const open = () => {
    const r = btn.current!.getBoundingClientRect()
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 308)), top: r.bottom + 6 })
    void bridge?.terminals.folders?.().then(l => setRecent(l), () => {})
  }
  useEffect(() => {
    if (!at) return
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    const onDown = (e: PointerEvent) => { const n = e.target as Node; if (!menu.current?.contains(n) && !btn.current?.contains(n)) close() }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.current?.focus(); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault(); e.stopPropagation()
      const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', close) }
  }, [at])
  const pick = (dir: string) => { close(); if (dir !== cwd || !moves) onPick(dir) }
  const other = async () => { close(); const dir = await bridge?.terminals.pickFolder(); if (dir) pick(dir) }
  const stop = moves && (busy || moving)
  const folders = recent.filter(d => d.toLowerCase() !== cwd.toLowerCase()).slice(0, 6)
  return (
    <>
      <button type="button" ref={btn} className={`w-folder-btn${at ? ' open' : ''}`} aria-haspopup="menu" aria-expanded={!!at} aria-busy={moving || undefined}
        title={`${cwd}\n${t('눌러서 폴더 바꾸기')}`} onClick={() => (at ? close() : open())} onDoubleClick={e => e.stopPropagation()}>{moving ? t('폴더 바꾸는 중…') : name}</button>
      {at && (
        <div ref={menu} className="w-dens-menu w-folder-menu" role="menu" aria-label={t('세션 폴더')} style={at} onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
          <p className="w-folder-now">{cwd}</p>
          {stop && <p className="w-folder-now">{t('답이 끝나면 바꿀 수 있어요')}</p>}
          {folders.length > 0 && <p className="w-folder-h">{moves ? t('최근 폴더로 옮기기') : t('최근 폴더에서 새 세션')}</p>}
          {folders.map(d => (
            <button key={d} type="button" role="menuitem" className="w-dens-item" disabled={stop} title={d} onClick={() => pick(d)}>
              <FolderIcon size={14} /><span className="w-dens-text"><span className="w-dens-item-name">{nameOf(d)}</span><small>{d}</small></span>
            </button>
          ))}
          <button type="button" role="menuitem" className="w-dens-item w-folder-other" disabled={stop} onClick={() => void other()}>
            <FolderIcon size={14} /><span className="w-dens-text"><span className="w-dens-item-name">{moves ? t('다른 폴더 선택…') : t('다른 폴더에서 새 세션…')}</span></span>
          </button>
        </div>
      )}
    </>
  )
}

export default FolderMenu
