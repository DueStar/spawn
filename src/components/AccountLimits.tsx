/**
 * The usage card with several accounts (설정 › 계정): one group per account, its name over its 5-hour and weekly bars,
 * as the single card draws them. An account whose sessions have not run since its limits were last heard shows those
 * (the time in the tooltip); one never heard from says so. Only when there is more than one account (Widget.tsx).
 */
import React from 'react'
import { t } from '../i18n'
import { formatClockTime, limitNow, usageTone, type MetersState } from '../meters'
import { Button } from '@spawn-ui/react'
import { limitsFor, switchSuggestion, type AccountsInfo } from '../accounts'

const pct = (v: number) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10)

const Bar: React.FC<{ label: string; value: number | undefined }> = ({ label, value }) => (
  <div className={`w-limit tone-${usageTone(value)}${typeof value === 'number' ? '' : ' loading'}`}>
    <span className="w-label">{label}</span>
    <div className="w-bar" aria-hidden="true"><span style={{ width: `${typeof value === 'number' ? Math.max(2, Math.min(100, value)) : 0}%` }} /></div>
    <span className="w-limit-pct">{typeof value === 'number' ? <>{pct(value)}<small>%</small></> : '—'}</span>
    <span className="w-limit-reset" />
  </div>
)

/**
 * With a Claude session shown (`shownAccount`, `onSwitch`): each other account offers to continue that session under it
 * (3단계), and the one with room is pointed out when the session's own account is nearly out (switchSuggestion).
 */
export const AccountLimits: React.FC<{ info: AccountsInfo; meters: Pick<MetersState, 'limits' | 'limitsByAccount'>; now?: number; shownAccount?: string; onSwitch?: (account: string) => void }> = ({ info, meters, now = Date.now(), shownAccount, onSwitch }) => {
  const all = [{ id: 'main', label: info.main.label || t('기본 계정') }, ...info.extra.map(a => ({ id: a.id, label: a.label || t('이름 없는 계정') }))]
  const suggested = shownAccount ? switchSuggestion(meters.limitsByAccount, shownAccount, all.map(a => a.id)) : null
  return (
    <section className="w-card w-limits w-limits-accts">
      {all.map(a => {
        const lim = limitsFor(meters, a.id)
        const five = limitNow(lim?.fiveHour, lim?.fiveHourResetsAt, now)
        const week = limitNow(lim?.sevenDay, lim?.sevenDayResetsAt, now)
        const heard = lim?.at ? t('마지막으로 본 때 {time}', { time: formatClockTime(Math.floor(lim.at / 1000)) }) : undefined
        return (
          <div className="w-acct" key={a.id} title={heard}>
            <span className="w-acct-name">{a.label}</span>
            {lim
              ? <><Bar label={t('5시간')} value={five} /><Bar label={t('주간')} value={week} /></>
              : <span className="w-acct-none">{t('아직 사용량이 없어요')}</span>}
            {onSwitch && shownAccount && a.id !== (shownAccount || 'main') && (
              <span className="w-acct-move">
                {a.id === suggested && <span className="w-acct-hint">{t('여유가 있어요')}</span>}
                <Button variant="link" className="chat-link-btn w-acct-switch" onClick={() => onSwitch(a.id)}>{t('이 세션을 여기서 이어서')}</Button>
              </span>
            )}
          </div>
        )
      })}
    </section>
  )
}

export default AccountLimits
