/**
 * 디자인 모드 (after Orca's): opens the user's page (their dev server) in its own window with a picker; a clicked
 * element comes back into the shown session — its chat's composer, else its terminal (pasted, never sent) — as a
 * short block (selector, size, styles, HTML) for the user to write the change under (electron/designPick.cjs).
 * The button asks for the page once (kept for next time).
 */
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import { DesignIcon } from './Icons'

const KEY = 'spawn-design-url'

export const DesignButton: React.FC<{ terminalId: string }> = ({ terminalId }) => {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(() => { try { return localStorage.getItem(KEY) || 'http://localhost:3000' } catch { return 'http://localhost:3000' } })
  const [bad, setBad] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    input.current?.select()
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  if (!bridge?.design) return null
  const go = async () => {
    const r = await bridge!.design!.open(url, terminalId)
    if (!r.ok) { setBad(true); return }
    try { localStorage.setItem(KEY, url) } catch {}
    setBad(false)
    setOpen(false)
  }
  return (
    <div className="w-design" ref={wrap}>
      <button type="button" className={`w-icon w-design-btn${open ? ' on' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}
        title={t('디자인 모드: 내 페이지에서 요소를 골라 이 세션에 붙여요')} aria-label={t('디자인 모드')}><DesignIcon size={15} /></button>
      {open && (
        <form className="w-design-pop" onSubmit={e => { e.preventDefault(); void go() }}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
          <label htmlFor="w-design-url">{t('열 페이지 (개발 서버 주소)')}</label>
          <div className="w-design-row">
            <input id="w-design-url" ref={input} className="set-input" value={url} spellCheck={false} onChange={e => { setUrl(e.target.value); setBad(false) }} aria-invalid={bad} />
            <Button size="xs" type="submit">{t('열기')}</Button>
          </div>
          <p className={`w-design-hint${bad ? ' bad' : ''}`}>{bad ? t('http:// 또는 https:// 주소만 열 수 있어요') : t('요소를 클릭하면 이 세션에 붙어요. 보내기 전에 바꿀 내용을 적어 주세요')}</p>
        </form>
      )}
    </div>
  )
}

export default DesignButton
