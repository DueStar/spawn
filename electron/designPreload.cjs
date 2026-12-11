'use strict'

/**
 * designPreload.cjs — the 디자인 모드 window's preload (sandboxed, isolated: the page never sees it). It draws the
 * picker over the page: a hover outline with the element's selector and size, a click picks it (the page's own click
 * does not happen) and sends it to main as `design:picked` (electron/designPick.cjs checks it). Esc turns picking off
 * and on, so the page can be used as itself in between. Self-contained: a sandboxed preload cannot require files.
 */

const BADGE = {
  ko: ['spawn · 요소를 클릭하면 세션으로 보내요 · Esc 끄기', 'spawn · 고르기 꺼짐 · Esc 켜기'],
  en: ['spawn · click an element to send it to the session · Esc off', 'spawn · picking off · Esc on'],
  ja: ['spawn · 要素をクリックするとセッションに送ります · Esc でオフ', 'spawn · 選択オフ · Esc でオン'],
}

function installPicker(send, doc = document, win = window, lang = 'ko') {
  const STYLE_KEYS = ['display', 'position', 'width', 'height', 'margin', 'padding', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'border', 'border-radius', 'gap', 'flex-direction', 'justify-content', 'align-items', 'grid-template-columns', 'text-align', 'opacity', 'box-shadow']
  const SKIP = { margin: '0px', padding: '0px', border: 'none', 'border-radius': '0px', gap: 'normal', opacity: '1', 'box-shadow': 'none', 'letter-spacing': 'normal', 'background-color': 'rgba(0, 0, 0, 0)', position: 'static', 'grid-template-columns': 'none', 'flex-direction': 'row', 'justify-content': 'normal', 'align-items': 'normal', 'text-align': 'start' }
  let on = true
  let hovered = null

  const root = doc.createElement('div')
  root.setAttribute('data-spawn-design', '')
  root.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  const box = doc.createElement('div')
  box.style.cssText = 'position:fixed;border:1.5px solid #f5c542;background:rgba(245,197,66,.10);border-radius:2px;display:none;transition:all 60ms ease-out'
  const tag = doc.createElement('div')
  tag.style.cssText = 'position:fixed;font:500 11px/1.4 ui-monospace,Consolas,monospace;color:#111;background:#f5c542;padding:2px 6px;border-radius:3px;display:none;white-space:nowrap;max-width:60vw;overflow:hidden;text-overflow:ellipsis'
  const badge = doc.createElement('div')
  badge.style.cssText = 'position:fixed;right:12px;bottom:12px;font:500 12px/1.4 system-ui,sans-serif;color:#eee;background:rgba(17,18,22,.92);padding:6px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.12)'
  root.append(box, tag, badge)

  const words = BADGE[lang] || BADGE.ko
  const say = () => { badge.textContent = on ? words[0] : words[1] }
  const mine = (el) => !!el && (el === root || root.contains(el))

  function selectorOf(el) {
    const parts = []
    let cur = el
    while (cur && cur.nodeType === 1 && cur !== doc.documentElement && cur !== doc.body && parts.length < 5) {
      if (cur.id && /^[A-Za-z][\w-]*$/.test(cur.id)) { parts.unshift(`#${cur.id}`); break }
      let part = cur.tagName.toLowerCase()
      const classes = [...cur.classList].filter(c => /^[A-Za-z_-][\w-]*$/.test(c) && c.length < 40).slice(0, 2)
      if (classes.length) part += `.${classes.join('.')}`
      const parent = cur.parentElement
      if (parent) {
        const same = [...parent.children].filter(c => c.tagName === cur.tagName)
        if (same.length > 1 && !classes.length) part += `:nth-of-type(${same.indexOf(cur) + 1})`
      }
      parts.unshift(part)
      cur = cur.parentElement
    }
    return parts.join(' > ')
  }

  function stylesOf(el) {
    const cs = win.getComputedStyle(el)
    const out = {}
    for (const k of STYLE_KEYS) {
      const v = cs.getPropertyValue(k)
      if (!v || SKIP[k] === v || (k === 'border' && /^0px/.test(v))) continue
      out[k] = v
    }
    return out
  }

  function htmlOf(el) {
    const copy = el.cloneNode(true)
    for (const n of copy.querySelectorAll('script,style,svg *')) n.remove()
    return copy.outerHTML.replace(/\s+/g, ' ').slice(0, 1500)
  }

  function show(el) {
    const r = el.getBoundingClientRect()
    box.style.display = 'block'
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    tag.textContent = `${selectorOf(el)}  ${Math.round(r.width)}×${Math.round(r.height)}`
    tag.style.display = 'block'
    tag.style.left = `${Math.max(4, r.left)}px`
    tag.style.top = `${r.top > 24 ? r.top - 22 : r.bottom + 4}px`
  }
  const hide = () => { box.style.display = 'none'; tag.style.display = 'none'; hovered = null }

  doc.addEventListener('mousemove', (e) => {
    if (!on) return
    const el = doc.elementFromPoint(e.clientX, e.clientY)
    if (!el || mine(el) || el === hovered) return
    hovered = el
    show(el)
  }, true)
  const swallow = (e) => { if (on && !mine(e.target)) { e.preventDefault(); e.stopPropagation() } }
  for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick']) doc.addEventListener(type, swallow, true)
  doc.addEventListener('click', (e) => {
    if (!e.isTrusted) return // a page script's click() is never a pick
    if (!on || mine(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const el = hovered || e.target
    if (!el || el.nodeType !== 1) return
    const r = el.getBoundingClientRect()
    send({ url: String(win.location.href), selector: selectorOf(el), size: { w: r.width, h: r.height }, styles: stylesOf(el), html: htmlOf(el), text: String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200) })
    box.style.background = 'rgba(245,197,66,.35)'
    setTimeout(() => { box.style.background = 'rgba(245,197,66,.10)' }, 220)
  }, true)
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    on = !on
    if (!on) hide()
    say()
  }, true)

  say()
  const mount = () => { if (!root.isConnected) (doc.body || doc.documentElement).appendChild(root) }
  mount()
  // a page that redraws its body (a framework mounting) keeps the picker
  new win.MutationObserver(mount).observe(doc.documentElement, { childList: true, subtree: false })
  return { selectorOf, stylesOf }
}

if (typeof module === 'object' && module && module.exports) module.exports = { installPicker }

if (typeof process === 'object' && process.type === 'renderer') {
  const { ipcRenderer } = require('electron')
  const lang = ((Array.isArray(process.argv) ? process.argv : []).find(a => String(a).startsWith('--spawn-lang=')) || '').slice('--spawn-lang='.length)
  const start = () => installPicker((pick) => ipcRenderer.send('design:picked', pick), document, window, lang)
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true })
  else start()
}
