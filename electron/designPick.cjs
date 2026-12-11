'use strict'

/**
 * designPick.cjs — 디자인 모드 (roadmap #5, after Orca's): a page from the user's dev server opens in its own window
 * (electron/designPreload.cjs holds the picker); a clicked element comes here as a pick, is checked and capped, and
 * becomes a short block put into the session's composer (or pasted into its terminal, never with Enter), for the user
 * to write their request under.
 */

const CAP = { selector: 300, html: 1500, text: 200, style: 120, styles: 24, url: 500 }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
// control characters out (ESC would end the terminal's bracketed paste and the rest would be keystrokes); \n and \t stay
const CTRL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
const cut = (v, n) => (typeof v === 'string' ? v.replace(CTRL, '').slice(0, n) : '')

/** A pick from the window, made safe: known fields only, each capped; null when it names no element */
function sanitizePick(raw) {
  if (!isObj(raw)) return null
  const selector = cut(raw.selector, CAP.selector).trim()
  if (!selector) return null
  const url = /^https?:\/\//i.test(String(raw.url ?? '')) ? cut(raw.url, CAP.url) : ''
  const styles = {}
  if (isObj(raw.styles)) {
    for (const [k, v] of Object.entries(raw.styles).slice(0, CAP.styles)) {
      if (/^[a-z-]{1,40}$/.test(k) && typeof v === 'string' && v) styles[k] = cut(v, CAP.style)
    }
  }
  const n = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : 0)
  return {
    url, selector, styles,
    size: { w: n(raw.size?.w), h: n(raw.size?.h) },
    html: cut(raw.html, CAP.html),
    text: cut(raw.text, CAP.text),
  }
}

const WORDS = {
  ko: { head: '[디자인 모드]', el: '요소', size: '크기', styles: '스타일' },
  en: { head: '[Design mode]', el: 'Element', size: 'Size', styles: 'Styles' },
  ja: { head: '[デザインモード]', el: '要素', size: 'サイズ', styles: 'スタイル' },
}

/** The block the session gets: the page, the element, its size and styles, its HTML; a blank line to write under */
function pickText(p, lang = 'ko') {
  const w = WORDS[lang] ?? WORDS.ko
  const styles = Object.entries(p.styles).map(([k, v]) => `${k}: ${v}`).join('; ')
  return [
    `${w.head} ${p.url}`.trim(),
    `${w.el}: ${p.selector}`,
    p.size.w || p.size.h ? `${w.size}: ${p.size.w}×${p.size.h}` : '',
    styles ? `${w.styles}: ${styles}` : '',
    p.html ? `HTML: ${p.html}` : '',
  ].filter(Boolean).join('\n') + '\n\n'
}

/** The page the window may open: http(s) only (a bare host:port is http); null otherwise */
function designUrl(input) {
  let s = String(input ?? '').trim()
  if (!s) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[a-z0-9.-]+:\d+/i.test(s)) s = `http://${s}`
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

module.exports = { sanitizePick, pickText, designUrl, CAP }
