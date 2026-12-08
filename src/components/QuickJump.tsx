/**
 * The quick jump (Ctrl+Shift+K, ⌘K on macOS): a small window over the app that finds an open session by its
 * name, folder or branch and opens it. The sessions waiting on the user come first and say so. ↑/↓ move,
 * Enter opens, Esc (or a click outside) closes and gives the focus back to where it was.
 * The order and the matching: src/quickJump.ts (pure, tested).
 */

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t } from '../i18n'
import { jumpCombo } from '../keys'
import { menuKeyIndex } from '../menuKeys'
import { jumpMatches, type JumpItem } from '../quickJump'

export interface JumpEntry extends JumpItem {
  /** The row's picture, as the left panel draws it (a Pokémon, or a glyph in 업무 모드) */
  picture: React.ReactNode
  state: 'wait' | 'run' | 'idle'
}

export const QuickJump: React.FC<{ entries: JumpEntry[]; current: string | null; onPick: (id: string) => void; onClose: () => void }> = ({ entries, current, onPick, onClose }) => {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const found = useMemo(() => jumpMatches(entries, query) as JumpEntry[], [entries, query])
  const pick = found[Math.min(at, found.length - 1)]

  // given up (Esc, a click outside): the focus goes back to where it was. A pick leaves it to the session opened
  const before = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    before.current = document.activeElement as HTMLElement | null
    input.current?.focus()
    const inp = input.current, lst = list.current
    // closed another way (Ctrl+Shift+K again) with the focus left nowhere: back too. A pick moves it on a frame later
    return () => {
      const el = before.current
      const a = document.activeElement
      const lost = !a || a === document.body || !a.isConnected || a === inp || !!lst?.contains(a)
      if (lost && el && el.isConnected) el.focus()
    }
  }, [])
  const cancel = () => {
    const el = before.current
    onClose()
    if (el && el.isConnected) el.focus()
  }
  // a new query starts at the top
  useEffect(() => setAt(0), [query])
  // the picked row stays in view
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, found])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return }
    // (Korean input: the Enter that ends a syllable is not a pick)
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (pick) onPick(pick.id)
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = menuKeyIndex(e.key, Math.min(at, found.length - 1), found.length)
      if (next !== null) { e.preventDefault(); setAt(next) }
    }
  }
  const optionId = (id: string) => `${listId}-${id}`

  return (
    <div className="resume-backdrop qj-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); cancel() } }}>
      <div className="resume-modal qj" role="dialog" aria-modal="true" aria-label={t('세션으로 이동')} onKeyDown={onKey}>
        <input
          ref={input}
          className="qj-input"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('세션 이름, 폴더, 브랜치로 찾기')}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={pick ? optionId(pick.id) : undefined}
          aria-autocomplete="list"
          spellCheck={false}
        />
        <div className="qj-list" role="listbox" id={listId} ref={list} aria-label={t('열린 세션')}>
          {found.length === 0 && <div className="qj-empty">{entries.length ? t('찾는 세션이 없어요') : t('열린 세션이 없어요')}</div>}
          {found.map(e => (
            <div
              key={e.id}
              id={optionId(e.id)}
              role="option"
              aria-selected={e === pick}
              className={`qj-item${e === pick ? ' on' : ''}${e.id === current ? ' here' : ''}`}
              onMouseMove={() => { const i = found.indexOf(e); if (i !== at) setAt(i) }}
              onClick={() => onPick(e.id)}
            >
              <span className="qj-pic" aria-hidden="true">{e.picture}</span>
              <span className="qj-name">{e.label}</span>
              <span className="qj-where">{[e.project, e.branch].filter(Boolean).join(' · ')}</span>
              {e.waiting ? <span className="qj-state wait">{t('확인 필요')}</span>
                : e.state === 'run' ? <span className="qj-state run">{t('일하는 중')}</span> : null}
            </div>
          ))}
        </div>
        <div className="qj-foot" aria-hidden="true">
          <span>{t('↑↓ 이동 · Enter 열기 · Esc 닫기')}</span>
          <span>{t('다음 확인 필요 {key}', { key: jumpCombo('next') })}</span>
        </div>
      </div>
    </div>
  )
}
