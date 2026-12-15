/**
 * The session board's page (?deck; electron/deck.cjs builds its window): the sessions dragged out of the main
 * window, as tiles on a grid (src/deck/layout.ts). Each tile is the session as the main window shows it, a little
 * reduced: a slim header (picture, name, status, 채팅 / 터미널, 메인 창으로), its chat with the composer or its terminal.
 * Its header held and let go over the main window sends it back. The main page tells this one what each tile shows
 * (deck:tiles: name, picture, status, the chat's who, the composer's control); terminals and chats come as they
 * come to the main window (main.cjs sends to both).
 */
import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@spawn-ui/react/styles.css'
import '../styles/tokens.css'
import '../styles/terminal.css'
import '../styles/widget.css'
import '../styles/widget-expanded.css'
import '../styles/deck.css'
import { t } from '../i18n'
import { bridge, useTerminals, type BoardLayout, type BoardState, type BoardTile, type TerminalInfo } from '../desktop'
import { trackPointerDrag } from '../pointerDrag'
import { useSettings, useWorkMode } from '../settingsStore'
import { AccountSwitch } from '../components/AccountSwitch'
import { SessionHeader } from '../components/SessionHeader'
import { ChatBoundary } from '../components/ChatBoundary'
import { CloseIcon, MinimizeIcon, TerminalIcon } from '../components/Icons'
import type { ComposerHandle } from '../components/chat/Composer'
import { deckGrid } from './layout'
import { screenPoint } from './deckClient'
// (the text size class on <html>, as the main page has it)
import '../textSize'

const TerminalView = lazy(() => import('../components/TerminalPanel').then(m => ({ default: m.TerminalView })))
const ChatView = lazy(() => import('../components/ChatView'))
const Composer = lazy(() => import('../components/chat/Composer'))

const LAYOUT_WORDS: { l: BoardLayout; label: string; title: string }[] = [
  { l: 'auto', label: '자동', title: '세션 수와 창 모양에 맞춰 나눠요' },
  { l: '1', label: '1×n', title: '한 줄로 세워요' },
  { l: '2', label: '2×n', title: '두 줄로 나눠요' },
  { l: '3', label: '3×n', title: '세 줄로 나눠요' },
]

const ChatGlyph = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z" /></svg>
)
const BackGlyph = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4 2.5 7.5 6 11" /><path d="M2.5 7.5h7a4 4 0 0 1 4 4v1" /></svg>
)

const Tile: React.FC<{ term: TerminalInfo; fact: BoardTile | undefined; workMode: boolean }> = ({ term, fact, workMode }) => {
  const [mode, setMode] = useState<'chat' | 'terminal'>(fact?.mode ?? 'chat')
  // (the main page said once what it showed; afterwards this tile's own switch)
  const told = useRef(!!fact)
  useEffect(() => { if (fact && !told.current) { told.current = true; setMode(fact.mode) } }, [fact])
  const chatOk = !!fact?.chatOk
  const chat = mode === 'chat' && chatOk
  const readOnly = (term.tool ?? 'claude') !== 'claude'
  const composer = useRef<ComposerHandle>(null)
  const [renaming, setRenaming] = useState(false)
  const [closing, setClosing] = useState(false)
  const confirmClose = useSettings().session.confirmClose
  const toTerminal = () => setMode('terminal')
  const back = () => bridge?.deck?.remove(term.id)
  const who = fact?.who ?? { picture: 'glyph' as const, name: fact?.name ?? '' }
  const onHeadDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest('button, input, textarea, .sp-session-header__name')) return
    const el = e.currentTarget, pid = e.pointerId
    el.classList.remove('lifted')
    trackPointerDrag(e, {
      onStart: () => { try { el.setPointerCapture(pid) } catch { /* gone */ } el.classList.add('lifted') },
      onMove: () => {},
      // let go over the main window: back there (main.cjs decides by the screen point)
      onDrop: p => { el.classList.remove('lifted'); const s = screenPoint(p); void bridge?.deck?.dropped(term.id, s.x, s.y) },
      onCancel: () => el.classList.remove('lifted'),
    })
  }
  return (
    <section className={`deck-tile mood-${fact?.state ?? 'idle'}`} data-terminal={term.id} aria-label={fact?.name ?? t('새 세션')}>
      {/* the main window's header (SessionHeader): name (double-click renames, through the main window), branch,
          project, the account (read only), 채팅 / 터미널, ↩ and ×; held anywhere else it drags the tile */}
      <header className="deck-tile-head" onPointerDown={onHeadDown} title={t('끌어서 메인 창에 놓으면 돌아가요')}>
        <SessionHeader
          parts={{ picture: fact?.picture ?? (who.picture === 'pokemon' ? 'pokemon' : 'glyph'), name: fact?.name ?? null, branch: fact?.branch ?? null, project: fact?.project ?? '' }}
          sprite={fact?.sprite ?? ''}
          renaming={renaming}
          renameValue={fact?.ownName}
          onRenameStart={() => setRenaming(true)}
          onRenameCommit={v => { if (!renaming) return; setRenaming(false); if (v.trim() !== (fact?.ownName ?? '')) void bridge?.deck?.rename(term.id, v.trim()) }}
          onRenameCancel={() => setRenaming(false)}
          closing={closing}
          onClose={() => { if (confirmClose && !closing) { setClosing(true); return } setClosing(false); bridge?.terminals.close(term.id) }}
          onCloseCancel={() => setClosing(false)}
          lens={chatOk ? { mode: chat ? 'chat' : 'terminal', enabled: true, reason: null, onMode: setMode } : undefined}
          account={<>
            {fact && <span className={`w-pill mood-${fact.state}`}><i className="w-pill-dot" /><span className="w-pill-text">{fact.stateLabel}</span></span>}
            {/* the account: switched here as in the main window (the session reads its conversation again) */}
            {fact?.accountId && fact.accounts?.length
              ? <AccountSwitch accounts={fact.accounts} current={fact.accountId} cost={fact.reloadCost ?? null} busy={!!fact.switchBusy}
                onSwitch={(id: string) => { void bridge?.terminals.switchAccount(term.id, id) }} />
              : fact?.account && <span className="w-acsw-chip" title={t('{name} 계정으로 열린 세션', { name: fact.account })}>{fact.account}</span>}
            <button type="button" className="deck-icon" onClick={back} title={t('메인 창으로')} aria-label={t('메인 창으로')}><BackGlyph /></button>
          </>}
        />
      </header>
      <div className="deck-tile-body">
        <Suspense fallback={null}>
          {/* the terminal stays under the chat (its screen is what the chat reads); sized to the tile */}
          <TerminalView term={term} active focus={!chat} />
        </Suspense>
        {chat && (
          <div className="w-chat-pane deck-chat">
            <ChatBoundary key={term.id} onTerminal={toTerminal}>
              <Suspense fallback={null}>
                <ChatView
                  term={term}
                  who={who}
                  project={fact?.project ?? ''}
                  branch={fact?.branch ?? null}
                  onTerminal={toTerminal}
                  onStop={readOnly ? undefined : () => composer.current?.stop()}
                  workMode={workMode}
                  footer={readOnly || !fact ? undefined : <Suspense fallback={null}><Composer term={term} who={who} onTerminal={toTerminal} control={fact.control} focusRef={composer} /></Suspense>}
                />
              </Suspense>
            </ChatBoundary>
          </div>
        )}
      </div>
    </section>
  )
}

export const DeckApp: React.FC = () => {
  const [st, setSt] = useState<BoardState>({ ids: [], layout: 'auto' })
  const [tiles, setTiles] = useState<Record<string, BoardTile>>({})
  const terms = useTerminals()
  const workMode = useWorkMode()
  useEffect(() => {
    const d = bridge?.deck
    if (!d) return
    void d.get().then(s => { setSt({ ids: s.ids, layout: s.layout }); setTiles(s.tiles ?? {}) }).catch(() => {})
    const a = d.onState(setSt)
    const b = d.onTiles(setTiles)
    return () => { a(); b() }
  }, [])
  const grid = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 420, h: 520 })
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const shown = st.ids.map(id => terms.find(x => x.id === id)).filter((x): x is TerminalInfo => !!x)
  const { cols, rows } = deckGrid(shown.length, st.layout, box.w, box.h)
  return (
    <div className="deck">
      <div className="deck-bar">
        <span className="deck-title">{t('세션 보드')}</span>
        <span className="deck-count">{shown.length}</span>
        <span className="deck-grow" />
        <span className="deck-layouts" role="group" aria-label={t('배치')}>
          {LAYOUT_WORDS.map(w => (
            <button key={w.l} type="button" className={st.layout === w.l ? 'on' : undefined} aria-pressed={st.layout === w.l} title={t(w.title)} onClick={() => bridge?.deck?.layout(w.l)}>{w.l === 'auto' ? t(w.label) : w.label}</button>
          ))}
        </span>
        <button type="button" className="deck-icon" onClick={() => bridge?.deck?.minimize()} title={t('최소화')} aria-label={t('최소화')}><MinimizeIcon size={13} /></button>
        <button type="button" className="deck-icon" onClick={() => bridge?.deck?.close()} title={t('보드 닫기: 세션은 모두 메인 창으로 돌아가요')} aria-label={t('보드 닫기')}><CloseIcon size={13} /></button>
      </div>
      <div className="deck-grid" ref={grid} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.max(1, rows)}, minmax(200px, 1fr))` }}>
        {shown.map(term => <Tile key={term.id} term={term} fact={tiles[term.id]} workMode={workMode} />)}
        {!shown.length && <p className="deck-empty">{t('메인 창에서 세션 제목 줄을 끌어 창 밖에 놓으면 여기에 떠요')}</p>}
      </div>
    </div>
  )
}

export default DeckApp
