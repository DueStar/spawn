/**
 * A picture shown large over the whole window (a portal on the body, above every pane and
 * panel): the window dimmed, the picture as large as fits (92% of the width, 84% of the height,
 * never blown up past its own size), its caption. Pictures that came together (the files of one
 * message, one answer's pictures) go through with the side arrows or ← / →, "2 / 3" saying where.
 * The wheel (or a pinch) zooms where it points, a click on the picture zooms in and back, a zoomed one is dragged;
 * − % + under it and the + − 0 keys do the same (src/chat/zoom.ts).
 * A modal dialog: the focus goes to its close button and stays inside, Esc or a click on the dim
 * closes it, and the focus returns to what opened it. It opens and closes at once (no animation).
 */

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../../i18n'
import { clickZoom, FIT, moveTo, percent, zoomAt, type Frame, type Zoom } from '../../chat/zoom'
import { ChevIcon, MinusIcon, PlusIcon, XIcon } from './ChatIcons'
import { CopyImageButton } from './CopyImageButton'

export interface Shown { url: string; caption: string }

export const Lightbox: React.FC<{ images: Shown[]; start?: number; onClose(): void }> = ({ images, start = 0, onClose }) => {
  const close = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const n = images.length
  const [at, setAt] = useState(Math.min(Math.max(0, start), Math.max(0, n - 1)))
  useEffect(() => { close.current?.focus({ preventScroll: true }) }, [])
  const pic = useRef<HTMLImageElement>(null)
  const [zoom, setZoom] = useState<Zoom>(FIT)
  const [pct, setPct] = useState<number | null>(null)
  const [drag, setDrag] = useState(false)
  const held = useRef<{ x: number; y: number; from: Zoom; moved: boolean } | null>(null)
  // (the picture as laid out: offset* do not count the zoom. The box fills the window and is what it is placed in)
  const frame = (): Frame | null => {
    const i = pic.current
    return i && i.offsetWidth ? { w: i.offsetWidth, h: i.offsetHeight, cx: i.offsetLeft + i.offsetWidth / 2, cy: i.offsetTop + i.offsetHeight / 2, vw: box.current!.clientWidth, vh: box.current!.clientHeight, own: i.naturalWidth } : null
  }
  const to = (next: (s: Zoom, f: Frame) => Zoom) => { const f = frame(); if (f) setZoom(s => next(s, f)) }
  const step = (by: number) => to((s, f) => zoomAt(s, s.z * by, f.vw / 2, f.vh / 2, f))
  const go = (d: number) => { setZoom(FIT); setPct(null); setAt(i => (i + d + n) % n) }
  useEffect(() => { const f = frame(); if (f) setPct(percent(zoom.z, f)) }, [zoom])
  // (React's own wheel listener is passive: the page under it would scroll, a pinch would zoom the page)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const d = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode === 1 ? 40 : 1)))
      to((s, f) => zoomAt(s, s.z * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY, f))
    }
    const size = () => to((s, f) => (s.z === 1 ? FIT : moveTo(s, s.x, s.y, f)))
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('resize', size)
    return () => { el.removeEventListener('wheel', wheel); window.removeEventListener('resize', size) }
  }, [])
  const cur = images[at]
  if (!cur) return null
  return createPortal(
    <div
      ref={box}
      className="chat-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={cur.caption}
      onClick={onClose}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
        // Ctrl+C (⌘C) copies the picture shown, as its button does
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); e.stopPropagation(); box.current?.querySelector<HTMLButtonElement>('.chat-lightbox-copy')?.click(); return }
        if (n > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); go(e.key === 'ArrowRight' ? 1 : -1); return }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && ['+', '=', '-', '0'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); if (e.key === '0') setZoom(FIT); else step(e.key === '-' ? 1 / 1.5 : 1.5); return }
        // the focus stays inside the dialog: its buttons, in turn
        if (e.key === 'Tab') {
          e.preventDefault()
          const btns = [...(box.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
          const i = btns.indexOf(document.activeElement as HTMLButtonElement)
          btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length]?.focus()
        }
      }}
    >
      <figure onClick={e => e.stopPropagation()}>
        <img key={cur.url} ref={pic} src={cur.url} alt={cur.caption} draggable={false}
          className={zoom.z > 1 ? `zoomed${drag ? ' drag' : ''}` : undefined} style={zoom.z > 1 ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})` } : undefined}
          onLoad={() => { const f = frame(); if (f) setPct(percent(zoom.z, f)) }}
          onPointerDown={e => { if (e.button !== 0) return; held.current = { x: e.clientX, y: e.clientY, from: zoom, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => {
            const h = held.current
            if (!h || !e.buttons || h.from.z === 1) return
            const dx = e.clientX - h.x, dy = e.clientY - h.y
            if (!h.moved && Math.hypot(dx, dy) < 4) return
            if (!h.moved) { h.moved = true; setDrag(true) }
            to((s, f) => moveTo(s, h.from.x + dx, h.from.y + dy, f))
          }}
          onLostPointerCapture={() => setDrag(false)}
          onClick={e => {
            const moved = held.current?.moved
            held.current = null
            if (moved) return
            const { clientX, clientY } = e
            to((s, f) => (s.z > 1 ? FIT : zoomAt(s, clickZoom(f), clientX, clientY, f)))
          }} />
        <figcaption className={zoom.z > 1 ? 'off' : undefined}>{n > 1 ? `${cur.caption} · ${at + 1} / ${n}` : cur.caption}</figcaption>
      </figure>
      {n > 1 && <>
        <button type="button" className="chat-lightbox-nav prev" onClick={e => { e.stopPropagation(); go(-1) }} aria-label={t('이전 그림')} title={`${t('이전 그림')} (←)`}><ChevIcon size={18} /></button>
        <button type="button" className="chat-lightbox-nav next" onClick={e => { e.stopPropagation(); go(1) }} aria-label={t('다음 그림')} title={`${t('다음 그림')} (→)`}><ChevIcon size={18} /></button>
      </>}
      <div className="chat-lightbox-zoom" role="group" aria-label={t('확대')} onClick={e => e.stopPropagation()}>
        <button type="button" onClick={() => step(1 / 1.5)} aria-disabled={zoom.z === 1} aria-label={t('축소')} title={`${t('축소')} (-)`}><MinusIcon size={14} /></button>
        <button type="button" className="pct" onClick={() => setZoom(FIT)} title={`${t('화면에 맞추기')} (0)`}>{pct === null ? '' : `${pct}%`}</button>
        <button type="button" onClick={() => step(1.5)} aria-label={t('확대')} title={`${t('확대')} (+)`}><PlusIcon size={14} /></button>
      </div>
      <CopyImageButton key={cur.url} url={cur.url} className="chat-lightbox-copy" word />
      <button ref={close} type="button" className="chat-lightbox-x" onClick={onClose} aria-label={t('닫기')} title={`${t('닫기')} (Esc)`}><XIcon size={14} /></button>
    </div>,
    document.body,
  )
}

export default Lightbox
