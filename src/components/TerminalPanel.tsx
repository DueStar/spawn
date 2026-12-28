/**
 * TerminalPanel — a Claude Code session's terminal (TerminalView) and the
 * 이어하기 picker (ResumePicker). The widget lays them out.
 */

import React, { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import { getTermFont, resetTermFont, stepTermFont, subscribeTermFont, termFontStack } from '../termFont'
import { facePresent, faceStatus, stackFaces, trackTermMetrics } from '../termMetrics'
import { dimMask } from '../chat/promptRow'
import { getSettings, useSettings } from '../settingsStore'
import '@xterm/xterm/css/xterm.css'
import { bridge, onTerminalData, type PastSession, type TerminalInfo } from '../desktop'
import { createReplayGate } from '../terminalReplay'
import { t } from '../i18n'
import { appShortcut, keptFromPty, wheelFontStep } from '../keys'
import { handleClipboardKey } from '../terminalClipboard'
import { fileRefPattern } from '../fileRef'
import { withDates } from '../sameNames'
// spawn-ui (plan 5b): the 이어하기 badges
import { Tag } from '@spawn-ui/react'

const THEME = {
  background: '#101218',
  foreground: '#e6e6e6',
  cursor: '#ffd84a',
  selectionBackground: '#3a4a6a',
  black: '#1a1c22', red: '#ff6b6b', green: '#7bd88f', yellow: '#ffd84a',
  blue: '#6cb6ff', magenta: '#d78bff', cyan: '#5fd7d7', white: '#e6e6e6',
  brightBlack: '#5c6370', brightRed: '#ff8787', brightGreen: '#9ff0a8', brightYellow: '#ffe57a',
  brightBlue: '#8cc8ff', brightMagenta: '#e3a8ff', brightCyan: '#87ffff', brightWhite: '#ffffff',
}

/** `focus`: take the keyboard when shown (not for a question opened beside the terminal in use) */
/** How long a terminal put away keeps its WebGL renderer */
const WEBGL_IDLE_MS = 30_000

/**
 * Measure the cell again and draw the glyphs afresh, after a face finished loading.
 * xterm measures only when fontFamily or fontSize changes, and setting an option to
 * its current value is no change at all: give it a different string for a moment.
 */
function remeasure(x: Terminal) {
  const family = x.options.fontFamily ?? ''
  x.options.fontFamily = `${family} `
  x.options.fontFamily = family
  // Glyphs drawn before the face arrived (Hangul from a stand-in) are cached in the atlas
  x.clearTextureAtlas()
}

/** slot: the split view's pane (src/splitPanes.ts paneStyle) the terminal is drawn in; absent: the whole area */
export const TerminalView: React.FC<{ term: TerminalInfo; active: boolean; focus?: boolean; slot?: { left: string; width: string }; mute?: boolean }> = ({ term, active, focus = true, slot, mute = false }) => {
  // (muted: the session is out on the session board, whose terminal answers it; this one's replies to the
  // program's queries — cursor reports and the like — would reach the session twice)
  const muteRef = useRef(mute)
  muteRef.current = mute
  const hostRef = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const xtermRef = useRef<Terminal | null>(null)
  // Ctrl+F: find in this terminal's output (scrollback included)
  const searchRef = useRef<SearchAddon | null>(null)
  const openSearchRef = useRef<() => void>(() => {})
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ index: number; count: number } | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  openSearchRef.current = () => { setSearching(true); setTimeout(() => searchInput.current?.select(), 0) }
  // 설정 › 앱: scrollback and font, applied to this terminal as soon as they change
  const { scrollback, font } = useSettings().terminal
  const fitNowRef = useRef<() => void>(() => {})
  const refontRef = useRef<() => void>(() => {})
  const webglRef = useRef<WebglAddon | null>(null)

  useEffect(() => {
    if (!bridge || !hostRef.current) return
    const xterm = new Terminal({
      // Monaspace Neon for code by default (설정 can pick another). It has no Hangul, so
      // Korean falls through to Pretendard; the WebGL renderer keeps every glyph on the cell grid
      fontFamily: termFontStack(getSettings().terminal.font),
      fontSize: getTermFont(),
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: getSettings().terminal.scrollback,
      allowProposedApi: true,
      theme: THEME,
      // Claude Code's logo is block/quadrant characters (▐▛███▜▌): drawn by xterm itself, not taken from a font
      customGlyphs: true,
      rescaleOverlappingGlyphs: true,
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    xterm.open(hostRef.current)
    xtermRef.current = xterm
    // Its font and cell size, for the Mac CI's smoke launch to check (src/termMetrics.ts)
    // The last 80 lines as text and their dim marks, read again only after the buffer changed (a write parsed, a
    // resize's reflow): the chat polls them several times a second per pane (the footer, the prompt row's suggestion,
    // a dialog), and an unchanged screen is the common case
    let gen = 0
    const offParsed = xterm.onWriteParsed(() => { gen++ })
    const offResized = xterm.onResize(() => { gen++ })
    let screen: { key: string; text: string; dim: string | null } | null = null
    const screenKey = () => { const b = xterm.buffer.active; return `${gen}:${b.type}:${b.length}:${xterm.cols}` }
    const screenNow = () => {
      const key = screenKey()
      if (screen && screen.key === key) return screen
      const buf = xterm.buffer.active
      const lines: string[] = []
      for (let y = Math.max(0, buf.length - 80); y < buf.length; y++) lines.push(buf.getLine(y)?.translateToString(true) ?? '')
      screen = { key, text: lines.join('\n').trimEnd(), dim: null }
      return screen
    }
    const dimNow = () => {
      const s = screenNow()
      if (s.dim !== null) return s.dim
      // (1.6.2) each line's dim marks beside its text: the chat tells a greyed suggestion from typed text by them
      const buf = xterm.buffer.active
      const marks: string[] = []
      const cell = buf.getNullCell()
      for (let y = Math.max(0, buf.length - 80); y < buf.length; y++) {
        const line = buf.getLine(y)
        const text = line?.translateToString(true) ?? ''
        marks.push(line ? dimMask({ length: line.length, getCell: (x) => line.getCell(x, cell) }, text.length) : '')
      }
      // (one mark per character of the joined lines, so cut where `text` was trimmed: the two stay the same shape)
      s.dim = marks.join('\n').slice(0, s.text.length)
      return s.dim
    }
    // Its font and cell size, for the Mac CI's smoke launch to check (src/termMetrics.ts). Each part is read only when
    // asked for: the faces measure text on a canvas, which only the smoke launch wants
    const offMetrics = trackTermMetrics(term.id, () => {
      const dims = (xterm as unknown as { _core?: { _renderService?: { dimensions?: { css?: { cell?: { width?: number; height?: number } } } } } })._core?._renderService?.dimensions?.css?.cell
      const fontFamily = String(xterm.options.fontFamily ?? '')
      const fontSize = Number(xterm.options.fontSize)
      return {
        id: term.id, fontFamily, fontSize,
        cellWidth: dims?.width ?? null, cellHeight: dims?.height ?? null,
        cols: xterm.cols, rows: xterm.rows,
        get faces() { return stackFaces(fontFamily).map(face => ({ face, check: document.fonts.check(`${fontSize}px "${face}"`), present: facePresent(face), status: faceStatus(face) })) },
        get text() { return screenNow().text },
        get dim() { return dimNow() },
      }
    })
    fitRef.current = fit
    // Links open with Ctrl+click, as in Windows Terminal (a plain click selects text)
    xterm.loadAddon(new WebLinksAddon((event, uri) => {
      if (event.ctrlKey || event.metaKey) bridge!.terminals.openUrl(uri)
    }))
    // Find (Ctrl+F): matches marked in the app's yellow, the current one solid
    const search = new SearchAddon()
    xterm.loadAddon(search)
    searchRef.current = search
    const offResults = search.onDidChangeResults(({ resultIndex, resultCount }) => setFound({ index: resultIndex, count: resultCount }))
    // A file path in the output (src/app.ts:42:7, C:\x\y.py:3; /Users/me/a.ts and ~/a.ts on
    // macOS: src/fileRef.ts) opens in the code editor at that
    // line with Ctrl+click, as a link does
    const offPaths = xterm.registerLinkProvider({
      provideLinks(y, callback) {
        const line = xterm.buffer.active.getLine(y - 1)
        if (!line) return callback(undefined)
        // The text with each character's cell (a wide character such as Hangul takes two cells)
        let text = ''
        const cellOf: number[] = []
        for (let x = 0; x < line.length; x++) {
          const ch = line.getCell(x)?.getChars() ?? ''
          if (!ch) { if (line.getCell(x)?.getWidth() === 0) continue; text += ' '; cellOf.push(x); continue }
          for (const c of ch) { text += c; cellOf.push(x) }
        }
        const links: { range: { start: { x: number; y: number }; end: { x: number; y: number } }; text: string; activate: (e: MouseEvent) => void; decorations: { underline: boolean; pointerCursor: boolean } }[] = []
        for (const m of text.matchAll(fileRefPattern())) {
          const at = m.index ?? 0
          const ref = m[0]
          const start = cellOf[at], end = cellOf[at + ref.length - 1]
          if (start === undefined || end === undefined) continue
          links.push({
            range: { start: { x: start + 1, y }, end: { x: end + 1, y } },
            text: ref,
            decorations: { underline: true, pointerCursor: true },
            activate: (e) => { if (e.ctrlKey || e.metaKey) void bridge!.terminals.openPath(term.id, m[1], Number(m[2] || 0), Number(m[3] || 0)) },
          })
        }
        callback(links.length ? links : undefined)
      },
    })
    // Files dropped on the terminal arrive as their paths, quoted when they have spaces
    // (Claude Code attaches a dropped image by its path)
    const host = hostRef.current
    const onDragOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      const paths = files.map(f => bridge!.terminals.pathForFile(f)).filter(Boolean).map(p => (/\s/.test(p) ? `"${p}"` : p))
      if (paths.length) { xterm.paste(paths.join(' ') + ' '); xterm.focus() }
    }
    host.addEventListener('dragover', onDragOver)
    host.addEventListener('drop', onDrop)
    // Ctrl+wheel (⌘+wheel or a trackpad pinch on macOS): bigger or smaller text, in every
    // terminal at once (src/keys.ts)
    let lastPinchAt = 0
    const onWheel = (e: WheelEvent) => {
      const size = wheelFontStep(e, Date.now(), lastPinchAt)
      if (!size) return
      e.preventDefault()
      lastPinchAt = size.pinchAt
      if (size.step) stepTermFont(size.step)
    }
    host.addEventListener('wheel', onWheel, { passive: false })

    let disposed = false
    // The output so far, then live, each piece once (src/terminalReplay.ts)
    const gate = createReplayGate((data) => xterm.write(data))
    // (no reply at all — the main process refused the sender — counts as an empty replay)
    bridge.terminals.buffer(term.id).then((r) => { if (!disposed) gate.replay(r?.data ?? '', r?.seq ?? 0) }, () => { if (!disposed) gate.fail() })
    const offData = onTerminalData(term.id, (data, seq) => gate.live(data, seq))
    const input = xterm.onData((data) => { if (!muteRef.current) bridge!.terminals.write(term.id, data) })
    // When a Shift/Ctrl+Enter that ended an IME composition queued its newline
    let imeEnterAt = 0
    // Ctrl+V pastes, Ctrl+C copies when there is a selection (else it is ^C for Claude);
    // ⌘V / ⌘C on macOS, where Ctrl+C is always ^C
    xterm.attachCustomKeyEventHandler((e) => {
      // Shift+Enter / Ctrl+Enter: a new line in the prompt instead of sending it (Claude Code
      // reads ESC+CR as a newline). Blocked on every event type: stopping keydown alone left
      // the keypress, which xterm turned into a plain Enter, and the prompt was sent.
      // While Korean (or any IME) text is being composed, the last syllable is only committed
      // after this key: send the newline once xterm has sent that syllable, or it lands on the
      // new line
      // (mid-composition the browser may report the key as 'Process' (229): its code still says Enter)
      const isEnter = e.key === 'Enter' || (e.keyCode === 229 && (e.code === 'Enter' || e.code === 'NumpadEnter'))
      if (isEnter && (e.shiftKey || e.ctrlKey) && !e.altKey && !e.metaKey) {
        if (e.type === 'keydown') {
          const newline = () => bridge!.terminals.write(term.id, '\x1b\r')
          const ta = xterm.textarea
          if ((e.isComposing || e.keyCode === 229) && ta) {
            imeEnterAt = Date.now()
            let sent = false
            const once = () => { if (!sent) { sent = true; newline() } }
            // xterm reads the committed text in a setTimeout(0) after compositionend: queue behind it
            ta.addEventListener('compositionend', () => setTimeout(once, 10), { once: true })
            setTimeout(once, 300) // no compositionend after all
          } else if (Date.now() - imeEnterAt < 150) {
            // The Korean IME passes the Enter on after committing the syllable: a second keydown
            // for the same press, no longer composing. Its newline is already queued above
            imeEnterAt = 0
          } else {
            // A syllable whose composition just ended is sent by xterm on a zero timeout:
            // a beat later, so the newline comes after it
            setTimeout(newline, 15)
          }
        }
        return false
      }
      if (e.type !== 'keydown') return true
      // The app's keys (src/keys.ts; ⌘ instead of Ctrl on macOS)
      switch (appShortcut(e)) {
        // Ctrl+1–5 switch the app's views (터미널/도감/박스/기록/랭킹): not for the terminal.
        // The app's session keys, as in a terminal app: Ctrl+Tab / Ctrl+Shift+Tab next and previous
        // session, Ctrl+Shift+T a new one, Ctrl+Shift+W close (Ctrl+T and Ctrl+W stay Claude Code's)
        case 'view1': case 'view2': case 'view3': case 'view4': case 'view5':
        case 'prevTab': case 'nextTab': case 'newTab': case 'closeTab':
        // Ctrl+Shift+H (⌘⇧H): 업무 모드 on and off (the app's, src/workMode.ts), never the session's
        case 'workMode':
        // Ctrl+Shift+K / J (⌘K / ⌘J): the quick jump (Widget), never the session's
        case 'quickJump': case 'nextWaiting':
        // Ctrl+Shift+L (⌘⇧L): 만든 것 서랍 (Widget)
        case 'made':
          return false
        // Ctrl+F: find in the output
        case 'find': openSearchRef.current(); return false
        // Ctrl+= / Ctrl+- / Ctrl+0: text size
        case 'fontUp': stepTermFont(1); return false
        case 'fontDown': stepTermFont(-1); return false
        case 'fontReset': resetTermFont(); return false
      }
      // Ctrl+V: text is pasted here, once (the browser's own paste is stopped); anything else
      // (a screenshot) goes to Claude Code as the key itself, and Claude Code reads the image
      // from the clipboard. Ctrl+C copies a selection (src/terminalClipboard.ts)
      if (handleClipboardKey(e, {
        hasSelection: () => xterm.hasSelection(),
        getSelection: () => xterm.getSelection(),
        clearSelection: () => xterm.clearSelection(),
        readText: () => navigator.clipboard.readText(),
        writeText: (text) => navigator.clipboard.writeText(text),
        paste: (text) => xterm.paste(text),
        send: (data) => bridge!.terminals.write(term.id, data),
      })) return false
      // ⌘ keys on macOS are the app's and the menu's, never the session's
      if (keptFromPty(e)) return false
      return true
    })

    // Only a terminal the user can see sets the session's size (the widget's question
    // card and the window's terminal card take turns), or Claude Code draws for the
    // wrong width
    //
    // While the window is being dragged wider or narrower the box changes size on
    // every frame. Fitting then wiped the terminal every frame: a new column count
    // clears xterm's canvas at once (FitAddon -> renderService.clear, the WebGL canvas
    // resized) and the redraw only comes a frame later, so each frame shown had an empty
    // terminal (blank while resized side by side, flicker on a slow drag; 1.3.37 only
    // spaced the fits out). Now the terminal keeps its size during the drag (the box
    // clips it) and fits once, with the session told the new size, after the drag rests.
    // Each size Claude Code receives also makes it redraw its whole screen.
    let sizeTimer: ReturnType<typeof setTimeout> | null = null
    let sentSize = ''
    const sendSize = () => {
      sizeTimer = null
      const size = `${xterm.cols}x${xterm.rows}`
      if (size === sentSize || document.visibilityState !== 'visible') return
      sentSize = size
      bridge!.terminals.resize(term.id, xterm.cols, xterm.rows)
    }
    const doFit = (settle = false) => {
      if (!hostRef.current || hostRef.current.offsetWidth === 0 || document.visibilityState !== 'visible') return
      try {
        fit.fit()
        if (sizeTimer) { clearTimeout(sizeTimer); sizeTimer = null }
        if (settle) sendSize()
        else { sentSize = ''; sendSize() }
      } catch {}
    }
    fitNowRef.current = () => doFit()
    const FIT_REST_MS = 120
    let fitTimer: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (fitTimer) clearTimeout(fitTimer)
      fitTimer = setTimeout(() => { fitTimer = null; if (!disposed) doFit(true) }, FIT_REST_MS)
    })
    ro.observe(hostRef.current)
    doFit()
    // The cell size is measured with whatever font is ready: the app's page waits
    // for the bundled faces before it opens a terminal (src/fontsReady.ts), and
    // should a face still arrive later, measure again and redraw the glyphs, or the
    // last rows (Claude Code's status line) fall below the bottom edge
    const refont = () => { if (disposed) return; remeasure(xterm); doFit() }
    refontRef.current = refont
    const fitNow = () => doFit()
    document.fonts.load("13px 'Monaspace Neon Var'").then(refont, () => {})
    // The shared text size changed: apply it and fit again
    const offFont = subscribeTermFont(() => { xterm.options.fontSize = getTermFont(); doFit() })
    document.fonts.addEventListener('loadingdone', refont)
    document.addEventListener('visibilitychange', fitNow)
    window.addEventListener('focus', fitNow)

    return () => {
      disposed = true
      fitNowRef.current = () => {}
      refontRef.current = () => {}
      host.removeEventListener('dragover', onDragOver)
      host.removeEventListener('drop', onDrop)
      host.removeEventListener('wheel', onWheel)
      offResults.dispose()
      offPaths.dispose()
      offMetrics()
      offParsed.dispose()
      offResized.dispose()
      offFont()
      document.fonts.removeEventListener('loadingdone', refont)
      document.removeEventListener('visibilitychange', fitNow)
      window.removeEventListener('focus', fitNow)
      ro.disconnect()
      if (fitTimer) clearTimeout(fitTimer)
      if (sizeTimer) clearTimeout(sizeTimer)
      offData()
      input.dispose()
      webglRef.current = null // disposed with xterm
      xterm.dispose()
    }
  }, [term.id])

  // The WebGL renderer only for the terminal on screen: every open terminal holding a GL
  // context (and its own glyph atlas) for hours came close to Chromium's ~16-context cap. A
  // terminal put away keeps it WEBGL_IDLE_MS (switching back is instant), then draws with the
  // DOM renderer until it is shown again.
  useEffect(() => {
    const x = xtermRef.current
    if (!x) return
    if (active) {
      if (!webglRef.current) {
        try {
          const webgl = new WebglAddon()
          webgl.onContextLoss(() => { webgl.dispose(); if (webglRef.current === webgl) webglRef.current = null })
          x.loadAddon(webgl)
          webglRef.current = webgl
        } catch { /* no WebGL: the DOM renderer still works */ }
      }
      return
    }
    if (!webglRef.current) return
    const timer = setTimeout(() => { webglRef.current?.dispose(); webglRef.current = null }, WEBGL_IDLE_MS)
    return () => clearTimeout(timer)
  }, [active, term.id])

  // A new scrollback or font from 설정: xterm takes both live. A new font changes the cell
  // size, so fit again, and once more when the font has loaded (a font in use for the first time)
  useEffect(() => {
    const x = xtermRef.current
    if (!x) return
    if (x.options.scrollback !== scrollback) x.options.scrollback = scrollback
    const stack = termFontStack(font)
    if (x.options.fontFamily === stack) return
    x.options.fontFamily = stack
    fitNowRef.current()
    let gone = false
    document.fonts.load(`13px ${stack.split(',')[0]}`).then(() => { if (!gone) refontRef.current() }, () => {})
    return () => { gone = true }
  }, [scrollback, font])

  useEffect(() => {
    if (!active) return
    const id = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit()
        const x = xtermRef.current
        if (x && document.visibilityState === 'visible') { bridge?.terminals.resize(term.id, x.cols, x.rows); if (focus) x.focus() }
      } catch {}
    })
    return () => cancelAnimationFrame(id)
  }, [active, term.id])

  const find = (back = false) => {
    const s = searchRef.current
    if (!s || !query) return
    const opts = { decorations: SEARCH_MARKS, incremental: false }
    if (back) s.findPrevious(query, opts); else s.findNext(query, opts)
  }
  const closeSearch = () => {
    setSearching(false)
    setFound(null)
    searchRef.current?.clearDecorations()
    xtermRef.current?.clearSelection()
    xtermRef.current?.focus()
  }

  return (
    <div className="term-wrap" style={{ display: active ? 'contents' : 'none' }}>
      <div className="term-view" data-terminal={term.id} ref={hostRef} style={slot ? { left: `calc(${slot.left} + 12px)`, width: `calc(${slot.width} - 16px)`, right: 'auto' } : undefined} />
      {searching && (
        <div className="term-search" role="search">
          <input
            ref={searchInput}
            value={query}
            placeholder={t('터미널에서 찾기')}
            aria-label={t('터미널에서 찾기')}
            onChange={e => {
              const q = e.target.value
              setQuery(q)
              if (!q) { searchRef.current?.clearDecorations(); setFound(null); return }
              searchRef.current?.findNext(q, { decorations: SEARCH_MARKS, incremental: true })
            }}
            onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); closeSearch() }
              else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); find(e.shiftKey) }
            }}
          />
          <span className="term-search-count">{query && found ? (found.count ? `${found.index + 1}/${found.count}` : t('없음')) : ''}</span>
          <button onClick={() => find(true)} title={t('이전 (Shift+Enter)')} aria-label={t('이전')}>↑</button>
          <button onClick={() => find(false)} title={t('다음 (Enter)')} aria-label={t('다음')}>↓</button>
          <button onClick={closeSearch} title={t('닫기 (Esc)')} aria-label={t('닫기')}>×</button>
        </div>
      )}
    </div>
  )
}

/** Find's marks: matches in a dim yellow, the current one in the app's yellow */
const SEARCH_MARKS = {
  matchBackground: '#4a3f14', matchBorder: '#4a3f14', matchOverviewRuler: '#a8892b',
  activeMatchBackground: '#f2c94c', activeMatchBorder: '#f2c94c', activeMatchColorOverviewRuler: '#f2c94c',
}

function ago(ms: number): string {
  const m = Math.round((Date.now() - ms) / 60000)
  if (m < 1) return t('방금')
  if (m < 60) return t('{n}분 전', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('{n}시간 전', { n: h })
  return t('{n}일 전', { n: Math.round(h / 24) })
}

/** The "이어하기" picker: recent sessions from every folder. */
export const ResumePicker: React.FC<{
  onPick: (s: PastSession) => void
  onClose: () => void
  openIds: Set<string>
  /** The Pokémon that worked a session, if the game remembers one */
  monFor?: (sessionId: string) => { src: string; name: string } | null
}> = ({ onPick, onClose, openIds, monFor }) => {
  const [items, setItems] = useState<PastSession[] | null>(null)
  const [warn, setWarn] = useState<PastSession | null>(null)
  // deleting: the row asks once; a deleted one can be put back from the bar under the list
  const [asking, setAsking] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<PastSession | null>(null)
  const [trashNote, setTrashNote] = useState<string | null>(null)
  // the conversations a /clear left behind, folded under 이전 대화 n개 (they read like the one after them)
  const [showOld, setShowOld] = useState(false)
  // a row being deleted while its just-closed Claude Code ends (main waits for it, up to 30 s)
  const [waiting, setWaiting] = useState<string | null>(null)
  const remove = async (it: PastSession) => {
    setAsking(null)
    if (it.closing) { setWaiting(it.id); setDeleted(null); setTrashNote(t('방금 닫은 세션이 끝나는 중이에요. 끝나면 지울게요…')) }
    const r = await bridge?.terminals.trash(it.id).catch(() => null)
    setWaiting(null)
    if (r && r.ok) { setItems(cur => (cur ?? []).filter(x => x.id !== it.id)); setDeleted(it); setTrashNote(null) }
    else setTrashNote(r && !r.ok && (r.reason === 'running' || r.reason === 'open') ? t('실행 중인 세션은 지울 수 없어요') : t('지우지 못했어요'))
  }
  // 실행 중 / 닫는 중 go by themselves: while a row has one, its state is asked again every 2.5 s
  const watched = (items ?? []).filter(x => x.running || x.closing).map(x => x.id).join(',')
  useEffect(() => {
    const b = bridge
    if (!b || !watched) return
    let live = true
    const timer = setInterval(() => {
      b.terminals.states(watched.split(',')).then(states => {
        if (!live) return
        const by = new Map(states.map(s => [s.id, s]))
        setItems(cur => cur && cur.map(x => {
          const s = by.get(x.id)
          return s && (s.running !== x.running || !!s.closing !== !!x.closing || !!s.open !== !!x.open) ? { ...x, running: s.running, closing: s.closing, open: s.open } : x
        }))
      }).catch(() => {})
    }, 2500)
    return () => { live = false; clearInterval(timer) }
  }, [watched])
  const undo = async () => {
    const it = deleted
    if (!it) return
    const r = await bridge?.terminals.restore(it.id).catch(() => null)
    if (r?.ok) { setDeleted(null); bridge?.terminals.history().then(setItems).catch(() => {}) }
    else setTrashNote(t('되돌리지 못했어요'))
  }
  useEffect(() => { bridge?.terminals.history().then(setItems).catch(() => setItems([])) }, [])
  return (
    <div className="resume-backdrop" onClick={onClose}>
      <div className="resume-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label={t('세션 이어하기')}>
        <div className="resume-head">
          <span>{t('세션 이어하기')}</span>
          <button onClick={onClose} aria-label={t('닫기')}>×</button>
        </div>
        {warn ? (
          <div className="resume-warn">
            <p><b>{warn.title}</b></p>
            <p>{t('이 세션은 지금 다른 터미널에서 실행 중이에요. 같은 세션을 두 곳에서 동시에 쓰면 대화가 꼬일 수 있어요.')}</p>
            <p>{t('먼저 그쪽 Claude를 종료({exit})한 뒤 여는 걸 추천해요.').split('{exit}').flatMap((s, i) => i ? [<code key={i}>/exit</code>, s] : [s])}</p>
            <div className="resume-warn-actions">
              <button onClick={() => setWarn(null)}>{t('돌아가기')}</button>
              <button className="danger" onClick={() => onPick(warn)}>{t('그래도 열기')}</button>
            </div>
          </div>
        ) : (
          <div className="resume-list">
            {items === null && <div className="resume-empty">{t('불러오는 중…')}</div>}
            {items?.length === 0 && <div className="resume-empty">{t('이어할 세션이 없어요.')}</div>}
            {items && (() => {
              const recent = items.filter(x => !x.superseded)
              const old = items.filter(x => x.superseded)
              // two that share a name (two tabs /rename'd alike, a /clear's twin shown): the day, then the time, tells them apart
              const recentLabels = withDates(recent.map(x => x.title), recent.map(x => x.updatedAt))
              const allLabels = withDates([...recent, ...old].map(x => x.title), [...recent, ...old].map(x => x.updatedAt))
              const label = new Map<string, string>()
              recent.forEach((x, i) => label.set(x.id, recentLabels[i] ?? x.title))
              old.forEach((x, i) => label.set(x.id, allLabels[recent.length + i] ?? x.title))
              const rows = [...recent, ...(showOld ? old : [])].map(x => row(x, label.get(x.id) ?? x.title))
              if (old.length) rows.splice(recent.length, 0, (
                <button key="old-toggle" className="resume-old-toggle" aria-expanded={showOld} onClick={() => setShowOld(v => !v)}>
                  {showOld ? t('이전 대화 접기') : t('이전 대화 {n}개', { n: old.length })}
                </button>
              ))
              return rows
            })()}
          </div>
        )}
        {(deleted || trashNote) && (
          <div className="resume-undo" role="status">
            <span>{trashNote ?? t('삭제했어요 · {title}', { title: deleted!.title })}</span>
            {deleted && !trashNote && <button onClick={() => { void undo() }}>{t('되돌리기')}</button>}
          </div>
        )}
      </div>
    </div>
  )

  function row(it: PastSession, title: string) {
    const open = openIds.has(it.id) || !!it.open
    if (asking === it.id) return (
      <div key={it.id} className="resume-item resume-ask" role="group">
        <span className="resume-title">{t('기록까지 삭제할까요?')} <b>{title}</b></span>
        <span className="resume-meta">{t('휴지통에 7일 동안 있다가 지워져요')}</span>
        <span className="resume-ask-acts">
          <button className="danger" onClick={() => { void remove(it) }}>{t('삭제')}</button>
          <button onClick={() => setAsking(null)}>{t('취소')}</button>
        </span>
      </div>
    )
    return (
      <div key={it.id} className={`resume-row${it.superseded ? ' old' : ''}`}>
      <button
        className={`resume-item${it.running ? ' running' : ''}`}
        disabled={open || waiting === it.id}
        onClick={() => (it.running ? setWarn(it) : onPick(it))}
        title={it.cwd}
      >
        <span className="resume-title">
          {(() => { const m = monFor?.(it.id); return m ? <img className="resume-mon" src={m.src} alt={m.name} title={m.name} /> : null })()}
          {title}
        </span>
        <span className="resume-meta">
          <span className="resume-project">{it.project}</span>
          <span>{ago(it.updatedAt)}</span>
          {it.superseded && <Tag tone="badge" whole title={t('/clear 하기 전의 대화예요. 그 뒤 대화가 같은 이름으로 이어져요')}>{t('/clear 전')}</Tag>}
          {open ? <Tag tone="badge" whole title="">{t('앱에서 열림')}</Tag>
            : it.closing ? <Tag tone="badge" whole title="">{t('닫는 중')}</Tag>
            : it.running && <Tag tone="run" whole title="">{t('실행 중')}</Tag>}
        </span>
      </button>
      {!open && !it.running && waiting !== it.id && (
        <button className="resume-trash" onClick={() => setAsking(it.id)} title={t('기록까지 삭제')} aria-label={`${t('기록까지 삭제')}: ${title}`}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 9h6.6l.7-9M6.8 7v4.5M9.2 7v4.5" /></svg>
        </button>
      )}
      </div>
    )
  }
}
