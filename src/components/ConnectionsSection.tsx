/**
 * 설정 › 계정 › 연동된 앱: which apps each account has connected (claude.ai connectors such as Slack or Gmail, plugin
 * and local MCP servers), and Codex's servers. A row an app, a column an account. Read only: spawn holds no token;
 * connecting is done on claude.ai (the button opens its connector page). The check runs each account's own list
 * (electron/connections.cjs): it takes a few seconds, so it runs when this section first shows and on 다시 확인 only.
 * No model is called, so it spends no usage.
 */
import React, { useEffect, useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge } from '../desktop'
import type { ConnectionsInfo, ConnectionState } from '../accounts'

const MARK: Record<ConnectionState, { sign: string; word: string; tone: string }> = {
  connected: { sign: '●', word: '연결됨', tone: 'ok' },
  configured: { sign: '●', word: '설정됨', tone: 'ok' },
  auth: { sign: '!', word: '인증 필요', tone: 'warn' },
  failed: { sign: '✕', word: '연결 실패', tone: 'bad' },
  pending: { sign: '…', word: '승인 대기', tone: 'quiet' },
  unchecked: { sign: '–', word: '확인 안 됨', tone: 'quiet' },
  unknown: { sign: '?', word: '알 수 없음', tone: 'quiet' },
  off: { sign: '○', word: '꺼짐', tone: 'quiet' },
}

/** "방금", "3분 전", "2시간 전" */
function ago(at: number, now: number): string {
  const m = Math.floor((now - at) / 60_000)
  if (m < 1) return t('방금')
  if (m < 60) return t('{n}분 전', { n: m })
  return t('{n}시간 전', { n: Math.floor(m / 60) })
}

export const ConnectionsSection: React.FC = () => {
  const [info, setInfo] = useState<ConnectionsInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [showIdle, setShowIdle] = useState(false)
  const load = async (fresh: boolean) => {
    if (!bridge?.connections) return
    setBusy(true); setFailed(false)
    try { setInfo(await bridge.connections.list(fresh)) } catch { setFailed(true) } finally { setBusy(false) }
  }
  useEffect(() => { void load(false) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!bridge?.connections) return null
  const cols = info?.columns ?? []
  const name = (c: ConnectionsInfo['columns'][number]) => c.tool === 'codex' ? 'Codex' : c.label || (c.id === 'main' ? t('기본 계정') : t('이름 없는 계정'))
  const kindWord = { connector: t('claude.ai 커넥터'), plugin: t('플러그인'), local: t('MCP 서버') }
  // an app no column uses (only 인증 필요, 확인 안 됨 or absent: claude.ai lists every connector it offers) folds away
  const used = (cells: (ConnectionState | null)[]) => cells.some(c => c === 'connected' || c === 'configured' || c === 'failed' || c === 'pending' || c === 'off')
  const live = info?.table.filter(r => used(r.cells)) ?? []
  const idle = info?.table.filter(r => !used(r.cells)) ?? []
  const rows = showIdle ? [...live, ...idle] : live
  return (
    <>
      <h3 className="conn-title">{t('연동된 앱')}</h3>
      <p className="set-lead">{t('계정마다 연결된 앱이 달라요. 세션은 그 계정에 연결된 앱만 쓸 수 있어요. 확인만 하고, 로그인 정보는 spawn이 갖지 않아요')}</p>
      <div className="conn-bar">
        <span className="conn-when" role="status">
          {busy ? <><span className="w-limit-wait" aria-hidden="true" />{t('확인하는 중… 계정마다 몇 초씩 걸려요')}</>
            : failed ? t('확인하지 못했어요')
            : info ? t('{when} 확인', { when: ago(info.at, Date.now()) }) : null}
        </span>
        <span className="set-actions">
          <Button size="md" variant="ghost" disabled={busy} onClick={() => void load(true)}>{t('다시 확인')}</Button>
          <Button size="md" variant="ghost" onClick={() => void bridge?.connections?.openSettings()}>{t('claude.ai에서 연결하기')}</Button>
        </span>
      </div>
      {info && (rows.length === 0 && idle.length === 0
        ? <div className="set-row"><span className="set-text"><small>{t('연결된 앱이 없어요')}</small></span></div>
        : (
          <div className="conn-wrap">
            <table className="conn-table">
              <thead>
                <tr>
                  <th scope="col">{t('앱')}</th>
                  {cols.map(c => <th scope="col" key={c.id} title={c.ok ? undefined : t('이 계정의 목록을 읽지 못했어요')}>{name(c)}{!c.ok && ' ?'}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={`${row.kind}:${row.name}`}>
                    <th scope="row"><b>{row.name}</b><small>{kindWord[row.kind]}</small></th>
                    {row.cells.map((cell, i) => {
                      const m = cell ? MARK[cell] : null
                      return (
                        <td key={cols[i]?.id ?? i} className={m ? `conn-${m.tone}` : 'conn-none'}>
                          {m ? <><span aria-hidden="true">{m.sign}</span> {t(m.word)}</> : <span className="conn-dash" aria-label={t('연결 안 됨')}>—</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {idle.length > 0 && (
              <button type="button" className="conn-more" aria-expanded={showIdle} onClick={() => setShowIdle(v => !v)}>
                {showIdle ? t('연결 안 된 앱 접기') : t('연결 안 된 앱 {n}개 보기', { n: idle.length })}
              </button>
            )}
          </div>
        ))}
    </>
  )
}
