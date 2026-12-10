/**
 * 설정 › 세션 › 폰에서 쓰기 (electron/remoteServer.cjs), shown while the switch is on: where the server listens, how a
 * phone reaches it (Tailscale serve), a one-time code to connect a phone (6 digits, 5 minutes, one use), and the
 * phones connected, each with 끊기 (its streams end at once). The state is read again every 3 s while shown, so a
 * phone that just connected appears.
 */
import React, { useEffect, useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge, type RemoteState, type TailscaleState } from '../desktop'

function ago(at: number | null, now: number): string {
  if (!at) return t('아직 안 들어옴')
  const m = Math.floor((now - at) / 60_000)
  if (m < 1) return t('방금')
  if (m < 60) return t('{n}분 전', { n: m })
  if (m < 60 * 24) return t('{n}시간 전', { n: Math.floor(m / 60) })
  return new Date(at).toLocaleDateString()
}

export const RemoteSection: React.FC = () => {
  const [st, setSt] = useState<RemoteState | null>(null)
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  // Tailscale: read when the section shows and after 열기 / 닫기 (it runs the CLI, so not every 3 s)
  const [ts, setTs] = useState<TailscaleState | null>(null)
  const [tsBusy, setTsBusy] = useState(false)
  const [tsNote, setTsNote] = useState<string | null>(null)
  const readTs = () => { void bridge?.remote?.tailscale().then(setTs, () => {}) }
  useEffect(readTs, [])
  const tsAct = async (open: boolean) => {
    setTsBusy(true); setTsNote(null)
    try {
      const r = await (open ? bridge?.remote?.tailscaleOpen() : bridge?.remote?.tailscaleClose())
      if (r && !r.ok) setTsNote(r.reason === 'https' ? t('Tailscale 관리 화면 › DNS에서 HTTPS를 켜 주세요') : t('Tailscale 설정을 바꾸지 못했어요'))
    } finally { setTsBusy(false); readTs() }
  }
  useEffect(() => {
    let gone = false
    const load = () => { void bridge?.remote?.state().then(s => { if (!gone) setSt(s) }, () => {}); setNow(Date.now()) }
    load()
    const timer = setInterval(load, 3000)
    return () => { gone = true; clearInterval(timer) }
  }, [])
  useEffect(() => { if (code && now >= code.expiresAt) setCode(null) }, [code, now])
  if (!bridge?.remote || !st) return null
  const makeCode = async () => {
    const r = await bridge?.remote?.newCode()
    if (r && r.ok) setCode({ code: r.code, expiresAt: r.expiresAt })
  }
  const remove = async (id: string) => {
    await bridge?.remote?.remove(id)
    setSt(await bridge!.remote!.state())
  }
  return (
    <div className="set-remote">
      <div className="set-row">
        <span className="set-text">
          <b>{t('이 PC의 주소')}</b>
          <small>{st.listening
            ? t('{url} · 이 PC 안에서만 열려요. 폰에서는 아래 Tailscale 주소로 들어와요', { url: st.url ?? '' })
            : st.reason === 'port' ? t('{port}번 포트를 다른 프로그램이 쓰고 있어서 열지 못했어요', { port: st.port }) : t('여는 중…')}</small>
        </span>
      </div>
      <div className="set-row">
        <span className="set-text">
          <b>Tailscale</b>
          <small>{tsNote ?? (!ts ? t('확인하는 중…')
            : !ts.installed ? t('Tailscale이 설치돼 있지 않아요. PC와 폰에 설치하고 같은 계정으로 로그인해 주세요')
            : !ts.running ? t('Tailscale이 꺼져 있어요. 켜고 로그인해 주세요')
            : ts.served ? t('폰에서 {url} 을 열어 주세요 · 내 Tailscale 기기에서만 열려요', { url: ts.url })
            : !ts.https ? t('Tailscale 관리 화면 › DNS에서 HTTPS를 켜 주세요')
            : t('열면 내 Tailscale 기기에서 {url} 로 들어올 수 있어요. 다른 주소의 Tailscale 설정은 건드리지 않아요', { url: ts.url }))}</small>
        </span>
        <span className="set-actions">
          {ts?.installed && ts.running && (ts.served
            ? <Button size="md" variant="ghost" disabled={tsBusy} onClick={() => { void tsAct(false) }}>{t('Tailscale 닫기')}</Button>
            : <Button size="md" disabled={tsBusy || !st.listening || !ts.https} onClick={() => { void tsAct(true) }}>{t('Tailscale로 열기')}</Button>)}
        </span>
      </div>
      <div className="set-row">
        <span className="set-text">
          <b>{t('폰 연결하기')}</b>
          <small>{code
            ? t('폰에서 주소를 열고 이 숫자를 입력해 주세요 · {n}분 안에, 한 번만 쓸 수 있어요', { n: Math.max(1, Math.ceil((code.expiresAt - now) / 60_000)) })
            : t('연결 코드를 만들어 폰에서 입력하면, 그 폰만 들어올 수 있어요')}</small>
        </span>
        <span className="set-actions">
          {code && <code className="set-remote-code" aria-label={t('연결 코드')}>{code.code}</code>}
          <Button size="md" disabled={!st.listening} onClick={() => { void makeCode() }}>{code ? t('새 코드') : t('연결 코드 만들기')}</Button>
        </span>
      </div>
      {st.devices.map(d => (
        <div key={d.id} className="set-row">
          <span className="set-text"><b>{d.name}</b><small>{t('마지막 접속 {when}', { when: ago(d.lastSeen, now) })}</small></span>
          <span className="set-actions"><Button size="md" variant="ghost" onClick={() => { void remove(d.id) }}>{t('끊기')}</Button></span>
        </div>
      ))}
    </div>
  )
}

export default RemoteSection
