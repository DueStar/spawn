/**
 * 만든 것 (electron/made.cjs): the drawer's data and its width. Dragged by its left edge between 220 and 480 px and
 * remembered per PC, as the left panel's (src/sideWidth.ts).
 */
export type MadeKind = 'artifact' | 'local' | 'site' | 'file'
export interface MadeItem { key: string; kind: MadeKind; url: string; title: string | null; at: number; pinned: boolean; up?: boolean }
export interface MadeSession { conv: string; tab: string | null; title: string | null; folder: string | null; at: number; items: MadeItem[] }
export interface MadeList { pins: MadeItem[]; sessions: MadeSession[]; hidden: number }

export const MADE_MIN = 220
export const MADE_MAX = 480
export const MADE_DEFAULT = 280
/** What is left beside the drawer: under this it lies over the session instead of squeezing it */
export const MADE_ROOM = 760
const OPEN_KEY = 'spawn-made-open'
const W_KEY = 'spawn-made-w'

export const clampMade = (px: number): number => Math.round(Math.max(MADE_MIN, Math.min(MADE_MAX, px)))
/** The width taken from the window's row (0: closed, or lying over it) */
export const madeTakes = (open: boolean, w: number, winW: number): number => (open && winW - w >= MADE_ROOM ? w : 0)

export const readMadeOpen = (): boolean => { try { return localStorage.getItem(OPEN_KEY) === '1' } catch { return false } }
export const writeMadeOpen = (on: boolean): void => { try { localStorage.setItem(OPEN_KEY, on ? '1' : '0') } catch { /* until the window closes */ } }
export const readMadeWidth = (): number => { try { const v = Number(localStorage.getItem(W_KEY)); return v ? clampMade(v) : MADE_DEFAULT } catch { return MADE_DEFAULT } }
export const writeMadeWidth = (px: number): void => { try { localStorage.setItem(W_KEY, String(px)) } catch { /* until the window closes */ } }

/** A made thing in two short lines: what it is called, and where it is */
export function madeText(i: Pick<MadeItem, 'kind' | 'url' | 'title'>): { name: string; where: string } {
  if (i.kind === 'file') {
    const parts = i.url.split(/[\\/]/)
    const file = parts.pop() ?? i.url
    // (index.html says nothing: its folder does)
    if (!i.title && /^index\.html?$/i.test(file) && parts.length > 1) return { name: parts[parts.length - 1], where: `${parts.slice(-2).join('/')}/${file}` }
    return { name: i.title ?? file, where: parts.slice(-2).join('/') }
  }
  let u: URL
  try { u = new URL(i.url) } catch { return { name: i.title ?? i.url, where: '' } }
  if (i.kind === 'artifact') return { name: i.title ?? '', where: i.title ? 'claude.ai' : `claude.ai · …${i.url.slice(-6)}` } // (two untitled ones are told apart)
  const route = decode(u.pathname.replace(/\/$/, '') + u.hash)
  if (i.title) return { name: i.title, where: u.host + route }
  return i.kind === 'local' ? { name: `:${u.port}${route}`, where: '' } : { name: u.host, where: route }
}
function decode(s: string): string { try { return decodeURI(s) } catch { return s } }
