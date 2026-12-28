/**
 * Zooming a picture in the viewer (src/components/chat/Lightbox.tsx). z is over the size it fits at (1: as it opened),
 * x and y how far it is moved. The point under the pointer stays where it is; the picture never leaves an empty edge.
 */
export interface Zoom { z: number; x: number; y: number }
/** The picture as laid out, unzoomed: its size and centre, the window's size, its own pixel width */
export interface Frame { w: number; h: number; cx: number; cy: number; vw: number; vh: number; own: number }

export const FIT: Zoom = { z: 1, x: 0, y: 0 }
/** How much its own size is over the size it fits at (1: it fits whole) */
const full = (f: Frame): number => (f.w > 0 && f.own > 0 ? f.own / f.w : 1)
export const maxZoom = (f: Frame): number => Math.max(8, full(f) * 4)
/** What a click zooms to: its own size, or double when that is hardly larger */
export const clickZoom = (f: Frame): number => { const o = full(f); return o >= 1.5 ? o : 2 }
/** Of its own size, in percent */
export const percent = (z: number, f: Frame): number => Math.round((z / full(f)) * 100)

const hold = (at: number, size: number, c: number, view: number): number => (size <= view ? 0 : Math.min(size / 2 - c, Math.max(view - c - size / 2, at)))
export function moveTo(s: Zoom, x: number, y: number, f: Frame): Zoom {
  return { z: s.z, x: hold(x, f.w * s.z, f.cx, f.vw), y: hold(y, f.h * s.z, f.cy, f.vh) }
}
/** Zoom to z with the window's point (px, py) staying put */
export function zoomAt(s: Zoom, z: number, px: number, py: number, f: Frame): Zoom {
  const to = Math.min(maxZoom(f), Math.max(1, z))
  if (to < 1.01) return FIT
  const k = to / s.z
  return moveTo({ z: to, x: 0, y: 0 }, px - f.cx - (px - f.cx - s.x) * k, py - f.cy - (py - f.cy - s.y) * k, f)
}
