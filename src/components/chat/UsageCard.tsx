/**
 * /usage (/cost, /stats) answered in the chat: a card over the composer with what spawn already reads from Claude
 * Code's status line (src/meters.ts): the 5-hour and weekly limits, the extra-usage limit when there is one (bar,
 * percent, when each resets), the context left as the control row labels it, the model and effort. The session's
 * cost and activity stats are Claude Code's own and only its screen has them: 터미널에서 열기 sends the command there.
 * × or Esc closes it.
 */

import React, { useEffect, useRef } from 'react'
import { t } from '../../i18n'
import { formatClockTime, formatResetDay, formatResetFull } from '../../meters'
import { effortLabel, type ComposerControl } from './ControlRow'
// spawn-ui (plan 5b): the bars and ×
import { Button, IconButton, Meter } from '@spawn-ui/react'
import { XIcon as X } from '@phosphor-icons/react/dist/csr/X'

interface LimitRow { label: string; value?: number; resetsAt?: number; long: boolean }

const Limit: React.FC<{ row: LimitRow; now: number }> = ({ row, now }) => {
  const known = typeof row.value === 'number'
  // a window that reset starts again on its next use: no reset time yet
  const reset = known && row.value! > 0 && row.resetsAt ? (row.long ? formatResetDay(row.resetsAt, now) : formatClockTime(row.resetsAt)) : null
  return (
    <div className="chat-usage-row">
      <span className="chat-usage-label">{row.label}</span>
      <Meter kind="usage" value={known ? row.value! / 100 : 0} label={row.label} className="chat-usage-bar" />
      <span className="chat-usage-pct">{known ? `${Math.round(row.value!)}%` : t('아직 몰라요')}</span>
      <span className="chat-usage-reset" title={reset && row.resetsAt ? `${t('리셋 시각')} ${formatResetFull(row.resetsAt)}` : undefined}>{reset ? `↻ ${reset}` : ''}</span>
    </div>
  )
}

export const UsageCard: React.FC<{ control: ComposerControl; onClose(): void; onTerminal(): void; now?: number }> = ({ control, onClose, onTerminal, now = Date.now() }) => {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  const u = control.usage
  const rows: LimitRow[] = [
    { label: t('5시간'), value: u.fiveHour, resetsAt: u.fiveHourResetsAt, long: false },
    { label: t('주간'), value: u.weekly, resetsAt: u.weeklyResetsAt, long: true },
    ...(typeof u.extra === 'number' ? [{ label: t('추가 사용량'), value: u.extra, resetsAt: u.extraResetsAt, long: true }] : []),
  ]
  const { left, tip, label } = control.context
  const ctxName = label === 'HP' ? 'HP' : t(label)
  return (
    <div className="chat-card chat-usage" role="region" aria-label={t('사용량')} ref={box}>
      <div className="chat-card-head">
        <span>{t('사용량')}</span>
        <span className="chat-usage-grow" />
        <IconButton size="sm" icon={X} className="chat-usage-x" onClick={onClose} label={t('닫기')} title={t('닫기')} />
      </div>
      <div className="chat-usage-rows">
        {rows.map(r => <Limit key={r.label} row={r} now={now} />)}
        <div className="chat-usage-row" title={tip}>
          <span className="chat-usage-label">{ctxName}</span>
          <Meter kind="hp" value={(left ?? 100) / 100} full={left === null} label={tip} className="chat-usage-bar" />
          <span className="chat-usage-pct">{left === null ? '—' : `${Math.round(left)}%`}</span>
          <span className="chat-usage-reset">{t('남음')}</span>
        </div>
      </div>
      {(control.model || control.effort) && (
        <div className="chat-usage-meta">
          {control.model && <span>{t('모델')} <b>{control.model}</b></span>}
          {control.effort && <span>{t('생각 정도')} <b>{effortLabel(control.effort)}</b></span>}
        </div>
      )}
      <div className="chat-usage-foot">
        <span>{t('세션 비용과 활동 통계는 터미널에서 볼 수 있어요')}</span>
        <Button variant="link" className="chat-link-btn" onClick={onTerminal}>{t('터미널에서 열기')}</Button>
      </div>
    </div>
  )
}

export default UsageCard
