/**
 * 그림 복사: puts a chat picture on the clipboard as a picture (src/chat/copyImage.ts). The icon turns
 * to a check (복사했어요) or the label says 복사하지 못했어요, for 1.5 s. `word` shows the label beside the
 * icon (the viewer); without it the button is the icon alone (a thumbnail's corner).
 */
import React, { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n'
import { copyImage, copyImageUrl } from '../../chat/copyImage'
import { CheckIcon, CopyIcon } from './ChatIcons'
import type { CopyState } from './CodeBlock'

export const CopyImageButton: React.FC<{ blob?: Blob; url?: string; className?: string; word?: boolean }> = ({ blob, url, className, word = false }) => {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = blob ? await copyImage(blob) : url ? await copyImageUrl(url) : false
    setState(ok ? 'ok' : 'fail')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 1500)
  }
  const label = state === 'ok' ? t('복사했어요') : state === 'fail' ? t('복사하지 못했어요') : t('그림 복사')
  return (
    <button type="button" className={`chat-copy-img${className ? ` ${className}` : ''}`} data-state={state} onClick={copy} aria-label={label} title={label}>
      {state === 'ok' ? <CheckIcon /> : <CopyIcon />}
      {word ? <span aria-live="polite">{label}</span> : <span className="chat-sr" aria-live="polite">{state === 'idle' ? '' : label}</span>}
    </button>
  )
}

export default CopyImageButton
