/**
 * The usage modal (a click on the side panel's 사용량): per account, the 5-hour and weekly limits spawn already reads
 * from the status line, at once, then the per-model weeks Claude Code shows only in its own /usage (Current week
 * (Fable) …), read for that account when the modal opens (electron/usageProbe.cjs: a hidden Claude Code, hooks off, no
 * prompt sent; a few seconds; kept a minute). Codex's limits as their own section. × / Esc / a click outside closes it.
 */
import React, { useEffect, useState } from 'react'
import { t } from '../i18n'
import { bridge, type UsageProbe } from '../desktop'
import { formatClockTime, formatResetDay, limitNow, type MetersState } from '../meters'
import { limitsFor, type AccountsInfo } from '../accounts'
import { UsageBars } from '@spawn-ui/react'
import { Limit } from './AccountLimits'

type Probe = { state: 'loading' } | { state: 'done'; r: UsageProbe }

export const UsageModal: React.FC<{
  info: AccountsInfo | null
  meters: Pick<MetersState, 'limits' | 'limitsByAccount'>
  codexRows: { key: string; label: string; value: number | null | undefined; reset: string | null }[]
  onClose(): void
  now?: number
}> = ({ info, meters, codexRows, onClose, now = Date.now() }) => {
  const accounts = [{ id: 'main', label: info?.main.label || t('기본 계정') }, ...(info?.extra ?? []).map(a => ({ id: a.id, label: a.label || t('이름 없는 계정') }))]
  const [probes, setProbes] = useState<Record<string, Probe>>({})
  useEffect(() => {
    let gone = false
    // one account after another (each starts a hidden Claude Code)
    void (async () => {
      for (const a of accounts) {
        if (gone || !bridge?.usage) return
        setProbes(p => ({ ...p, [a.id]: { state: 'loading' } }))
        const r = await bridge.usage.probe(a.id).catch(() => ({ ok: false as const, reason: 'error' }))
        if (!gone) setProbes(p => ({ ...p, [a.id]: { state: 'done', r } }))
      }
    })()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => { gone = true; window.removeEventListener('keydown', key, true) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="resume-backdrop usage-backdrop" onClick={onClose}>
      <div className="resume-modal usage-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('사용량')}>
        <div className="resume-head">
          <span>{t('사용량')}</span>
          <button onClick={onClose} aria-label={t('닫기')} autoFocus>×</button>
        </div>
        <div className="usage-body">
          {accounts.map(a => {
            const lim = limitsFor(meters, a.id)
            const five = limitNow(lim?.fiveHour, lim?.fiveHourResetsAt, now)
            const week = limitNow(lim?.sevenDay, lim?.sevenDayResetsAt, now)
            const fiveReset = five === 0 ? undefined : lim?.fiveHourResetsAt
            const weekReset = week === 0 ? undefined : lim?.sevenDayResetsAt
            const p = probes[a.id]
            const models = p?.state === 'done' && p.r.ok ? p.r.rows.filter(r => r.key === 'model') : []
            // a model week that resets with the all-models week: its reset shown the same way; otherwise Claude Code's words
            const weekWords = p?.state === 'done' && p.r.ok ? p.r.rows.find(r => r.key === 'week')?.resets : undefined
            const modelReset = (w?: string) => !w ? null : w === weekWords && weekReset ? formatResetDay(weekReset) : w.replace(/\s*\([^)]*\)\s*$/, '')
            return (
              <UsageBars as="section" key={a.id} className="w-limits usage-acct">
                {accounts.length > 1 && <span className="usage-acct-name">{a.label}</span>}
                <Limit label={t('5시간')} value={lim ? five : null} reset={fiveReset ? formatClockTime(fiveReset) : null} resetAt={fiveReset} />
                <Limit label={t('주간')} value={lim ? week : null} reset={weekReset ? formatResetDay(weekReset) : null} resetAt={weekReset} />
                {models.map(m => <Limit key={m.label} label={t('주간 {model}', { model: m.model ?? '' })} value={m.pct} reset={modelReset(m.resets)} resetAt={m.resets === weekWords ? weekReset : undefined} />)}
                {(!p || p.state === 'loading') && <span className="usage-note">{t('모델별 주간 한도를 Claude Code에서 읽는 중…')}</span>}
                {p?.state === 'done' && p.r.ok && !models.length && <span className="usage-note">{t('모델별 주간 한도가 없어요')}</span>}
                {p?.state === 'done' && !p.r.ok && <span className="usage-note">{t('모델별 주간 한도를 읽지 못했어요')}</span>}
              </UsageBars>
            )
          })}
          {codexRows.length > 0 && (
            <UsageBars as="section" className="w-limits usage-acct">
              <span className="usage-acct-name">Codex</span>
              {codexRows.map(r => <Limit key={r.key} label={r.label} value={r.value} reset={r.reset} />)}
            </UsageBars>
          )}
        </div>
      </div>
    </div>
  )
}

export default UsageModal
