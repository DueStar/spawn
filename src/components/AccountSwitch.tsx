/**
 * The account a session runs under, a quiet chip beside its name in the header (with several accounts). On the
 * selected session the chip is a button (Widget.tsx): it opens a small menu of the accounts, the current one marked; picking another asks right there
 * what it costs (the new account reads the conversation again, no cache) before it goes on (electron/terminals.cjs
 * switchAccount). Asked in the app, never with window.confirm: after a native dialog Electron leaves every input
 * unfocusable until the window loses and regains focus (the chat inputs all went dead once, 1.11.0 test build).
 * Not while the session is working (`busy`).
 */
import React, { useEffect, useRef, useState } from 'react'
import { UserSwitchIcon as UserSwitch } from '@phosphor-icons/react/dist/csr/UserSwitch'
import { t } from '../i18n'
import { CheckIcon, ph } from './Icons'

const SwitchIcon = ph(UserSwitch)

type Acct = { id: string; label: string }

/** The menu itself (no state of its own, so a test can draw each step) */
export const AccountSwitchMenu: React.FC<{
  accounts: Acct[]; current: string; picked: string | null; cost: number | null
  onPick(id: string): void; onConfirm(): void; onCancel(): void
}> = ({ accounts, current, picked, cost, onPick, onConfirm, onCancel }) => {
  const target = picked ? accounts.find(a => a.id === picked) : undefined
  return (
    <div className="w-dens-menu w-acsw-menu" role="menu" aria-label={t('이 세션의 계정')}>
      {target ? (
        <div className="w-acsw-ask" role="alertdialog" aria-label={t('계정 바꾸기')}>
          <p>{cost !== null
            ? t('{name} 계정으로 이어서 열면 대화를 처음부터 다시 읽어요 · 약 {n}토큰', { name: target.label, n: cost.toLocaleString('en-US') })
            : t('{name} 계정으로 이어서 열면 대화를 처음부터 다시 읽어요', { name: target.label })}</p>
          <div className="w-acsw-acts">
            <button type="button" className="w-acsw-cancel" onClick={onCancel}>{t('취소')}</button>
            <button type="button" className="w-acsw-go" onClick={onConfirm} autoFocus>{t('이어서 열기')}</button>
          </div>
        </div>
      ) : accounts.map(a => {
        const on = a.id === current
        return (
          <button key={a.id} type="button" role="menuitemradio" aria-checked={on} aria-current={on ? true : undefined} tabIndex={-1}
            className={`w-dens-item${on ? ' on' : ''}`} disabled={on} onClick={() => onPick(a.id)}>
            <span className="w-dens-ck"><CheckIcon size={12} /></span>
            <span className="w-dens-text"><span className="w-dens-item-name">{a.label}</span></span>
          </button>
        )
      })}
    </div>
  )
}

export const AccountSwitch: React.FC<{
  accounts: Acct[]; current: string; cost: number | null; busy: boolean
  /** absent: only the name (a session that is not the selected one) */
  onSwitch?(id: string): void
}> = ({ accounts, current, cost, busy, onSwitch }) => {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); setPicked(null) }
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.current?.focus() } }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true) }
  }, [open])
  const name = accounts.find(a => a.id === current)?.label ?? ''
  if (!onSwitch) return <span className="w-acsw-chip" title={t('{name} 계정으로 열린 세션', { name })}>{name}</span>
  const title = busy ? t('일하는 중에는 계정을 바꿀 수 없어요') : t('{name} 계정 · 눌러서 바꾸기', { name })
  return (
    <div className="w-dens-anchor w-acsw" ref={box}>
      <button type="button" ref={btn} className={`w-acsw-chip w-acsw-btn${open ? ' open' : ''}`} disabled={busy}
        onClick={() => (open ? close() : setOpen(true))} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={open}>
        <span>{name}</span><SwitchIcon size={12} />
      </button>
      {open && <AccountSwitchMenu accounts={accounts} current={current} picked={picked} cost={cost}
        onPick={setPicked} onCancel={() => setPicked(null)} onConfirm={() => { const id = picked; close(); if (id) onSwitch(id) }} />}
    </div>
  )
}

export default AccountSwitch
