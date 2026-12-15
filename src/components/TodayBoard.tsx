/**
 * 오늘 할 일 — what the connected apps hold for today (calendar, mail, Slack, issues), gathered by a headless
 * `claude -p` under the chosen account (electron/today.cjs). spawn keeps the layout; Claude only fills it. Off by
 * default (설정 › 계정 › 오늘 할 일 모아보기): each run spends that account's usage, so it runs by itself once a
 * day when this view opens, else only on 새로고침. Read only: nothing is sent or changed in any app.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import { useSettings } from '../settingsStore'
import { accountLabel, useAccounts } from '../accounts'
import { TODAY_SECTIONS, itemLines, runsOf, sectionView, shouldAutoRun, todayAccounts, type TodayResult, type TodaySection } from '../today'

const TITLE: Record<TodaySection, string> = { calendar: '일정', mail: '메일', slack: 'Slack', issues: '이슈' }
const EMPTY: Record<TodaySection, string> = { calendar: '오늘 일정이 없어요', mail: '답할 메일이 없어요', slack: '나를 찾는 메시지가 없어요', issues: '맡은 이슈가 없어요' }
const FAILED: Record<string, string> = {
  init: 'Claude Code를 실행하지 못했어요. 그 계정의 로그인 상태를 확인해 주세요',
  none: '읽을 수 있는 앱이 없어요. claude.ai에서 앱을 연결해 주세요',
  fill: '모으지 못했어요. 잠시 뒤 다시 해 주세요',
  timeout: '너무 오래 걸려서 멈췄어요. 잠시 뒤 다시 해 주세요',
}
const MODEL: Record<string, string> = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' }

function ago(at: number, now: number): string {
  const m = Math.floor((now - at) / 60_000)
  if (m < 1) return t('방금')
  if (m < 60) return t('{n}분 전', { n: m })
  return t('{n}시간 전', { n: Math.floor(m / 60) })
}

export const TodayBoard: React.FC = () => {
  const settings = useSettings()
  const { accounts } = useAccounts()
  const st = settings.today
  const asked = todayAccounts(st)
  const [last, setLast] = useState<TodayResult | null>(null)
  const [running, setRunning] = useState(false)
  const started = useRef(false)

  // 연결하기: signed in from here (electron/mcpAuth.cjs), then gathered again; if that fails, a session of that account
  // is asked to do it (src/Widget.tsx spawn:mcp-auth)
  const [authing, setAuthing] = useState<string | null>(null)
  const signIn = async (account: string, section: TodaySection) => {
    setAuthing(`${account}:${section}`)
    let r: { ok: boolean; reason?: string; server?: string | null } = { ok: false, reason: 'start' }
    try { r = (await bridge?.today?.auth?.(account, section)) ?? r } catch {}
    setAuthing(null)
    if (r.ok) { void run(); return }
    if (r.reason === 'busy') return
    window.dispatchEvent(new CustomEvent('spawn:mcp-auth', { detail: { account, section, server: r.server ?? null } }))
  }
  const run = async () => {
    if (!bridge?.today) return
    setRunning(true)
    try { setLast(await bridge.today.run()) } catch { setLast({ ok: false, reason: 'fill' }) } finally { setRunning(false) }
  }

  useEffect(() => {
    if (!bridge?.today) return
    let gone = false
    void bridge.today.get().then(r => {
      if (gone) return
      setLast(r.last)
      if (r.running) { setRunning(true); void bridge!.today!.run().then(x => { if (!gone) { setLast(x); setRunning(false) } }) }
      else if (!started.current && shouldAutoRun({ on: st.on, running: false, today: r.date, last: r.last, accounts: asked, model: st.model })) { started.current = true; void run() }
    }).catch(() => {})
    return () => { gone = true }
  }, [st.on, asked.join(','), st.model]) // eslint-disable-line react-hooks/exhaustive-deps

  const runs = runsOf(last)
  const name = (id: string) => accountLabel(accounts, id, t('기본 계정'))
  const who = (runs.length ? runs.map(r => r.account) : asked).map(name).join(', ')
  // (more than one account: each item and each 인증 필요 says whose it is)
  const many = runs.length > 1
  const failed = last && !last.ok && last.reason && last.reason !== 'off' ? FAILED[last.reason] : null
  return (
    <div className="board">
      <div className="board-head">
        <h2 className="board-title">{t('대시보드')}</h2>
        <span className="board-meta" role="status">
          {running ? <><span className="w-limit-wait" aria-hidden="true" />{t('모으는 중… 20초쯤 걸려요')}</>
            : last?.at ? `${who} · ${MODEL[last.model ?? ''] ?? last.model} · ${ago(last.at, Date.now())}` : ''}
        </span>
        <Button size="xs" disabled={running || !st.on} onClick={() => void run()}>{t('새로고침')}</Button>
      </div>
      {!st.on && <p className="board-note">{t('설정 › 계정에서 대시보드를 켜면 볼 수 있어요')}</p>}
      {many
        // (several accounts: each one that failed says so, the others still show)
        ? runs.filter(r => !r.ok && r.reason && r.reason !== 'off' && r.reason !== 'none').map(r => <p key={r.account} className="board-note warn">{name(r.account)} · {t(FAILED[r.reason!])}</p>)
        : failed && <p className="board-note warn">{t(failed)}</p>}
      {runs.some(r => r.sources) && (
        <div className="board-grid">
          {TODAY_SECTIONS.map(s => {
            const v = sectionView(runs, s)
            const connect = (account: string) => authing === `${account}:${s}`
              ? <span className="board-link-wait"><span className="w-limit-wait" aria-hidden="true" />{t('브라우저에서 허용해 주세요')}</span>
              : <button type="button" className="board-link" disabled={!!authing} title={t('브라우저에서 허용하면 다시 모아요')} onClick={() => void signIn(account, s)}>{t('연결하기')}</button>
            return (
              <section key={s} className="board-sec" aria-label={t(TITLE[s])}>
                <h3>{t(TITLE[s])}{v.items.length > 0 && <span className="board-n">{v.items.length}</span>}</h3>
                {v.needsAuth.map(a => <p key={a} className="board-off">{many ? `${name(a)} · ` : ''}{t('인증 필요')}{connect(a)}</p>)}
                {!v.connected && !v.needsAuth.length
                  ? <p className="board-off">{t('연결된 앱 없음')}<button type="button" className="board-link" onClick={() => void bridge?.connections?.openSettings()}>{t('연결하기')}</button></p>
                  : !v.connected || !runs.some(r => r.ok) ? null
                  : v.items.length === 0 ? <p className="board-off">{t(EMPTY[s])}</p>
                  : <ul>{v.items.map(({ account, item: it }, n) => {
                      const l = itemLines(s, it)
                      const body = <>{l.lead && <span className="board-lead">{l.lead}</span>}<span className="board-main">{l.main}</span>{(l.sub || many) && <span className="board-sub">{[many ? name(account) : '', l.sub].filter(Boolean).join(' · ')}</span>}</>
                      return <li key={n}>{it.link ? <button type="button" className="board-item" title={t('브라우저에서 열기')} onClick={() => void bridge?.today?.open(it.link!)}>{body}</button> : <div className="board-item">{body}</div>}</li>
                    })}</ul>}
              </section>
            )
          })}
        </div>
      )}
      {st.on && <p className="board-foot">{t('읽기만 해요. 모을 때마다 {name} 계정의 사용량이 들어요', { name: asked.map(name).join(', ') })}</p>}
    </div>
  )
}

export default TodayBoard
