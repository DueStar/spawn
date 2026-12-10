/**
 * The usage rows. `Limit` is the one row the card has always had (label, bar, percent, reset). With several accounts
 * (Widget.tsx) one section per account, divided as the panel's other sections are: the same rows as the single card,
 * 5 hours then weekly; its name (Company, Personal) shows only on hover, a small tag on the section's top line. An account whose sessions have not run
 * since its limits were last heard shows those (the time in a tooltip); one never heard says so. Switching a session's
 * account is not here: it is the icon beside the selected session's close button (AccountSwitch.tsx).
 */
import React from 'react'
import { t } from '../i18n'
import { formatClockTime, formatResetDay, formatResetFull, limitNow, usageTone, type MetersState } from '../meters'
import { limitsFor, type AccountsInfo } from '../accounts'

const pct = (n: number) => String(Math.round(n))

/** One limit row: label, bar, percent, when it resets (the bar grey, amber from 80 %, red from 90 %). `undefined`: on its
 *  way (a pulse); `null`: never heard for this account (an empty bar and a dash, no pulse) */
export const Limit: React.FC<{ label: string; value: number | null | undefined; reset: string | null; resetAt?: number | null; style?: React.CSSProperties }> = ({ label, value, reset, resetAt, style }) => (
  <div className={`w-limit tone-${usageTone(value)}${typeof value === 'number' ? '' : value === null ? ' none' : ' loading'}`} style={style}>
    <span className="w-label">{label}</span>
    <div className="w-bar" aria-hidden="true"><span style={{ width: `${typeof value === 'number' ? Math.max(2, Math.min(100, value)) : 0}%` }} /></div>
    <span className="w-limit-pct">{typeof value === 'number' ? <>{pct(value)}<small>%</small></> : value === null ? '—' : <span className="w-limit-wait" />}</span>
    <span className="w-limit-reset" title={resetAt ? `${t('리셋 시각')} ${formatResetFull(resetAt)}` : t('리셋 시각')}>{reset ? `↻ ${reset}` : ''}</span>
  </div>
)

/** The props that make a usage section open the usage modal (UsageModal.tsx): a click, Enter or Space */
export function usageOpener(open: () => void) {
  return {
    role: 'button' as const, tabIndex: 0, 'data-opens': 'usage',
    'aria-label': t('사용량 자세히 보기'),
    onClick: open,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } },
  }
}

export const AccountLimits: React.FC<{ info: AccountsInfo; meters: Pick<MetersState, 'limits' | 'limitsByAccount'>; now?: number; open?: ReturnType<typeof usageOpener> }> = ({ info, meters, now = Date.now(), open }) => {
  const all = [{ id: 'main', label: info.main.label || t('기본 계정') }, ...info.extra.map(a => ({ id: a.id, label: a.label || t('이름 없는 계정') }))]
  return (
    <>
      {all.map(a => {
        const lim = limitsFor(meters, a.id)
        const five = limitNow(lim?.fiveHour, lim?.fiveHourResetsAt, now)
        const week = limitNow(lim?.sevenDay, lim?.sevenDayResetsAt, now)
        const fiveReset = five === 0 ? undefined : lim?.fiveHourResetsAt
        const weekReset = week === 0 ? undefined : lim?.sevenDayResetsAt
        const heard = `${a.label} · ${lim?.at ? t('마지막으로 본 때 {time}', { time: formatClockTime(Math.floor(lim.at / 1000)) }) : t('아직 사용량이 없어요')}`
        return (
          // each account its own section, divided as the panel's other sections are; its name on top, quiet
          <section className="w-card w-limits w-limits-accts w-acct" key={a.id} title={heard} {...open}>
            <span className="w-acct-name">{a.label}</span>
            <Limit label={t('5시간')} value={lim ? five : null} reset={fiveReset ? formatClockTime(fiveReset) : null} resetAt={fiveReset} />
            <Limit label={t('주간')} value={lim ? week : null} reset={weekReset ? formatResetDay(weekReset) : null} resetAt={weekReset} />
          </section>
        )
      })}
    </>
  )
}

export default AccountLimits
