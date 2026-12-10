/**
 * 설정 › 세션 › 작업 폴더 정리 (electron/worktree.cjs): the worktrees spawn made (spawn/ branches) in the repos it made
 * them in or the open sessions are in. Each says whether a session uses it, whether it has changes not committed,
 * whether its branch is merged. 지우기 only for one no session uses and with no changes (git worktree remove, never
 * forced); its branch goes with it only if merged (git branch -d), else it stays and says so.
 */
import React, { useState } from 'react'
import { Button } from '@spawn-ui/react'
import { t } from '../i18n'
import { bridge, type WorktreeInfo } from '../desktop'

const REASON: Record<string, string> = {
  dirty: '바뀐 파일이 있거나 쓰는 중이라 지우지 못했어요',
  'in-use': '세션이 이 폴더를 쓰고 있어요',
  gone: '이미 없어진 폴더예요',
  'not-spawn': 'spawn이 만든 작업 폴더가 아니에요',
}

export const WorktreeSection: React.FC = () => {
  const [list, setList] = useState<WorktreeInfo[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ path: string; text: string } | null>(null)
  const load = async () => {
    if (!bridge?.worktree?.list) return
    setLoading(true)
    try { setList((await bridge.worktree.list()).list) } catch { setList([]) }
    setLoading(false)
  }
  const remove = async (w: WorktreeInfo) => {
    if (!bridge?.worktree?.remove) return
    setBusy(w.path)
    const r = await bridge.worktree.remove(w.path).catch(() => ({ ok: false as const, reason: 'dirty' as const }))
    setBusy(null)
    setNote({ path: w.path, text: r.ok ? (r.branchKept ? t('지웠어요. 브랜치는 아직 합쳐지지 않아서 남겨 뒀어요') : t('폴더와 브랜치를 지웠어요')) : t(REASON[r.reason] ?? REASON.dirty) })
    await load()
  }
  if (!bridge?.worktree?.list) return null
  return (
    <>
      <div className="set-row">
        <span className="set-text"><b>{t('작업 폴더 정리')}</b><small>{t('작업 폴더 나눠서 연 세션이 남긴 폴더(git worktree)를 보고 지워요. 바뀐 파일이 있는 폴더는 지우지 않아요')}</small></span>
        <span className="set-actions"><Button size="md" onClick={() => void load()} disabled={loading}>{loading ? t('찾는 중…') : list ? t('다시 찾기') : t('찾아보기')}</Button></span>
      </div>
      {list && !list.length && <p className="set-lead wt-empty">{t('정리할 작업 폴더가 없어요')}</p>}
      {list && list.map(w => {
        const why = w.inUse ? t('세션이 쓰는 중') : w.dirty ? t('바뀐 파일 있음') : null
        return (
          <div className="set-row wt-row" key={w.path}>
            <span className="set-text">
              <b className="wt-branch">{w.branch.replace(/^spawn\//, '')}</b>
              <small className="wt-path" title={w.path}>{w.path}</small>
              <span className="wt-tags">
                {w.inUse && <span className="wt-tag">{t('사용 중')}</span>}
                {w.dirty && <span className="wt-tag warn">{t('바뀐 파일 있음')}</span>}
                <span className={`wt-tag${w.merged ? ' ok' : ''}`}>{w.merged ? t('합쳐짐') : t('안 합쳐짐')}</span>
              </span>
              {note?.path === w.path && <small className="wt-note" role="status">{note.text}</small>}
            </span>
            <span className="set-actions">
              <Button size="md" variant="ghost" disabled={!!why || busy === w.path} title={why ?? (w.merged ? t('폴더와 브랜치를 지워요') : t('폴더만 지우고 브랜치는 남겨요'))} onClick={() => void remove(w)}>{busy === w.path ? t('지우는 중…') : t('지우기')}</Button>
            </span>
          </div>
        )
      })}
      {note && list && !list.some(w => w.path === note.path) && <p className="set-lead wt-note" role="status">{note.text}</p>}
    </>
  )
}

export default WorktreeSection
