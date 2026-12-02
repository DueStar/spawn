/**
 * 설정 › 계정: the Claude accounts. The main one is the login the user already has (named here, never removed); each
 * extra one has its own login (electron/accounts.cjs: its own config dir, the conversations shared). Shown: the name and
 * whether it is logged in, never an email. A session started for an account runs under it (the launcher picks; the
 * default is set here). On a Mac accounts cannot be added yet (`canAdd`).
 */
import React, { useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import type { AccountsInfo, AccountAction } from '../accounts'

export const AccountsSection: React.FC<{ data: AccountsInfo | null; act: (a: AccountAction) => Promise<{ ok: boolean; reason?: string }>; pickFolder?: () => Promise<string | null> }> = ({ data, act, pickFolder }) => {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [note, setNote] = useState<string | null>(null)
  // renaming and removing ask in the row itself: window.prompt does nothing in Electron, and after window.confirm
  // Electron leaves every input unfocusable until the window loses and regains focus
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  if (!data) return <div className="set-row"><span className="set-text"><small>{t('계정을 불러오는 중…')}</small></span></div>
  const run = async (a: AccountAction) => {
    const r = await act(a)
    setNote(r.ok ? null : r.reason === 'in-use' ? t('이 계정으로 열린 세션이 있어서 지울 수 없어요. 세션을 먼저 닫아 주세요') : t('하지 못했어요. 잠시 뒤 다시 해 주세요'))
    return r
  }
  const rename = (id: string, label: string) => { setRemoving(null); setEditing({ id, value: label }) }
  const saveName = () => {
    const e = editing
    setEditing(null)
    if (e && e.value.trim()) void run({ kind: 'rename', id: e.id, label: e.value.trim() })
  }
  /** A row's name, or the box renaming it (Enter keeps, Esc leaves it) */
  const nameOf = (id: string, label: string) => editing?.id === id
    ? <input className="set-input" value={editing.value} autoFocus maxLength={40} aria-label={t('계정 이름')}
        onChange={e => setEditing({ id, value: e.target.value })}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveName(); if (e.key === 'Escape') setEditing(null) }}
        onBlur={saveName} />
    : <b>{label}</b>
  const state = (loggedIn: boolean | null) => (loggedIn === true ? t('로그인됨') : loggedIn === false ? t('로그인 필요') : t('확인하지 못함'))
  const all = [{ id: 'main', label: data.main.label || t('기본 계정') }, ...data.extra]
  return (
    <>
      <h3>{t('계정')}</h3>
      <p className="set-lead">{t('계정마다 로그인과 사용량이 따로예요. 대화 기록·플러그인·설정은 함께 써요')}</p>
      <div className="set-row">
        <span className="set-text">{nameOf('main', data.main.label || t('기본 계정'))}<small>{t('지금 Claude Code에 로그인된 계정이에요')}</small></span>
        <span className="set-actions"><Button size="md" variant="ghost" onClick={() => rename('main', data.main.label)}>{t('이름 바꾸기')}</Button></span>
      </div>
      {data.extra.map(a => (
        <div className="set-row" key={a.id}>
          <span className="set-text">{nameOf(a.id, a.label || t('이름 없는 계정'))}<small>{state(a.loggedIn)}</small></span>
          <span className="set-actions">
            <Button size="md" onClick={() => void run({ kind: 'login', id: a.id })}>{a.loggedIn ? t('다시 로그인') : t('로그인')}</Button>
            {a.loggedIn && <Button size="md" variant="ghost" onClick={() => void run({ kind: 'logout', id: a.id })}>{t('로그아웃')}</Button>}
            <Button size="md" variant="ghost" onClick={() => rename(a.id, a.label)}>{t('이름 바꾸기')}</Button>
            {removing === a.id
              ? <>
                  <span className="set-ask">{t('지울까요? 대화 기록은 남아요')}</span>
                  <Button size="md" variant="solid" onClick={() => { setRemoving(null); void run({ kind: 'remove', id: a.id }) }}>{t('지우기')}</Button>
                  <Button size="md" variant="ghost" onClick={() => setRemoving(null)}>{t('취소')}</Button>
                </>
              : <Button size="md" variant="ghost" onClick={() => { setEditing(null); setRemoving(a.id) }}>{t('지우기')}</Button>}
          </span>
        </div>
      ))}
      {data.extra.length > 0 && (
        <div className="set-row">
          <span className="set-text"><b>{t('새 세션의 기본 계정')}</b><small>{t('폴더마다 정한 계정이 없을 때 써요')}</small></span>
          <select className="set-select" value={data.defaultId} aria-label={t('새 세션의 기본 계정')} onChange={e => void run({ kind: 'default', id: e.target.value })}>
            {all.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
      )}
      {data.extra.length > 0 && <>
        <h3>{t('폴더별 계정')}</h3>
        {data.folders.map((f, i) => (
          <div className="set-row" key={`${f.path}:${i}`}>
            <span className="set-text"><b className="set-path" title={f.path}>{f.path}</b><small>{t('이 폴더와 그 아래에서 연 세션')}</small></span>
            <span className="set-actions">
              <select className="set-select" value={f.accountId} aria-label={t('계정')} onChange={e => void run({ kind: 'folders', folders: data.folders.map((x, j) => (j === i ? { ...x, accountId: e.target.value } : x)) })}>
                {all.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
              <Button size="md" variant="ghost" onClick={() => void run({ kind: 'folders', folders: data.folders.filter((_, j) => j !== i) })}>{t('빼기')}</Button>
            </span>
          </div>
        ))}
        <div className="set-row">
          <span className="set-text"><b>{t('폴더 추가')}</b><small>{t('고른 폴더에서 연 세션은 정한 계정으로 열려요')}</small></span>
          <Button size="md" onClick={() => void (async () => {
            const dir = await pickFolder?.()
            if (dir) void run({ kind: 'folders', folders: [...data.folders.filter(f => f.path !== dir), { path: dir, accountId: data.extra[0].id }] })
          })()}>{t('폴더 추가')}</Button>
        </div>
      </>}
      {data.canAdd && (adding ? (
        <form className="set-row" onSubmit={e => { e.preventDefault(); if (name.trim()) void run({ kind: 'add', label: name.trim() }).then(r => { if (r.ok) { setAdding(false); setName('') } }) }}>
          <span className="set-text"><b>{t('계정 추가')}</b><small>{t('이름을 정하면 로그인 창이 열려요')}</small></span>
          <span className="set-actions">
            <input className="set-input" value={name} autoFocus maxLength={40} placeholder={t('예: 개인')} aria-label={t('계정 이름')} onChange={e => setName(e.target.value)} />
            <Button size="md" variant="solid" type="submit" disabled={!name.trim()}>{t('추가하고 로그인')}</Button>
            <Button size="md" variant="ghost" onClick={() => { setAdding(false); setName('') }}>{t('취소')}</Button>
          </span>
        </form>
      ) : (
        <div className="set-row">
          <span className="set-text"><b>{t('계정 추가')}</b><small>{t('회사·개인처럼 다른 계정을 함께 써요')}</small></span>
          <Button size="md" onClick={() => setAdding(true)}>{t('계정 추가')}</Button>
        </div>
      ))}
      {note && <p className="set-note" role="status">{note}</p>}
    </>
  )
}

export default AccountsSection
