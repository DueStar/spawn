/**
 * Widget — the app. A transparent, always-on-top window with a bento of cards
 * (usage limits, launcher, Pokédex, the sessions, and a box to hand a
 * Pokémon its next instruction). As a window or full screen the same page grows
 * a terminal card beside it: one tab per Pokémon, the real Claude Code session,
 * and the Pokédex, box and log views.
 */

import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
// tokens.css before every other stylesheet: the design values they read
// spawn-ui's components first, so where both style the same thing spawn's own CSS below comes last (plan 5a)
import '@spawn-ui/react/styles.css'
// spawn-ui (plan 5b): the session row's HP bar
import { Account, AppHeader, DragCard, Launcher, ListHead, PaneHead, Rail, RailButton, SessionPicture, SessionRow, TopBar, UpdateButton, UsageBars } from '@spawn-ui/react'
import './styles/tokens.css'
// terminal.css next: widget-expanded.css restyles the resume picker's frame
import './styles/terminal.css'
import './styles/widget.css'
import './styles/widget-expanded.css'
import './styles/pokedex.css'
import './styles/shop.css'
import { useAgentSocket } from './hooks/useAgentSocket'
import { serverWsUrl } from './serverUrl'
import { dispatchMeters, useMeters, formatClockTime, formatResetDay, formatResetFull, limitNow, type SessionStatus, type CodexWindow } from './meters'
import { rowKeyAction, rowLabel, rowTooltip, sessionHeaderParts, setListMode, shellLabel, useListMode } from './sessionList'
import { sessionTools, shownCodexLimits } from './features'
import { bridge, useTerminals, type PastSession, type TerminalInfo, type WidgetMode, type UpdateState } from './desktop'
import { AccountLimits, Limit, usageOpener } from './components/AccountLimits'
import { UsageModal } from './components/UsageModal'
import { ProcessPanel } from './components/ProcessPanel'
import { chatSend, moveFolder, sendNote } from './chat/folder'
import { FolderMenu } from './components/FolderMenu'
import { memText, memUse } from './procs'
import { madeTakes, readMadeOpen, readMadeWidth, writeMadeOpen, writeMadeWidth } from './made'
import { MadeDrawer } from './components/MadeDrawer'
import { outsideWindow, pushTiles, sendOut as sendToDeck, useDeck } from './deck/deckClient'
import type { BoardTile } from './desktop'
import { AccountSwitch } from './components/AccountSwitch'
import { accountAct, accountLabel, limitsFor, reloadCost, useAccounts } from './accounts'
import { castAt, castLook, castSession, sessionArt, sessionName, sessionSprite, useTheme, spriteUrl, iconUrl, pokemonById } from './theme'
import { isHardNeedsYou } from './mainState'
import { cloudErrorText, dispatchCloud, useCloud } from './cloudStore'
import { dispatchPokedex, usePokedex, useViewed, levelOf, restingUids as restingOf, type Mon } from './pokedexStore'
import PatchNotes, { PatchNotesHistory } from './components/PatchNotes'
import BrandMenu from './components/BrandMenu'
import SettingsView, { type Section as SettingsSection } from './components/SettingsView'
import FeedbackPin from './components/FeedbackPin'
import { changeSettings, useSettings, useWorkMode } from './settingsStore'
import { restorePicks } from './resting'
import { useRecentMons } from './battleWatch'
import { autoPartner, hideTitleKey, sessionLabel, sessionRowParts, shouldToast, viewIn, visibleViews, VIEWS, type View } from './workMode'
import { SwapPicker, ThrowPicker } from './components/PartyPickers'
import { LensSwitch, SessionHeader } from './components/SessionHeader'
import RemoteChip from './components/RemoteChip'
import { DexRecent } from './components/DexRecent'
import { clampSideWidth, readSideWidth, sideMin, SIDE_DEFAULT, SIDE_MAX, writeSideWidth } from './sideWidth'
import { autoFold, canOpen, changesWidthFor, clampChangesWidth, CH_MAX, RAIL_W, readChangesWidth, readOpen, writeChangesWidth, writeOpen } from './changesWidth'
import { modeFromUrl, readCarry, writeCarry } from './carry'
import { askChatFocus, chatWho, type ChatWho, effectiveMode, forgetChatTerminal, lensAvailability, readLensAll, writeLensAll, type LensMode } from './chat/lensMode'
import { closeTab, MAX_TABS, openTab, pruneTabs, showIn } from './sessionTabs'
import { addSpot, dropSpot, placeTab } from './paneDrop'
import { numbered } from './sameNames'
import { fitFracs, fracsFor, MIN_PANE_W, moveEdge, panesFor, paneStyle, snapEdge } from './splitPanes'
import { noteMount, useWarm, warmNeeded } from './chat/termWarm'
import type { ComposerControl, ComposerHandle } from './components/chat/Composer'
import { ChatBoundary } from './components/ChatBoundary'
import { TodayBoard } from './components/TodayBoard'
import { DesignButton } from './components/DesignButton'
import { BranchIcon, ChecklistIcon, MadeIcon, MemoryIcon, BoxIcon, ShopIcon, SwapIcon, SidePanelIcon, TodayIcon, DexIcon, GearIcon, RankIcon, MinimizeIcon, MaximizeIcon, RestoreIcon, CloseIcon, FolderIcon, PlusIcon, PokeBall, SessionsIcon, UpdateIcon, RestartIcon, TerminalIcon, WidgetModeIcon } from './components/Icons'
// The views and the terminal (xterm) are their own chunks: the widget's first
// paint needs none of them. They are fetched right after it (preloadViews), so
// opening one later does not wait.
const loadTerminal = () => import('./components/TerminalPanel')
const loadDex = () => import('./components/PokedexView')
const loadBox = () => import('./components/BoxView')
const loadToday = () => import('./components/TodayLog')
const loadRank = () => import('./components/LeaderboardView')
const loadShop = () => import('./components/ShopView')
const TerminalView = lazy(() => loadTerminal().then(m => ({ default: m.TerminalView })))
const ResumePicker = lazy(() => loadTerminal().then(m => ({ default: m.ResumePicker })))
const PokedexView = lazy(loadDex)
const BoxView = lazy(loadBox)
const TodayLog = lazy(loadToday)
const LeaderboardView = lazy(loadRank)
const ShopView = lazy(loadShop)
// The chat view (only while it is on, and only when a session is shown as chat: off, it never loads)
const ChatView = lazy(() => import('./components/ChatView'))
// the chat view's composer: loaded only with the chat view
const Composer = lazy(() => import('./components/chat/Composer'))
// the 변경 사항 panel and its header button: loaded only while the chat is shown
const loadChanges = () => import('./components/chat/ChangesPanel')
const ChangesPanel = lazy(loadChanges)
const ChangesButton = lazy(() => loadChanges().then(m => ({ default: m.ChangesButton })))
// 보기 정도 (기본 / 생각 포함 / 전부): in the header only while the chat is shown
const DensityMenu = lazy(() => import('./components/chat/DensityMenu'))
function preloadViews() {
  const go = () => { for (const load of [loadTerminal, loadDex, loadBox, loadToday, loadRank, loadShop]) load().catch(() => {}) }
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 2000 })
  else setTimeout(go, 500)
}
import { resetTextSize, stepTextSize, useTextStep } from './textSize'
import { bucketOf, dropSlot, slideOffsets, keepOrder, manualOrder, markUsed, moveTo, nextSince, readManual, readUsed, statusOrder, MANUAL_KEY, USED_KEY, type Bucket } from './sessionOrder'
import { trackPointerDrag, type Point } from './pointerDrag'
import { TextSizeControl } from './components/TextSizeControl'
import type { SessionInfo } from './types'
import { t, josa, nameOf, locale, lang } from './i18n'
import { appShortcut, wheelFontStep } from './keys'
import { nextWaiting } from './quickJump'
import { QuickJump, type JumpEntry } from './components/QuickJump'
import { ReadOnlyFoot } from './components/chat/ReadOnlyFoot'

/** A chat read only: a session that is not Claude Code's (a Codex CLI tab, electron/codexLens.cjs) */
const readOnlyChat = (term: { tool?: string } | undefined) => !!term && (term.tool ?? 'claude') !== 'claude'
import { isMac, modCombo, platformWord } from './platform'
import { termDim, termText } from './termMetrics'
import { relaySend } from './remoteRelay'
import { newSendId } from './chat/send'
import { baselineOf, outboxFor } from './chat/outbox'
import { chatStore } from './chat/store'
import { promptRow, renameReady } from './chat/promptRow'
import { blankLine, readBlankDom, type BlankState } from './blankWatch'


type Mood = 'working' | 'idle' | 'needs-you' | 'error' | 'ended'

/** The update's notes in the app's language: English, then Korean, when that language has none */
function updateNotes(u: { notes: string; notesEn?: string; notesJa?: string }): string {
  const l = lang()
  if (l === 'ja') return u.notesJa || u.notesEn || u.notes
  if (l === 'en') return u.notesEn || u.notes
  return u.notes
}

function moodOf(s: SessionInfo | undefined, t: TerminalInfo | undefined): Mood {
  if (t?.status === 'exited' || s?.state === 'ended') return 'ended'
  const m = s?.main
  if (!m) return 'idle'
  if (m.state === 'needs-you' && isHardNeedsYou(m.needsYou)) return 'needs-you'
  if (m.state === 'error') return 'error'
  if (m.state === 'working' || m.state === 'compacting' || m.state === 'waiting') return 'working'
  return 'idle'
}

/** A pending /rename is tried again at most this often (1.6.2: each try reads the terminal's last lines) */
const RENAME_RETRY_MS = 1000

const PREREQ_LABEL = {
  claude: { name: 'Claude Code', why: '포켓몬이 일할 Claude 세션' },
  git: { name: 'Git for Windows', why: 'Claude Code가 쓰는 Git Bash' },
} as const

const MOOD_LABEL: Record<Mood, string> = {
  working: '일하는 중', idle: '쉬는 중', 'needs-you': '확인 필요', error: '오류', ended: '종료',
}

interface Row {
  sessionId: string
  terminal?: TerminalInfo
  session?: SessionInfo
  meter?: SessionStatus
  mood: Mood
  name: string
  sprite: string
  project: string
  /** The git branch of the session's folder (null: not a repository) */
  branch?: string | null
  /** A plain shell tab: no AI, no Pokémon */
  shell?: boolean
  /** The trainer's name for the session, as shown (a twin's carries " (2)", src/sameNames.ts) */
  title: string | null
  /** The session's own name when `title` was told apart from a twin's (what renaming starts from) */
  ownTitle?: string | null
}

/** A session's own name (never a twin's " (2)"): what renaming starts from and compares with */
const ownName = (r: Pick<Row, 'title' | 'ownTitle'>) => (r.ownTitle !== undefined ? r.ownTitle : r.title)

/**
 * A session's model, short: the status line's display name ("Opus 5.5"), else the id from its
 * start (claude-opus-5-5 -> "Opus 5.5"), else another tool's name; "Claude " and context notes trimmed
 */
function modelLabel(display?: string, id?: string): string {
  const name = (display ?? '').replace(/^Claude\s+/i, '').replace(/\s*\((\d+[KM])\s*context\)/i, ' $1').trim()
  if (name) return name
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/i.exec(id ?? '')
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`
  return (id ?? '').slice(0, 16)
}

/** A reset a day or more away: the date, or on its own day the time (meters.ts formatResetDay) */
const resetText = (epochSeconds: number): string => formatResetDay(epochSeconds)

/** What the header's update button does now (its label and tooltip; the button itself is an icon) */
const updateWord = (u: { status: string; progress?: number; needsFull?: boolean; error?: string | null }): string =>
  u.status === 'downloading' ? t('받는 중 {pct}%', { pct: Math.round((u.progress ?? 0) * 100) })
    : u.status === 'ready' ? t('재시작해서 적용')
    : u.needsFull ? t('새 버전 받기')
    : u.error ? t('업데이트 실패 · 다시 시도') : t('업데이트')

/** A token count, short: 124K, 1.2M */
function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${Math.round(n / 1000)}K`
  return String(Math.round(n))
}

function pct(n: number | null | undefined): string {
  return typeof n === 'number' ? String(Math.round(n)) : '—'
}

/** Bottom-right grip: a transparent window has no resizable frame on Windows */
const ResizeGrip: React.FC = () => {
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    start.current = { x: e.screenX, y: e.screenY, w: window.outerWidth, h: window.outerHeight }
  }
  const onMove = (e: React.PointerEvent) => {
    const s = start.current
    if (!s) return
    bridge?.widget.resize(s.w + (e.screenX - s.x), s.h + (e.screenY - s.y))
  }
  const onUp = () => { start.current = null }
  return <div className="w-grip" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} title={t('크기 조절')} aria-hidden="true" />
}

/**
 * The left panel's right edge (window and full screen): drag it for a width of 240–420px (300–420 on a Mac),
 * remembered (src/sideWidth.ts); double-click or Home for the default; ← / → 16px at a time.
 * The terminal keeps its size while the edge moves and fits once it rests (TerminalPanel).
 * While dragged the edge sets the app's --side-w itself (no re-render of the whole app per move);
 * the width is committed, and remembered, on release. A cancelled drag (the system took the
 * pointer) goes back to the width it started from, the one stored.
 */
const SideResize: React.FC<{ width: number; min: number; max: number; onWidth: (px: number | null, save: boolean) => void; onDragging: (on: boolean) => void }> = ({ width, min, max, onWidth, onDragging }) => {
  const left = useRef<number | null>(null)
  const app = useRef<HTMLElement | null>(null)
  const at = (e: React.PointerEvent) => e.clientX - (left.current ?? 0)
  const show = (px: number) => app.current?.style.setProperty('--side-w', `${px}px`)
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    left.current = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left
    app.current = e.currentTarget.closest('.widget')
    onDragging(true)
  }
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (left.current === null) return
    const w = clampSideWidth(at(e), window.innerWidth, min)
    show(w)
    e.currentTarget.setAttribute('aria-valuenow', String(w))
  }
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (left.current === null) return
    // Shown here too: a release on the width already kept changes no state, so React would leave
    // the last move's width on screen
    const w = clampSideWidth(at(e), window.innerWidth, min)
    show(w)
    e.currentTarget.setAttribute('aria-valuenow', String(w))
    onWidth(w, true)
    left.current = null
    onDragging(false)
  }
  const onCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (left.current === null) return
    left.current = null
    show(width)
    e.currentTarget.setAttribute('aria-valuenow', String(width))
    onDragging(false)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onWidth(width + (e.key === 'ArrowRight' ? 16 : -16), true) }
    else if (e.key === 'Home') { e.preventDefault(); onWidth(null, true) }
  }
  return (
    <div className="w-side-resize" role="separator" aria-orientation="vertical" tabIndex={0}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
      title={t('끌어서 폭 조절 · 두 번 누르면 기본')} aria-label={t('왼쪽 패널 폭')}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onLostPointerCapture={onCancel}
      onDoubleClick={() => onWidth(null, true)} onKeyDown={onKey} />
  )
}

/**
 * An edge between two panes of the split view (as the left panel's edge): drag it to give one pane's width
 * to the other (neither below MIN_PANE_W), double-click for even widths; the widths are kept per pane count.
 */
const PaneEdge: React.FC<{ left: string; panes: number; onAt: (at: number, done: boolean) => void; onEven: () => void; onDragging: (on: boolean) => void }> = ({ left, panes, onAt, onEven, onDragging }) => {
  const box = useRef<DOMRect | null>(null)
  // (it catches on the even split — the half, a third — within SNAP_PX, lit while it holds there: src/splitPanes.ts snapEdge)
  const [snapped, setSnapped] = useState(false)
  const at = (e: React.PointerEvent) => {
    const b = box.current!
    const s = snapEdge((e.clientX - b.left) / Math.max(1, b.width), panes, b.width)
    setSnapped(s.snapped)
    return s.at
  }
  const end = () => { box.current = null; setSnapped(false); onDragging(false) }
  return (
    <div className={`w-pane-edge${snapped ? ' snapped' : ''}`} role="separator" aria-orientation="vertical" style={{ left }}
      title={t('끌어서 폭 조절 · 두 번 누르면 같게')} aria-label={t('칸 폭')}
      onPointerDown={e => {
        if (e.button !== 0) return
        e.preventDefault(); e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        box.current = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
        onDragging(true)
      }}
      onPointerMove={e => { if (box.current) onAt(at(e), false) }}
      onPointerUp={e => { if (!box.current) return; onAt(at(e), true); end() }}
      onPointerCancel={() => { if (!box.current) return; end() }}
      onLostPointerCapture={() => { if (!box.current) return; end() }}
      onDoubleClick={onEven} />
  )
}

/**
 * Who answered at a time, for one session's chat: the Pokémon the session had then (src/castHistory.ts), so a swap changes
 * only what is said after it. The current one is `current` itself (the same object: its rows are not drawn again), and
 * with no Pokémon (업무 모드, a glyph) or no steps known it is `current` for every time.
 */
function makeWhoAt(sessionId: string, current: ChatWho): (at: number | null) => ChatWho {
  const looks = new Map<string, ChatWho>()
  const now = castAt(sessionId, Number.MAX_SAFE_INTEGER)
  return (at) => {
    if (current.picture !== 'pokemon') return current
    const c = castAt(sessionId, at)
    if (!c || (now && c.dex === now.dex && c.shiny === now.shiny)) return current
    const key = `${c.dex}:${c.shiny}`
    let w = looks.get(key)
    if (!w) { const l = castLook(c); w = { picture: 'pokemon', sprite: l.sprite, art: l.art, name: l.name || current.name }; looks.set(key, w) }
    return w
  }
}

const Widget: React.FC = () => {
  // The session cast's version: the rows below draw each session as its Pokémon
  const castVersion = useTheme()
  useEffect(preloadViews, [])
  const meters = useMeters()
  const terminals = useTerminals()
  const onEvent = useCallback((e: Parameters<typeof dispatchMeters>[0]) => {
    dispatchMeters(e); dispatchPokedex(e as never); dispatchCloud(e as never)
    // a session reported (an answer finished): Claude's own usage numbers asked again (main spaces the asks; never on a
    // limits-only event, which is that answer coming back)
    if (e.type === 'session_status' && e.session && !e.limitsOnly) bridge?.usage?.refresh?.()
  }, [])
  const { sessions, connected } = useAgentSocket({ onEvent, url: serverWsUrl() })

  const [update, setUpdate] = useState<UpdateState | null>(null)
  useEffect(() => {
    bridge?.update.get().then(setUpdate).catch(() => {})
    return bridge?.update.onState(setUpdate)
  }, [])
  // The one rename field open: in a list row or in the session header (never both)
  const [renaming, setRenaming] = useState<{ id: string; at: 'row' | 'header' } | null>(null)
  const renamingRef = useRef(renaming)
  const startRename = (id: string, at: 'row' | 'header') => { renamingRef.current = { id, at }; setRenaming({ id, at }) }
  // A rename opened from the keyboard (F2 on a row): Enter or Esc puts the focus back on that row
  const keyRename = useRef<string | null>(null)
  const backToRow = (sid: string) => {
    if (keyRename.current !== sid) return
    keyRename.current = null
    requestAnimationFrame(() => rowEls.current.get(sid)?.focus())
  }
  const [notesOpen, setNotesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // where 설정 opens when something other than its button opens it (the chat's version note: 세션, the 채팅 보기 help)
  const [settingsAt, setSettingsAt] = useState<{ section: SettingsSection; help?: boolean } | undefined>(undefined)
  const openChatHelp = useCallback(() => { setSettingsAt({ section: 'session', help: true }); setSettingsOpen(true) }, [])
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const closeFeedback = useCallback(() => setFeedbackOpen(false), [])
  // Read here so a settings change redraws the whole page (the privacy setting reaches every catch story)
  const settings = useSettings()
  // 업무 모드 (src/workMode.ts): nothing Pokémon on screen; the game goes on underneath
  const workMode = useWorkMode()
  const workModeRef = useRef(workMode)
  workModeRef.current = workMode
  useEffect(() => bridge?.settings?.onOpen(() => setSettingsOpen(true)), [])
  // A clicked notification: the Pokédex at that species (carried, since opening the window may swap pages)
  useEffect(() => bridge?.widget.onOpenDex(id => {
    if (workModeRef.current) return // no Pokédex in 업무 모드
    writeCarry({ dexPick: { id, at: Date.now() }, dexScroll: undefined })
    window.dispatchEvent(new CustomEvent('spawn:dex-pick', { detail: id }))
    setView('dex')
    setExpanded(true)
  }), [])
  // Ctrl+1–5 (⌘1–5 on macOS): 세션 / 도감 / 박스 / 기록 / 랭킹 (opens the window view from the widget too)
  // Ctrl+Alt+←/→ (⌘⌥←/→): the previous / next one (from the widget: opens the current one)
  // Ctrl+Tab, Ctrl+Shift+Tab / T / W (⌘⇧[ / ⌘⇧] / ⌘T / ⌘W): sessions (below). The map is src/keys.ts
  // Ctrl+Shift+H (⌘⇧H): 업무 모드 on and off (in 업무 모드 only the sessions view opens)
  useEffect(() => {
    const views = visibleViews(workMode, settings.today?.on === true)
    const onKey = (e: KeyboardEvent) => {
      const action = appShortcut(e)
      // Ctrl+= / Ctrl+- / Ctrl+0 (⌘ on macOS): the one text size, anywhere in the window. Taken here,
      // before the terminal's own handler sees it, so a press steps once
      if (action === 'fontUp' || action === 'fontDown' || action === 'fontReset') {
        e.preventDefault(); e.stopPropagation()
        if (action === 'fontReset') resetTextSize()
        else stepTextSize(action === 'fontUp' ? 1 : -1)
        return
      }
      if (action === 'workMode') {
        e.preventDefault(); e.stopPropagation()
        if (!e.repeat) void changeSettings({ app: { workMode: !workMode } })
        return
      }
      if (action === 'prevView' || action === 'nextView') {
        // Stopped here so the terminal and the dex grid do not also take the arrow
        e.preventDefault()
        e.stopPropagation()
        const step = !expanded ? 0 : action === 'nextView' ? 1 : -1
        setView(views[(views.indexOf(view) + step + views.length) % views.length])
        setExpanded(true)
        return
      }
      // Sessions, as in Windows Terminal: Ctrl+Tab / Ctrl+Shift+Tab next and previous, Ctrl+Shift+T
      // a new one, Ctrl+Shift+W close the one in view (Ctrl+T and Ctrl+W stay Claude Code's)
      if (action === 'prevTab' || action === 'nextTab') {
        e.preventDefault(); e.stopPropagation()
        // (a session out on the session board is not among this window's: src/deck/)
        const list = withTerminal.filter(r => r.terminal && !deckIdsRef.current.includes(r.terminal.id))
        if (!list.length) return
        const at = Math.max(0, list.findIndex(r => r.sessionId === shown?.sessionId))
        setTarget(list[(at + (action === 'prevTab' ? -1 : 1) + list.length) % list.length].sessionId)
        setView('terminal'); setExpanded(true)
        return
      }
      // The quick jump (src/quickJump.ts): Ctrl+Shift+K (⌘K) the list of open sessions, Ctrl+Shift+J (⌘J) the next
      // one waiting on the trainer, in the left panel's order, whether 자동 정렬 is on or not
      if (action === 'quickJump') {
        e.preventDefault(); e.stopPropagation()
        if (!e.repeat) setJumpOpen(o => !o)
        return
      }
      if (action === 'made') {
        e.preventDefault(); e.stopPropagation()
        if (!e.repeat) toggleMade()
        return
      }
      if (action === 'nextWaiting') {
        e.preventDefault(); e.stopPropagation()
        if (e.repeat) return
        const open = listIds.filter(id => rowById.get(id)?.terminal?.status === 'running')
        const waiting = new Set(open.filter(id => { const r = rowById.get(id)!; return bucketOf({ id, mood: r.mood, asking: !!r.terminal?.asking }) === 0 }))
        const here = expanded && view === 'terminal' ? shown?.sessionId ?? null : null
        const next = nextWaiting(open, waiting, here)
        if (!next) { setTabNote(t('지금 확인이 필요한 세션이 없어요')); return }
        openFromJump(next)
        return
      }
      if (action === 'newTab' || action === 'closeTab') {
        e.preventDefault(); e.stopPropagation()
        if (action === 'newTab') void launch(false)
        else if (shown?.terminal) closeSession(shown)
        return
      }
      const n = ['view1', 'view2', 'view3', 'view4', 'view5'].indexOf(action ?? '')
      if (n < 0) return
      e.preventDefault()
      const want = VIEWS[n]
      if (!views.includes(want)) return // 업무 모드: Ctrl+2–5 (⌘2–5) do nothing
      setView(want)
      setExpanded(true)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  // Ctrl+wheel (⌘+wheel, or a trackpad pinch, on macOS): the text size anywhere in the window. Over
  // a terminal the terminal takes it first (TerminalPanel, the same step), so it steps once
  const widgetRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = widgetRef.current
    if (!el) return
    let lastPinchAt = 0
    const onWheel = (e: WheelEvent) => {
      if (e.defaultPrevented) return
      const size = wheelFontStep(e, Date.now(), lastPinchAt)
      if (!size) return
      e.preventDefault()
      lastPinchAt = size.pinchAt
      if (size.step) stepTextSize(size.step)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  // A new session name also becomes Claude Code's own name for it (/rename), sent when Claude is free
  const pendingRename = useRef(new Map<string, string>())
  // a slash command a tab opened for it waits to type (오늘 할 일 › 연결하기: /mcp), terminal id → text
  const pendingCommand = useRef(new Map<string, string>())
  const [mode, setModeState] = useState<WidgetMode>(modeFromUrl)
  const expanded = mode !== 'widget'
  const [viewState, setViewState] = useState<View>(() => readCarry().view ?? 'terminal')
  // 업무 모드 shows only the sessions: a hidden view gives way at once (no frame of it), and
  // is left for the sessions view for good (turning the mode off does not bring it back)
  const view = viewIn(viewState, workMode, settings.today?.on === true)
  // Noted for the carry at once: opening the window from the widget swaps pages before React re-renders
  const setView = (v: View) => { carried.current = { ...carried.current, view: v }; setViewState(v) }
  useEffect(() => { if (view !== viewState) setView(view) }, [view, viewState]) // eslint-disable-line react-hooks/exhaustive-deps
  const { state: dex, lastEvent } = usePokedex()
  const { isNew } = useViewed()
  const hasNew = Object.keys(dex?.caught ?? {}).some(id => isNew(Number(id)))
  // 도감 card: catches once their battle is told, evolutions into a new entry (src/battleWatch.ts)
  const recent = useRecentMons(dex?.log ?? [])
  // Catches, escapes, evolutions and level-ups pop up above every window (the ?toast window)
  useEffect(() => {
    if (!lastEvent || !bridge) return
    // (none in 업무 모드: the catch is in the Pokédex and the log, and is not replayed later)
    if (shouldToast(lastEvent, workModeRef.current)) bridge.toast.show(lastEvent)
  }, [lastEvent])
  useEffect(() => {
    bridge?.widget.getMode().then(setModeState).catch(() => {})
    return bridge?.widget.onMode((m) => setModeState(m))
  }, [])
  const flushBeforeSwap = useRef<() => void>(() => {})
  const setMode = (m: WidgetMode) => {
    flushBeforeSwap.current()
    setModeState(m)
    bridge?.widget.setMode(m)
  }
  // Opening a terminal or the dex widens the widget; an open window stays as it is
  const setExpanded = (flag: boolean) => {
    if (flag && expanded) return
    setMode(flag ? 'window' : 'widget')
  }

  // Each session folder's git branch: read again every 15 s (a checkout in the terminal shows up soon)
  const [branches, setBranches] = useState<Record<string, string | null>>({})
  const branchDirs = [...new Set(terminals.map(tm => sessions.find(s => s.id === tm.sessionId)?.cwd ?? tm.cwd).filter(Boolean))].sort().join('|')
  useEffect(() => {
    const b = bridge
    if (!b || !branchDirs) return
    let live = true
    const read = () => b.terminals.branches(branchDirs.split('|'))
      .then(got => { if (live) setBranches(prev => JSON.stringify(prev) === JSON.stringify(got) ? prev : got) })
      .catch(() => {})
    read()
    const timer = setInterval(read, 15_000)
    return () => { live = false; clearInterval(timer) }
  }, [branchDirs])

  const rows: Row[] = useMemo(() => {
    const ids = new Set<string>()
    for (const t of terminals) ids.add(t.sessionId)
    // Only the sessions this app runs: one left over from a closed app has no terminal to talk to
    const list: Row[] = [...ids].map((sessionId) => {
      const terminal = terminals.find(t => t.sessionId === sessionId)
      const session = sessions.find(s => s.id === sessionId)
      const meter = meters.sessions.find(m => m.sessionId === sessionId)
      return {
        sessionId, terminal, session, meter,
        mood: moodOf(session, terminal),
        name: sessionName(sessionId, 'Claude'),
        title: terminal?.title ?? null,
        sprite: sessionSprite(sessionId),
        project: terminal?.project ?? session?.project ?? meter?.project ?? '',
        branch: branches[session?.cwd ?? terminal?.cwd ?? ''] ?? null,
        // (a login tab of 설정 › 계정 is drawn as a shell tab: never a session, no Pokémon)
        shell: terminal?.tool === 'shell' || terminal?.tool === 'login',
      }
    }).filter(r => r.mood !== 'ended' || r.terminal)
    // two open sessions of one name: the list, the tabs and the pane heads say "Spawn", "Spawn (2)"
    const labels = numbered(list.map(r => r.title))
    return list.map((r, i) => (labels[i] === r.title ? r : { ...r, title: labels[i], ownTitle: r.title }))
  }, [terminals, sessions, meters, castVersion, branches])

  // A session that finishes its turn or starts waiting on the trainer while the app is behind:
  // a Windows notification and a flashing taskbar button (main skips it when the app is in front)
  const lastMood = useRef(new Map<string, Mood>())
  useEffect(() => {
    for (const r of rows) {
      const before = lastMood.current.get(r.sessionId)
      lastMood.current.set(r.sessionId, r.mood)
      if (!before || before === r.mood || !settings.notify.sessions || !r.terminal || r.shell) continue
      // 업무 모드: named by the session or its folder, never its Pokémon
      const name = sessionLabel({ ...r, noPokemon: noPokemon(r) }, workMode) ?? t('새 세션')
      if (r.mood === 'needs-you') bridge?.widget.alert(name, t('확인이 필요해요'))
      else if (before === 'working' && r.mood === 'idle') bridge?.widget.alert(name, t('일을 마쳤어요'))
    }
  }, [rows, settings.notify.sessions, workMode])

  // The left panel's order is the user's (1.10.11): the order they dragged, new sessions on top. 자동 정렬 (설정 ›
  // 세션, off by default; the list's own switch is gone) sorts by what each session does instead —
  // 확인 필요 on top, then working in the order they started, then resting (the latest to rest first), then ended
  // (src/sessionOrder.ts). While the pointer is over the list the order holds still, so a row never moves under
  // a click; only a session that comes to need the user goes to the top at once. Off (직접 정렬): the dragged order.
  const autoSort = settings.session.autoSort !== false
  const orderInputs = rows.map(r => ({ id: r.sessionId, mood: r.mood, asking: r.terminal?.status === 'running' && !!r.terminal.asking }))
  const sinceRef = useRef(new Map<string, { b: Bucket; at: number }>())
  sinceRef.current = nextSince(sinceRef.current, orderInputs, Date.now())
  const [overList, setOverList] = useState(false)
  const heldOrder = useRef<string[] | null>(null)
  let listIds = rows.map(r => r.sessionId)
  // inside each group the session the user last used (shown, picked, typed in) comes first; the times are
  // kept per PC (src/sessionOrder.ts readUsed / markUsed), so the order survives a restart
  const [used, setUsed] = useState<ReadonlyMap<string, number>>(() => { try { return readUsed(localStorage) } catch { return new Map() } })
  const noteUsed = useCallback((sid: string) => {
    setUsed(prev => {
      // (a key a second is plenty: the order only cares which was last)
      if (Date.now() - (prev.get(sid) ?? 0) < 1000) return prev
      const next = markUsed(prev, sid, Date.now())
      try { localStorage.setItem(USED_KEY, JSON.stringify(Object.fromEntries(next))) } catch { /* only a convenience */ }
      return next
    })
  }, [])
  // 직접 정렬 (자동 정렬 off): the order the user dragged, kept per PC (spawn-list-order); a session not in it goes on
  // top. Switching to it (the list's 자동 / 직접, 설정 › 세션 or a drag) starts from the order on screen, so nothing jumps
  const manualRef = useRef<string[] | null>(null)
  if (manualRef.current === null) { try { manualRef.current = readManual(localStorage) } catch { /* none */ } }
  const saveManual = (order: string[]) => {
    manualRef.current = order
    try { localStorage.setItem(MANUAL_KEY, JSON.stringify(order)) } catch { /* only a convenience */ }
  }
  const prevAuto = useRef(autoSort)
  const draggedOff = useRef(false)
  if (prevAuto.current !== autoSort) {
    if (!autoSort && !draggedOff.current && heldOrder.current) saveManual(keepOrder(heldOrder.current, manualRef.current))
    draggedOff.current = false
    prevAuto.current = autoSort
  }
  if (autoSort) {
    const fresh = statusOrder(orderInputs, new Map([...sinceRef.current].map(([k, v]) => [k, v.at])), used)
    const held = heldOrder.current
    if (overList && held) {
      const kept = [...held.filter(id => fresh.includes(id)), ...fresh.filter(id => !held.includes(id))]
      const urgent = fresh.filter(id => bucketOf(orderInputs.find(o => o.id === id)!) === 0)
      listIds = [...urgent, ...kept.filter(id => !urgent.includes(id))]
    } else listIds = fresh
    heldOrder.current = listIds
  } else {
    listIds = manualOrder(listIds, manualRef.current)
    // (a new session's place, and the first order of one who had 자동 정렬 off before this: saved as shown)
    if (rows.length && keepOrder(listIds, manualRef.current).join('\n') !== (manualRef.current ?? []).join('\n')) saveManual(keepOrder(listIds, manualRef.current))
  }
  const rowById = new Map(rows.map(r => [r.sessionId, r]))
  // (the list as drawn now, for the drag's window listener)
  const listIdsRef = useRef<string[]>([])
  listIdsRef.current = listIds
  // A row dragged within the list (or moved with Alt+↑/↓) goes where it was put, and the list is 직접 정렬 from then
  // on; dragged onto the right side it opens beside (the drop there: SESSION_MIME)
  const reorderRow = (sid: string, slot: number) => {
    const next = moveTo(listIds, sid, slot)
    if (next === listIds) return
    saveManual(keepOrder(next, manualRef.current))
    // (main's tab order follows, the order the sessions reopen in at the next start)
    const term = rowById.get(sid)?.terminal
    if (term) void bridge?.terminals.move(term.id, next.filter(id => rowById.get(id)?.terminal).indexOf(sid))
    if (autoSort) { draggedOff.current = true; void changeSettings({ session: { autoSort: false } }) }
    else bumpOrder(n => n + 1) // (draw again with the new order)
  }
  const [, bumpOrder] = useState(0)
  // A row dragged within the list: the rows as they stood when it was picked up, and where it
  // would land now (dropSlot). The others slide aside as it passes their middle (slideOffsets)
  // (boxes: tops from the list's own top, so a list that scrolls mid-drag keeps its slots; order: the list
  // as it stood, a drag ends its slide when the list changes under it)
  // (startY / y: the pointer from the list's top at pickup and now — the row itself follows it; out: the
  // pointer is off the list, over the window, where a small card follows it instead)
  const [rowSlide, setRowSlide] = useState<{ sid: string; boxes: { top: number; height: number }[]; slot: number; order: string; startY: number; y: number; out: { x: number; y: number } | null } | null>(null)
  // a drop: the dragged row glides from where it was let go into its place (FLIP, after the new order is drawn)
  const rowSettle = useRef<{ sid: string; top: number } | null>(null)
  useLayoutEffect(() => {
    const s = rowSettle.current
    if (!s) return
    rowSettle.current = null
    const el = rowEls.current.get(s.sid)
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const dy = s.top - el.getBoundingClientRect().top
    if (Math.abs(dy) < 1) return
    el.style.transition = 'none'
    el.style.transform = `translateY(${dy}px)`
    void el.offsetHeight
    el.style.transition = 'transform 160ms cubic-bezier(0.2, 0, 0, 1)'
    el.style.transform = ''
    const done = () => { el.style.transition = ''; el.removeEventListener('transitionend', done) }
    el.addEventListener('transitionend', done)
  })
  const rowsRef = useRef<HTMLDivElement>(null)
  // the frame a drop is applied in: no transition, so the rows do not slide back from their offsets
  const [rowSettling, setRowSettling] = useState(false)
  const rowDragged = useRef<string | null>(null)
  const [lifted, setLifted] = useState<string | null>(null)

  const sendable = rows.filter(r => r.terminal && r.terminal.status === 'running')
  const isFree = (r: Row) => r.terminal?.status === 'running' && !r.terminal.asking && r.mood !== 'working' && r.mood !== 'needs-you'
  // (1.6.2) /rename is Claude Code's command: a shell or another tool would run it as typed
  const renames = (r: Row) => r.terminal?.tool === 'claude'
  const commitRename = (r: Row, value: string) => {
    if (!r.terminal) return
    const name = value.trim()
    if (name === (ownName(r) ?? '')) return
    bridge?.terminals.rename(r.terminal.id, name)
    if (!name || !renames(r)) return
    if (isFree(r)) renameNow(r.terminal.id, name)
    else pendingRename.current.set(r.terminal.id, name)
  }
  // (the chat view's send between its text and its Enter refuses it, `busy`, and so does a key in that terminal in
  // the last 1.5 s, `typing`: the rename stays pending, never typed into that send or into the user's text.
  // 1.6.2: and it is typed only into an empty prompt row, or one with only a dim suggestion, read right before)
  const renameNow = (id: string, name: string) => {
    if (!renameReady(promptRow(termText(id), termDim(id)))) {
      if (!pendingRename.current.has(id)) pendingRename.current.set(id, name)
      return
    }
    void bridge?.terminals.send(id, `/rename ${name}`).then(res => {
      if (res && !res.ok && (res.reason === 'busy' || res.reason === 'typing') && !pendingRename.current.has(id)) pendingRename.current.set(id, name)
    }, () => {})
  }
  // (a pending one is tried again at most once a second: each try reads the terminal's last lines, and the page
  // renders far more often than that)
  const renameTriedAt = useRef(new Map<string, number>())
  useEffect(() => {
    for (const r of rows) {
      const name = r.terminal && pendingRename.current.get(r.terminal.id)
      if (!name || !isFree(r)) continue
      const id = r.terminal!.id
      if (Date.now() - (renameTriedAt.current.get(id) ?? 0) < RENAME_RETRY_MS) continue
      renameTriedAt.current.set(id, Date.now())
      pendingRename.current.delete(id)
      renameNow(id, name)
    }
  })
  // queued commands (pendingCommand): typed only into an empty prompt row of a free session, as /rename is; tried
  // at most once a second; gone with its terminal
  const commandTriedAt = useRef(new Map<string, number>())
  useEffect(() => {
    for (const [id, text] of pendingCommand.current) {
      const r = rows.find(x => x.terminal?.id === id)
      if (r?.terminal?.status === 'exited') { pendingCommand.current.delete(id); continue }
      if (!r || !isFree(r)) continue
      if (Date.now() - (commandTriedAt.current.get(id) ?? 0) < RENAME_RETRY_MS) continue
      commandTriedAt.current.set(id, Date.now())
      if (!renameReady(promptRow(termText(id), termDim(id)))) continue
      pendingCommand.current.delete(id)
      void bridge?.terminals.send(id, text).then(res => {
        if (res && !res.ok && (res.reason === 'busy' || res.reason === 'typing')) pendingCommand.current.set(id, text)
      }, () => {})
    }
  })
  /**
   * Closes the rename field: with a value it commits (Enter, or the field losing focus), without
   * one it cancels (Esc). Once only: the field's blur as it goes away finds it already closed.
   */
  const endRename = (r: Row | undefined, value?: string) => {
    const cur = renamingRef.current
    if (!cur) return
    renamingRef.current = null
    setRenaming(null)
    if (r && value !== undefined && cur.id === r.sessionId) commitRename(r, value)
  }
  const withTerminal = rows.filter(r => r.terminal)
  // the session board (src/deck/): a session out on it is shown there only, never in this window's panes
  const deck = useDeck()
  const onDeck = (r: Row | undefined) => !!r?.terminal && deck.ids.includes(r.terminal.id)
  const deckIdsRef = useRef(deck.ids)
  deckIdsRef.current = deck.ids
  const [target, setTarget] = useState<string | null>(() => readCarry().target ?? null)
  // Kept for the next window (a mode swap builds a new one) and the next start: the tab and
  // session, written at once, and flushed before a swap and when the page goes away
  const carried = useRef({ view, target })
  carried.current = { view, target }
  const flushCarry = useRef(() => writeCarry(carried.current)).current
  useEffect(() => { flushCarry() }, [view, target, flushCarry])
  useEffect(() => {
    window.addEventListener('pagehide', flushCarry)
    return () => window.removeEventListener('pagehide', flushCarry)
  }, [flushCarry])
  flushBeforeSwap.current = flushCarry
  const [note, setNote] = useState<string | null>(null)
  // A note goes away on its own after a few seconds
  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), 7000)
    return () => clearTimeout(id)
  }, [note])
  const [picking, setPicking] = useState(false)
  const [closing, setClosing] = useState<string | null>(null)
  const [swapFor, setSwapFor] = useState<string | null>(null)
  const cloud = useCloud()
  const [accountOpen, setAccountOpen] = useState(false)
  const signIn = async () => {
    const r = await bridge?.cloud.signIn()
    setNote(r?.ok ? t('브라우저에서 Google 로그인을 마치면 여기로 돌아와요.') : t('로그인을 시작하지 못했어요 ({reason})', { reason: r?.reason ?? t('앱에서만 가능') }))
  }
  // What a session needs on this PC (electron/prereqs.cjs): Claude Code and Git
  type Prereqs = Awaited<ReturnType<NonNullable<typeof bridge>['env']['check']>>
  const [prereqs, setPrereqs] = useState<Prereqs | null>(null)
  const [checking, setChecking] = useState(false)
  const recheck = useCallback(async () => {
    if (!bridge) return
    setChecking(true)
    try { setPrereqs(await bridge.env.check()) } finally { setChecking(false) }
  }, [])
  useEffect(() => { recheck() }, [recheck])
  const missing = prereqs ? (Object.entries(prereqs) as [keyof Prereqs, Prereqs[keyof Prereqs]][]).filter(([, v]) => !v.ok) : []
  const monOf = (sessionId: string): Mon | undefined => {
    const uid = dex?.assign?.[sessionId]
    return uid ? dex?.mons?.[uid] : undefined
  }
  // Sessions whose throw is on its way (openSession): drawn with the Pokémon they were dressed in, not as Pokémon-less
  const pendingThrows = useRef<Set<string>>(new Set())
  /**
   * A session no Pokémon works yet: none rested when it opened, and the server sends it the next one
   * to rest. Drawn with the plain glyph (as in 업무 모드), no Lv; its swap button places one
   */
  const noPokemon = (r: Row): boolean =>
    !!dex && !r.shell && !!r.terminal && r.mood !== 'ended' && !dex.assign?.[r.sessionId] && !pendingThrows.current.has(r.sessionId)
  // The top bar never scrolls and never clips the window buttons: when it runs out of room it
  // gives way a step at a time — 1: the view buttons drop their names (icons only); 2: the text
  // size folds to one 가 button (the same step menu); 3: the widget toggle goes (the tray and the
  // menu still reach the widget). Each step comes back once the bar is wide enough again for the
  // width it needed
  const viewBarRef = useRef<HTMLDivElement>(null)
  const [barLevel, setBarLevel] = useState(0)
  const neededWidth = useRef<number[]>([])
  const textStep = useTextStep()
  // What is in the bar: when it changes (the view, 업무 모드's one view, the text step and the
  // language the words are set in, the 도감 dot, the window's mode) the widths it needed before say
  // nothing, so they are dropped and the bar is measured again from the top
  const barContent = [expanded, mode, view, workMode, textStep, lang(), hasNew, update?.status ?? ''].join('|')
  const barContentSeen = useRef(barContent)
  useLayoutEffect(() => {
    const bar = viewBarRef.current
    if (barContentSeen.current !== barContent) {
      barContentSeen.current = barContent
      neededWidth.current = []
      if (barLevel !== 0) { setBarLevel(0); return }
    }
    if (!bar) return
    // The width its parts need: from the bar's left edge to the end of the last one (its margin and
    // the bar's own right padding included). Read from the parts' boxes, not scrollWidth, which
    // rounds and does not count a part that runs into the padding
    const measure = () => {
      const r = bar.getBoundingClientRect()
      let end = r.left
      for (const kid of bar.children) {
        const k = kid.getBoundingClientRect()
        if (k.width) end = Math.max(end, k.right + (parseFloat(getComputedStyle(kid).marginRight) || 0))
      }
      return { need: end - r.left + (parseFloat(getComputedStyle(bar).paddingRight) || 0), have: r.width }
    }
    const check = () => {
      const { need, have } = measure()
      if (need > have + 0.5) {
        if (barLevel < 3) { neededWidth.current[barLevel] = need; setBarLevel(barLevel + 1) }
      } else if (barLevel > 0 && have >= neededWidth.current[barLevel - 1] + 8) setBarLevel(barLevel - 1)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [barLevel, barContent])
  const viewsCompact = barLevel >= 1
  // Window / fullscreen: the left panel folds away (remembered), leaving the terminal the whole width
  const [sideHidden, setSideHidden] = useState(() => { try { return localStorage.getItem('spawn-side-hidden') === '1' } catch { return false } })
  const toggleSide = () => setSideHidden(v => { const next = !v; try { localStorage.setItem('spawn-side-hidden', next ? '1' : '0') } catch {} ; return next })
  // Its width (src/sideWidth.ts): the remembered one, fitted to the window (the terminal keeps 320px)
  const [sideW, setSideW] = useState(() => { try { return readSideWidth(localStorage) } catch { return SIDE_DEFAULT } })
  const [fullW, setWinW] = useState(() => window.innerWidth)
  // 만든 것 서랍 (src/components/MadeDrawer.tsx), on every view: the rest is laid out in what it leaves
  const [madeOpen, setMadeOpen] = useState(readMadeOpen)
  const [madeW, setMadeW] = useState(readMadeWidth)
  const toggleMade = () => setMadeOpen(o => { writeMadeOpen(!o); return !o })
  const madeOn = madeOpen && expanded && !!bridge?.made
  const madeTaken = madeTakes(madeOn, madeW, fullW)
  const winW = fullW - madeTaken
  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  // (a Mac's narrowest is 300: its header sits 78px in, clear of the traffic lights)
  const sideLow = sideMin(isMac())
  const sideWidth = clampSideWidth(sideW, winW, sideLow)
  const sideMax = clampSideWidth(SIDE_MAX, winW, sideLow)
  const [sideDragging, setSideDragging] = useState(false)
  const setSideWidth = (px: number | null, save: boolean) => {
    if (px === null) { setSideW(SIDE_DEFAULT); writeSideWidth(null); return }
    const w = clampSideWidth(px, window.innerWidth, sideLow)
    setSideW(w)
    if (save) writeSideWidth(w)
  }
  const mainRows = withTerminal.filter(r => !onDeck(r))
  const mainSendable = sendable.filter(r => !onDeck(r))
  const chosen = mainSendable.find(r => r.sessionId === target) ?? mainSendable[0]
  const shown = mainRows.find(r => r.sessionId === target) ?? chosen ?? mainRows[0]
  // "Last used" for the list's order: the session in view (picked in the list, a pane clicked, a tab) and the one
  // typed in (a key in the terminal or the chat's composer on the right) — never just one Claude worked in
  const shownSid = shown?.sessionId
  useEffect(() => { if (shownSid) noteUsed(shownSid) }, [shownSid, noteUsed])
  const shownSidRef = useRef(shownSid)
  shownSidRef.current = shownSid
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const sid = shownSidRef.current
      if (sid && e.target instanceof Element && e.target.closest('.w-term-body')) noteUsed(sid)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [noteUsed])
  // The chat view (src/chat/lensMode.ts): 채팅 / 터미널, one choice for every session,
  // kept in the carry. Only a session whose terminal carries the chat key (the feature on, Claude Code) offers
  // it, never the widget; the terminal stays mounted either way and only its `active` follows the choice
  const [lensAll, setLensAll] = useState<LensMode>(readLensAll)
  const lens = lensAvailability(shown?.terminal, mode)
  const lensMode = effectiveMode(shown?.terminal, mode, lensAll)
  const lensSid = shown?.sessionId
  // The chat view takes the focus only on the user's own flip or session switch (never on its own mount:
  // a session restored in chat, a /clear, a first row arriving while the side panel is being typed into)
  // (a mark in lensMode.ts, not state: asking draws nothing again)
  const setLens = useCallback((m: LensMode) => { setLensAll(writeLensAll(m)); if (m === 'chat') askChatFocus() }, [])
  // The session tabs (src/sessionTabs.ts): up to three over the right side; the left list's click shows a
  // session in the tab in view, a session dropped on the right side (or Ctrl+clicked) gets a tab of its own
  const [tabs, setTabsState] = useState<string[]>(() => { const c = readCarry().tabs; return Array.isArray(c) ? c.filter(x => typeof x === 'string').slice(0, MAX_TABS) : [] })
  const setTabs = useCallback((next: string[]) => { setTabsState(next); writeCarry({ tabs: next }) }, [])
  const shownTab = useRef<string | null>(lensSid ?? null)
  // set by a click in the left list or the rail: the session it opens joins the panes when there is room (Ctrl+Tab and
  // the rest still show it in the pane in view)
  const addPane = useRef<string | null>(null)
  // The start's own reopening of the last run's sessions (one by one): until it is done, the panes and the
  // session in view stay as the last run left them (a session not back yet is not gone)
  const [reopening, setReopening] = useState(true)
  // (never for good: a start whose game server is slow to answer ends it after 20 s all the same)
  useEffect(() => { const timer = setTimeout(() => setReopening(false), 20_000); return () => clearTimeout(timer) }, [])
  useEffect(() => {
    if (reopening || !lensSid) return
    // a session chosen in the list that is not open joins the panes while every pane still has room; else it
    // takes the place of the one in view
    const add = addPane.current === lensSid; addPane.current = null
    setTabsState(cur => { const next = showIn(cur, shownTab.current, lensSid, add && (cur.length + 1) * MIN_PANE_W <= roomRef.current); if (next !== cur) writeCarry({ tabs: next }); return next })
    shownTab.current = lensSid
  }, [lensSid, reopening])
  const aliveKey = withTerminal.map(r => r.sessionId).join('|')
  useEffect(() => {
    if (reopening || !withTerminal.length) return
    setTabsState(cur => { const next = pruneTabs(cur, new Set(withTerminal.map(r => r.sessionId))); if (next !== cur) writeCarry({ tabs: next }); return next })
  }, [aliveKey, reopening]) // eslint-disable-line react-hooks/exhaustive-deps
  const [tabNote, setTabNote] = useState<string | null>(null)
  // the quick jump's window (Ctrl+Shift+K, ⌘K)
  const [jumpOpen, setJumpOpen] = useState(false)
  // 디자인 모드 (src/components/DesignButton.tsx): a picked element for a terminal: its session comes up, and the block
  // goes into its chat's composer once drawn (Composer takes it), else pasted into its terminal (never with Enter)
  const designPick = useRef<(p: { terminalId: string; text: string }) => void>(() => {})
  designPick.current = (p) => {
    const row = withTerminal.find(r => r.terminal?.id === p.terminalId)
    if (!row) return
    setTarget(row.sessionId)
    setView('terminal'); setExpanded(true)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const detail = { terminalId: p.terminalId, text: p.text, taken: false }
      window.dispatchEvent(new CustomEvent('spawn:design-pick', { detail }))
      if (!detail.taken) bridge?.terminals.write(p.terminalId, `\x1b[200~${p.text.replace(/\s+$/, '')}\x1b[201~`)
    }))
  }
  useEffect(() => bridge?.design?.onPick(p => designPick.current(p)), [])
  // 폰에서 쓰기 (src/remoteRelay.ts): a phone's send, run here as the composer sends — its session comes up first
  const remoteShow = useRef<(id: string) => void>(() => {})
  remoteShow.current = (id) => {
    const row = withTerminal.find(r => r.terminal?.id === id)
    if (!row) return
    setTarget(row.sessionId)
    setView('terminal'); setExpanded(true)
  }
  useEffect(() => bridge?.remote?.onSend(p => {
    const chat = bridge?.chat
    if (!chat) { bridge?.remote?.reply(p.reqId, { ok: false, reason: 'off' }); return }
    // out on the session board: this window's screen of it is put away (the board's is the live one)
    if (deckIdsRef.current.includes(p.id)) { bridge?.remote?.reply(p.reqId, { ok: false, reason: 'deck' }); return }
    void relaySend({ id: p.id, text: p.text }, {
      show: id => remoteShow.current(id),
      readScreen: termText,
      readDim: termDim,
      sendDeps: id => ({
        bridge: chat, readScreen: termText, readDim: termDim, now: Date.now,
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        outbox: outboxFor(id), newId: newSendId,
        status: chatStore.get(id).status, baseline: baselineOf(chatStore.get(id).items),
      }),
      sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      now: Date.now,
    }).then(r => bridge?.remote?.reply(p.reqId, r))
  }), [])
  const openFromJump = (sid: string) => {
    setJumpOpen(false)
    // out on the session board: the board comes forward
    if (onDeck(rowById.get(sid))) { bridge?.deck?.focus(); return }
    setTarget(sid)
    setView('terminal'); setExpanded(true)
    // the typing goes to the session opened (in a split view the other pane's would keep it): its chat's composer when
    // the chat is shown, else its terminal — once it is drawn
    const tid = rowById.get(sid)?.terminal?.id
    if (!tid) return
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const chat = document.querySelector<HTMLElement>(`.chat[data-terminal="${CSS.escape(tid)}"]`)
      const into = (chat && chat.offsetParent !== null ? chat.querySelector<HTMLElement>('textarea') : null)
        ?? document.querySelector<HTMLElement>(`.term-view[data-terminal="${CSS.escape(tid)}"] textarea`)
      into?.focus()
    }))
  }
  useEffect(() => { if (!tabNote) return; const timer = setTimeout(() => setTabNote(null), 3000); return () => clearTimeout(timer) }, [tabNote])
  // (the chat area's width, for openInTab, which is made before it is measured below)
  const roomRef = useRef(Number.POSITIVE_INFINITY)
  const openInTab = useCallback((sid: string) => {
    const r = openTab(tabs, sid)
    if (!r.ok) { setTabNote(t('{n}개까지 나란히 볼 수 있어요. 칸 하나를 닫고 다시 놓아 주세요', { n: MAX_TABS })); return }
    // a pane is never narrower than MIN_PANE_W: one more that would not fit the window is not opened, said
    if (r.tabs.length > tabs.length && r.tabs.length >= 2 && r.tabs.length * MIN_PANE_W > roomRef.current) {
      setTabNote(t('창이 좁아서 칸을 더 열 수 없어요. 창을 넓히거나 칸 하나를 닫아 주세요'))
      return
    }
    setTabs(r.tabs)
    shownTab.current = sid
    setTarget(sid)
    setView('terminal')
  }, [tabs, setTabs])
  const closeTabOf = useCallback((sid: string) => {
    const r = closeTab(tabs, lensSid, sid)
    setTabs(r.tabs)
    if (r.next) { shownTab.current = r.next; setTarget(r.next) }
  }, [tabs, lensSid, setTabs])
  // a session dragged from the left list over the right side: where it would go
  const [dropHint, setDropHint] = useState<string | null>(null)
  const toTerminal = useCallback(() => setLens('terminal'), [setLens])
  const lastShownSid = useRef(lensSid)
  // (a layout effect: it runs before the chat view's own effect, which takes the focus)
  useLayoutEffect(() => {
    if (lastShownSid.current && lensSid && lastShownSid.current !== lensSid) askChatFocus()
    lastShownSid.current = lensSid
  }, [lensSid])
  // (src/chat/termWarm.ts) the shown session's terminal settles once it has fitted while visible
  // (until then, shown as chat, it stays active under the opaque chat pane); in chat, one that replayed
  // first asks main for one redraw. Only where the chat is offered; terminal mode asks nothing
  const warmTerm = view === 'terminal' && lens.show ? shown?.terminal?.id : undefined
  useWarm(warmTerm, !!warmTerm, lensMode === 'chat')
  // who answers, the same object while nothing about it changed (the chat's rows are not drawn again for nothing)
  const chatArt = shown ? sessionArt(shown.sessionId) : ''
  const shownNoMon = shown ? noPokemon(shown) : false
  const who = useMemo(() => chatWho({ name: shown?.name ?? '', sprite: shown?.sprite ?? '', art: chatArt, noPokemon: shownNoMon }, workMode), [shown?.name, shown?.sprite, chatArt, shownNoMon, workMode])
  // and who answered at each answer's time (a swap changes only what comes after it); new when the cast or who changes
  const whoAt = useMemo(() => (shown ? makeWhoAt(shown.sessionId, who) : undefined), [shown?.sessionId, who, castVersion])
  const paneWhoAts = useRef(new Map<string, { who: ChatWho; version: number; fn: (at: number | null) => ChatWho }>())
  const paneWhoAt = (sid: string, paneWho: ChatWho) => {
    const hit = paneWhoAts.current.get(sid)
    if (hit && hit.who === paneWho && hit.version === castVersion) return hit.fn
    const fn = makeWhoAt(sid, paneWho)
    paneWhoAts.current.set(sid, { who: paneWho, version: castVersion, fn })
    return fn
  }
  // The composer under the chat: its handle (focus, 멈추기), and its control row from the side panel's own meters
  const composerRef = useRef<ComposerHandle | null>(null)
  const stopChat = useCallback(() => composerRef.current?.stop(), [])
  // The side panel's box while the chat is shown: a pointer to the composer, the same size (its text kept)
  const chatPointer = lensMode === 'chat' && view === 'terminal' && !!shown?.terminal
  // The 변경 사항 panel (src/changesWidth.ts): open or closed for every session (remembered), its width
  // remembered; it exists only while the chat of a window is shown, inside the chat's own area. While the left
  // panel, the conversation and the panel do not fit, the left panel shows as the rail: derived here on every
  // render, never stored (spawn-side-hidden is the user's own fold only), so it comes back by itself
  const [changesOpen, setChangesOpenState] = useState(() => { try { return readOpen(localStorage) } catch { return false } })
  const [chRemembered, setChRemembered] = useState<number | null>(() => { try { return readChangesWidth(localStorage) } catch { return null } })
  const [chTarget, setChTarget] = useState<{ file: string; toolId: string | null; n: number } | null>(null)
  const setChangesOpen = useCallback((open: boolean) => { setChangesOpenState(open); writeOpen(open); if (!open) setChTarget(null) }, [])
  const changesRoom = canOpen({ winW })
  const panelOn = lensMode === 'chat' && view === 'terminal' && mode !== 'widget' && changesOpen && canOpen({ winW }) && !!shown?.terminal
  const chBase = changesWidthFor(chRemembered, winW)
  const foldNow = expanded && autoFold({ winW, sideW: sideWidth, chW: Math.min(chBase, CH_MAX), open: changesOpen && changesRoom, chat: chatPointer, userHidden: sideHidden })
  const folded = sideHidden || foldNow
  // (the chat's area: the window less the left panel or the rail and the gaps)
  const chRoom = winW - (folded ? RAIL_W : sideWidth) - 12
  roomRef.current = chRoom
  // A row dragged by the pointer (src/pointerDrag.ts, not the browser's own drag: no system drag cursor,
  // the app's grabbing hand). On the list the row follows the pointer and the slot is taken from it; off the
  // list the row goes home and a small card follows; over the right side the hint says what a drop does
  // there (one update a frame). The handlers are this render's: the drag reads them through rowDrag
  const termBodyRef = useRef<HTMLDivElement>(null)
  const paneFull = tabs.length >= MAX_TABS
  const paneNarrow = tabs.length >= 1 && (tabs.length + 1) * MIN_PANE_W > chRoom
  const paneHint = () => paneFull ? t('나란히 볼 칸이 가득 찼어요 ({max}/{max})', { max: MAX_TABS }) : paneNarrow ? t('창이 좁아서 칸을 더 열 수 없어요. 창을 넓히거나 칸 하나를 닫아 주세요') : t('놓으면 옆에 나란히 열려요 ({n}/{max})', { n: tabs.length + 1, max: MAX_TABS })
  const within = (el: Element | null | undefined, p: Point, pad = 0) => {
    const b = el?.getBoundingClientRect()
    return !!b && b.width > 0 && p.x >= b.left && p.x < b.right && p.y >= b.top - pad && p.y < b.bottom + pad
  }
  const overPanes = (p: Point) => view === 'terminal' && within(termBodyRef.current, p)
  const dragFrame = useRef(0)
  // (the slide as started, for a drop that comes before the lifted row is drawn)
  const startedSlide = useRef<typeof rowSlide>(null)
  const endRowDrag = () => { cancelAnimationFrame(dragFrame.current); dragFrame.current = 0; startedSlide.current = null; setDropHint(null); setPaneDrop(null); setDragCard(null); setRowSlide(null); setLifted(null); rowDragged.current = null }
  // Over the right side, the half of the pane under the pointer says where the session would go (src/paneDrop.ts):
  // its left half to that pane's left, its right half to its right. One session shown is one pane
  const [paneDrop, setPaneDrop] = useState<{ left: number; width: number; hint: string; full: boolean } | null>(null)
  // off the list (or from the folded rail), a small card of the session follows the pointer
  const [dragCard, setDragCard] = useState<{ sid: string; x: number; y: number } | null>(null)
  const visiblePanes = () => (split ? paneSids : shown?.sessionId ? [shown.sessionId] : [])
  const spotAt = (p: Point) => {
    const b = termBodyRef.current?.getBoundingClientRect()
    if (!b || b.width <= 0) return null
    return dropSpot((p.x - b.left) / b.width, split ? fracs : [1])
  }
  // the place among the tabs a spot stands for (the tabs in order; one session shown and no tabs: that one)
  const tabsAt = (spot: { pane: number; side: 'left' | 'right' }) => {
    const base = tabs.length ? tabs : shown?.sessionId ? [shown.sessionId] : []
    const by = visiblePanes()[spot.pane]
    const k = by ? base.indexOf(by) : -1
    return { base, at: k < 0 ? base.length : spot.side === 'left' ? k : k + 1 }
  }
  // a session not open yet goes into one of n + 1 even slots (two shown: left end, middle, right end); one open
  // already moves by the half of a pane (dropSpot). Its place among the tabs: before the pane at that slot, or after the last
  const isUnopened = (sid: string | null | undefined) => !!sid && !(tabs.length ? tabs : shown?.sessionId ? [shown.sessionId] : []).includes(sid) && tabs.length < MAX_TABS
  const newSpotAt = (p: Point) => {
    const b = termBodyRef.current?.getBoundingClientRect()
    if (!b || b.width <= 0) return null
    const panes = visiblePanes()
    const s = addSpot((p.x - b.left) / b.width, panes.length)
    const base = tabs.length ? tabs : shown?.sessionId ? [shown.sessionId] : []
    const by = panes[s.at]
    const last = panes.length ? base.indexOf(panes[panes.length - 1]) : -1
    const at = by ? Math.max(0, base.indexOf(by)) : last >= 0 ? last + 1 : base.length
    return { ...s, at, base }
  }
  const showSpot = (p: Point, hint: string, full: boolean, sid?: string | null) => {
    const spot = overPanes(p) ? (isUnopened(sid) ? newSpotAt(p) : spotAt(p)) : null
    setPaneDrop(cur => {
      if (!spot) return cur ? null : cur
      return cur && cur.left === spot.left && cur.width === spot.width && cur.hint === hint ? cur : { left: spot.left, width: spot.width, hint, full }
    })
  }
  // a session put among the panes at the half it was let go over (opened beside, or moved there)
  const openAt = (sid: string, p: Point) => {
    const fresh = isUnopened(sid) ? newSpotAt(p) : null
    const spot = fresh ? null : spotAt(p)
    if (!fresh && !spot) { openInTab(sid); return }
    const { base, at } = fresh ?? tabsAt(spot!)
    const r = placeTab(base, sid, at)
    if (!r.ok) { setTabNote(t('{n}개까지 나란히 볼 수 있어요. 칸 하나를 닫고 다시 놓아 주세요', { n: MAX_TABS })); return }
    if (r.tabs.length > base.length && r.tabs.length >= 2 && r.tabs.length * MIN_PANE_W > roomRef.current) {
      setTabNote(t('창이 좁아서 칸을 더 열 수 없어요. 창을 넓히거나 칸 하나를 닫아 주세요'))
      return
    }
    setTabs(r.tabs)
    shownTab.current = sid
    setTarget(sid)
    setView('terminal')
  }
  const rowDrag = useRef({ move: (_p: Point) => {}, drop: (_p: Point) => {}, end: () => {} })
  rowDrag.current = {
    move: p => {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = requestAnimationFrame(() => {
        dragFrame.current = 0
        const list = rowsRef.current?.getBoundingClientRect()
        const inside = !!list && within(rowsRef.current, p, 4)
        const sid = rowDragged.current
        setDragCard(cur => (inside || !sid ? null : cur?.x === p.x && cur.y === p.y ? cur : { sid, x: p.x, y: p.y }))
        if (!inside) showSpot(p, paneHint(), paneFull || paneNarrow, sid)
        else setPaneDrop(null)
        if (!list) return
        setRowSlide(cur => {
          if (!cur) return cur
          if (!inside) return { ...cur, slot: listIdsRef.current.indexOf(cur.sid), out: { x: p.x, y: p.y } }
          const y = p.y - list.top
          const slot = dropSlot(cur.boxes.map(b => b.top + b.height / 2), y)
          return cur.y === y && cur.slot === slot && !cur.out ? cur : { ...cur, y, slot, out: null }
        })
      })
    },
    drop: p => {
      const slide = rowSlide ?? startedSlide.current
      const sid = slide?.sid ?? rowDragged.current
      endRowDrag()
      if (!sid) return
      const list = rowsRef.current
      if (slide && list && within(list, p, 4)) {
        // a list that changed under the drag drops nothing (its slots were measured on the old one)
        if (slide.order !== listIds.join(' ')) return
        const slot = dropSlot(slide.boxes.map(b => b.top + b.height / 2), p.y - list.getBoundingClientRect().top)
        // the new order lands where the rows already slid to: no transition for that frame; the dragged
        // row glides from where it was let go into its place (rowSettle, after the new order is drawn)
        const el = rowEls.current.get(sid)
        if (el) rowSettle.current = { sid, top: el.getBoundingClientRect().top }
        setRowSettling(true)
        reorderRow(sid, slot)
        requestAnimationFrame(() => requestAnimationFrame(() => setRowSettling(false)))
      } else if (overPanes(p)) openAt(sid, p)
      // (anywhere else a drop does nothing: the row goes back)
    },
    end: endRowDrag,
  }
  // A pane dragged by its head moves among the open panes as a row does in the list (src/sessionOrder.ts):
  // the head follows the pointer, the others slide aside, and it lands where it was let go. (The lit half,
  // src/paneDrop.ts, is for a session brought in from the list or the rail, not one already open.)
  const paneHeadEls = useRef(new Map<string, HTMLElement>())
  const [paneSlide, setPaneSlide] = useState<{ sid: string; boxes: { top: number; height: number }[]; order: string; startX: number; x: number; slot: number } | null>(null)
  const paneSlideRef = useRef<typeof paneSlide>(null)
  const [paneSettling, setPaneSettling] = useState(false)
  const paneSlot = (boxes: readonly { top: number; height: number }[], x: number) => dropSlot(boxes.map(b => b.top + b.height / 2), x)
  const paneDrag = useRef({ start: (_sid: string, _from: Point) => {}, move: (_sid: string, _p: Point) => {}, drop: (_sid: string, _p: Point) => {}, cancel: () => {} })
  paneDrag.current = {
    start: (sid, from) => {
      // (left and width stand in for a row's top and height: the same slot and slide sums, sideways)
      const boxes = paneSids.map(s => { const b = paneHeadEls.current.get(s)?.getBoundingClientRect(); return { top: b?.left ?? 0, height: b?.width ?? 0 } })
      const from0 = paneSids.indexOf(sid)
      if (from0 < 0 || boxes.some(b => b.height <= 0)) return
      const slide = { sid, boxes, order: paneSids.join(' '), startX: from.x, x: from.x, slot: from0 }
      paneSlideRef.current = slide
      setPaneSlide(slide)
    },
    move: (_sid, p) => {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = requestAnimationFrame(() => {
        dragFrame.current = 0
        setPaneSlide(cur => {
          if (!cur) return cur
          const slot = paneSlot(cur.boxes, p.x)
          const next = cur.x === p.x && cur.slot === slot ? cur : { ...cur, x: p.x, slot }
          paneSlideRef.current = next
          return next
        })
      })
    },
    drop: (sid, p) => {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = 0
      const slide = paneSlideRef.current
      paneSlideRef.current = null
      // the new order is drawn where the heads already slid to: no transition frame
      setPaneSettling(true)
      setPaneSlide(null)
      requestAnimationFrame(() => requestAnimationFrame(() => setPaneSettling(false)))
      // the panes changed under the drag (one closed, one came): nothing moves
      if (!slide || slide.sid !== sid || slide.order !== paneSids.join(' ')) return
      const slot = paneSlot(slide.boxes, p.x)
      const n = paneSids.length
      const base = tabs.length ? tabs : paneSids
      const at = slot < n ? base.indexOf(paneSids[slot]) : base.indexOf(paneSids[n - 1]) + 1
      if (at < 0) return
      const r = placeTab(base, sid, at)
      if (r.ok && r.tabs.join(' ') !== tabs.join(' ')) setTabs(r.tabs)
    },
    cancel: () => {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = 0
      paneSlideRef.current = null
      setPaneSlide(null)
    },
  }
  // A row (or, the left panel folded, a session of the rail) picked up by the pointer (src/pointerDrag.ts)
  const startRowDrag = (e: React.PointerEvent<HTMLElement>, sid: string) => {
    const rowEl = e.currentTarget
    const pointerId = e.pointerId
    const i = listIds.indexOf(sid)
    trackPointerDrag(e, {
      onStart: (from, now) => {
        rowDragged.current = sid
        setLifted(sid)
        const boxes = listIds.map(id => rowEls.current.get(id)?.getBoundingClientRect())
        const top0 = rowsRef.current?.getBoundingClientRect().top ?? 0
        const startY = from.y - top0
        // (the list folded away: no row slides, the card follows)
        if (i >= 0 && !boxes.some(b => !b || b.height === 0)) {
          const slide = { sid, boxes: boxes.map(b => ({ top: b!.top - top0, height: b!.height })), slot: i, order: listIds.join(' '), startY, y: startY, out: null }
          startedSlide.current = slide
          setRowSlide(slide)
        }
        // (the pointer stays this drag's even off the window)
        try { rowEl.setPointerCapture(pointerId) } catch { /* gone already */ }
        rowDrag.current.move(now)
      },
      onMove: p => rowDrag.current.move(p),
      // let go off the window: the session goes out to the session board
      onDrop: p => { const r = rowById.get(sid); if (r?.terminal && outsideWindow(p)) { rowDrag.current.end(); sendToDeck(r.terminal.id, p); return } rowDrag.current.drop(p) },
      onCancel: () => rowDrag.current.end(),
    })
  }
  const chWidth = clampChangesWidth(chBase, chRoom)
  const chMax = clampChangesWidth(CH_MAX, chRoom)
  // The split view (src/splitPanes.ts): two or three open tabs side by side, each with its own header,
  // conversation and composer (or terminal); the 변경 사항 panel only without it
  const paneSids = view === 'terminal' && mode !== 'widget' ? panesFor(tabs.filter(sid => !!rowById.get(sid)?.terminal && !onDeck(rowById.get(sid))), shown?.sessionId, chRoom) : []
  const split = paneSids.length >= 2
  // the panes' widths, kept per pane count (dragged at their edges; even until then)
  const [paneFracsKept, setPaneFracsKept] = useState<Record<string, number[]>>(() => { try { return JSON.parse(localStorage.getItem('spawn-pane-fracs') || '{}') || {} } catch { return {} } })
  const fracs = fitFracs(fracsFor(paneFracsKept[paneSids.length], paneSids.length), chRoom)
  // open tabs that do not fit beside the others now (the window made narrower after they were opened)
  const hiddenPanes = split ? tabs.filter(sid => !!rowById.get(sid)?.terminal && !paneSids.includes(sid)) : []
  const setFracs = (next: number[] | null, save: boolean) => {
    setPaneFracsKept(cur => {
      const all = { ...cur }
      if (next) all[paneSids.length] = next; else delete all[paneSids.length]
      if (save) { try { localStorage.setItem('spawn-pane-fracs', JSON.stringify(all)) } catch { /* only a convenience */ } }
      return all
    })
  }
  const chPanel = panelOn && !split
  // (the right side gone black until a restart, 2026-11-26: one line in spawn.log when the page sees it; src/blankWatch.ts)
  const blankState = useRef<BlankState | null>(null)
  blankState.current = { view, mode, lensMode, rows: rows.length, withTerminal: withTerminal.length, targetHasTerm: withTerminal.some(r => r.sessionId === target), shownHasTerm: !!shown?.terminal, split, panes: paneSids.length }
  useEffect(() => {
    let logged = false
    const look = () => {
      if (document.visibilityState !== 'visible' || !blankState.current) return
      const line = blankLine(blankState.current, readBlankDom(termBodyRef.current))
      if (line && !logged) console.error(line)
      logged = !!line
    }
    const timer = setInterval(look, 15_000)
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [])
  // each pane's composer handle (멈추기, focus); the session in view uses composerRef (the side panel's pointer uses it)
  const paneRefs = useRef(new Map<string, React.MutableRefObject<ComposerHandle | null>>())
  const paneRef = (sid: string): React.MutableRefObject<ComposerHandle | null> => {
    if (sid === shown?.sessionId) return composerRef
    let r = paneRefs.current.get(sid)
    if (!r) { r = { current: null }; paneRefs.current.set(sid, r) }
    return r
  }
  const focusPane = (sid: string) => { if (sid !== shown?.sessionId) { shownTab.current = sid; setTarget(sid) } }
  const setChangesWidth = (px: number | null, save: boolean) => {
    if (px === null) { setChRemembered(null); writeChangesWidth(null); return }
    const w = clampChangesWidth(px, chRoom)
    setChRemembered(w)
    if (save) writeChangesWidth(w)
  }
  // a diff block's +N −N: the panel opens at that file and scrolls to that edit
  const openChangesAt = useCallback((p: { file: string; toolId: string }) => { setChangesOpen(true); setChTarget({ file: p.file, toolId: p.toolId, n: Date.now() }) }, [setChangesOpen])
  const toggleChanges = useCallback(() => setChangesOpen(!changesOpen), [changesOpen, setChangesOpen])
  // the rail's "unfold" (and its account button) while the panel folded it: the panel closes, so the left panel can come back
  const unfoldSide = () => { if (!sideHidden && foldNow) setChangesOpen(false); else toggleSide() }
  // a session gone: the chat's per-session memory (scroll, open rows) goes with it
  const chatSeen = useRef(new Set<string>())
  useEffect(() => {
    const now = new Set(terminals.map(t => t.id))
    for (const id of chatSeen.current) if (!now.has(id)) forgetChatTerminal(id)
    chatSeen.current = now
  }, [terminals])
  // The left list: 상세 or 간략 (src/sessionList.ts), and the open session's row kept in sight
  const listMode = useListMode()
  const compact = listMode === 'compact'
  const rowEls = useRef(new Map<string, HTMLElement>())
  // (also when the panel unfolds: a row picked from the rail while it was folded comes into sight)
  useEffect(() => {
    if (shown?.sessionId && !(expanded && folded)) rowEls.current.get(shown.sessionId)?.scrollIntoView({ block: 'nearest' })
  }, [shown?.sessionId, listMode, folded, expanded])
  // The header's rename field belongs to the session it opened on: another session shown (Ctrl+Tab,
  // the rail, a close) drops it, so it cannot come back stale with the first one
  useEffect(() => {
    const cur = renamingRef.current
    if (cur?.at === 'header' && cur.id !== shown?.sessionId) { renamingRef.current = null; setRenaming(null) }
  }, [shown?.sessionId])
  // In widget mode, the first session waiting on a question (its own output, or the hooks' needs-you)
  const askRow = expanded ? undefined : withTerminal.find(r => !onDeck(r) && r.terminal?.status === 'running' && (r.terminal.asking || r.mood === 'needs-you'))

  // A new terminal becomes the one in front (not one the start reopens: the last run's session in view stays)
  const lastCount = useRef(terminals.length)
  useEffect(() => {
    if (terminals.length > lastCount.current && !reopening) setTarget(terminals[terminals.length - 1].sessionId)
    lastCount.current = terminals.length
  }, [terminals])

  // The last limits any session reported, kept by the server with no session open
  const lim = meters.limits
  // 설정 › 계정: with more than one account the usage card is one group per account, and a new session can be sent out under one
  const { accounts: accountInfo, multi: multiAccounts } = useAccounts()
  const fiveHour = limitNow(lim?.fiveHour, lim?.fiveHourResetsAt)
  const sevenDay = limitNow(lim?.sevenDay, lim?.sevenDayResetsAt)
  // A window that has reset starts again at the next use: no reset time to show yet
  const fiveReset = fiveHour === 0 ? undefined : lim?.fiveHourResetsAt
  const sevenReset = sevenDay === 0 ? undefined : lim?.sevenDayResetsAt
  // the extra-usage limit (can run past 100 once exceeded): only the /usage card shows it
  const extra = limitNow(lim?.spendLimit, lim?.spendLimitResetsAt)
  const extraReset = extra === 0 ? undefined : lim?.spendLimitResetsAt
  const claudeOpen = rows.some(r => r.terminal?.status === 'running' && (r.terminal.tool ?? 'claude') === 'claude')
  // the composer's control row: the shown session's model and context as its row shows them, the usage as the panel's
  // the composer's usage: the account the shown session runs under (with one account, the card's own numbers)
  const usageOf = (l: typeof lim): ComposerControl['usage'] => {
    const five = limitNow(l?.fiveHour, l?.fiveHourResetsAt)
    const week = limitNow(l?.sevenDay, l?.sevenDayResetsAt)
    const ex = limitNow(l?.spendLimit, l?.spendLimitResetsAt)
    return {
      ...(typeof five === 'number' ? { fiveHour: five } : {}), ...(typeof week === 'number' ? { weekly: week } : {}),
      ...(typeof ex === 'number' ? { extra: ex } : {}),
      ...(five !== 0 && l?.fiveHourResetsAt ? { fiveHourResetsAt: l.fiveHourResetsAt } : {}), ...(week !== 0 && l?.sevenDayResetsAt ? { weeklyResetsAt: l.sevenDayResetsAt } : {}),
      ...(ex !== 0 && l?.spendLimitResetsAt ? { extraResetsAt: l.spendLimitResetsAt } : {}),
    }
  }
  const controlOf = (shown: Row | undefined): ComposerControl => {
    const used = shown?.meter?.context.used
    const size = shown?.meter?.context.size ?? null
    const left = typeof used === 'number' ? Math.max(0, Math.min(100, 100 - used)) : null
    const leftTokens = left !== null && size ? Math.round((size * left) / 100) : null
    const tip = left === null ? t('남은 컨텍스트')
      : leftTokens !== null ? t('남은 컨텍스트 {left} / {size} ({pct}%)', { left: tokens(leftTokens), size: tokens(size!), pct: Math.round(left) })
      : t('남은 컨텍스트 {pct}%', { pct: Math.round(left) })
    const barLabel = sessionRowParts({ title: shown?.title ?? null, name: shown?.name ?? '', project: shown?.project ?? '', level: null, helpers: 0, shell: false }, workMode).barLabel
    return {
      model: modelLabel(shown?.meter?.model, shown?.session?.model) || null,
      effort: shown?.meter?.effort ?? null,
      context: { left, tip, label: barLabel },
      usage: usageOf(multiAccounts ? limitsFor(meters, shown?.terminal?.account) : lim),
    }
  }
  const chatControl = useMemo<ComposerControl>(() => controlOf(shown), [shown?.meter, shown?.session?.model, shown?.title, shown?.name, shown?.project, workMode, fiveHour, sevenDay, extra, fiveReset, sevenReset, extraReset, multiAccounts, meters.limitsByAccount, shown?.terminal?.account, lang()]) // eslint-disable-line react-hooks/exhaustive-deps
  // the session board's tiles (src/deck/DeckApp.tsx): what each shows, as this page knows it, sent when it changes
  useEffect(() => {
    if (!bridge?.deck) return
    const facts: Record<string, BoardTile> = {}
    for (const id of deck.ids) {
      const r = withTerminal.find(x => x.terminal?.id === id)
      if (!r?.terminal) continue
      const parts = sessionHeaderParts({ ...r, noPokemon: noPokemon(r) }, workMode)
      facts[id] = {
        sessionId: r.sessionId, name: parts.name ?? t('새 세션'), title: r.title ?? '', sprite: r.sprite ?? '', state: r.mood, stateLabel: t(MOOD_LABEL[r.mood]),
        project: r.project ?? '', branch: r.branch ?? null,
        who: chatWho({ name: r.name ?? '', sprite: r.sprite ?? '', art: sessionArt(r.sessionId), noPokemon: noPokemon(r) }, workMode),
        control: controlOf(r), mode: effectiveMode(r.terminal, 'window', lensAll), chatOk: lensAvailability(r.terminal, 'window').enabled,
        picture: parts.picture, ownName: ownName(r) ?? null,
        account: multiAccounts && (r.terminal.tool ?? 'claude') === 'claude' ? (accountList.find(a => a.id === (r.terminal?.account ?? 'main'))?.label ?? null) : null,
        ...(multiAccounts && (r.terminal.tool ?? 'claude') === 'claude' ? { accountId: r.terminal.account ?? 'main', accounts: accountList, reloadCost: reloadCost(r.meter?.context), switchBusy: r.mood === 'working' || switching === r.sessionId } : {}),
      }
    }
    pushTiles(facts)
  })
  // a tile sent back from the board: this window shows that session
  const rowsNow = useRef(withTerminal)
  rowsNow.current = withTerminal
  // a tile's header renamed on the board: renamed here, as this window's own header does
  const commitRef = useRef(commitRename)
  commitRef.current = commitRename
  useEffect(() => bridge?.deck?.onRename(({ id, name }) => {
    const r = rowsNow.current.find(x => x.terminal?.id === id)
    if (r) commitRef.current(r, name)
  }), [])
  useEffect(() => bridge?.deck?.onBack(id => {
    const r = rowsNow.current.find(x => x.terminal?.id === id)
    if (!r) return
    setTarget(r.sessionId)
    setView('terminal')
    setExpanded(true)
  }), [])
  // a session gone out to the board leaves this window's tabs (it is no longer one of its panes)
  useEffect(() => {
    const left = tabs.filter(sid => !onDeck(rowById.get(sid)))
    if (left.length !== tabs.length) setTabs(left)
  }, [deck.ids.join(' ')]) // eslint-disable-line react-hooks/exhaustive-deps
  const [usageModal, setUsageModal] = useState(false)
  // 실행 중 패널 (src/components/ProcessPanel.tsx): the top bar's memory figure, read every 10 s (the OS's two numbers)
  const [procsOpen, setProcsOpen] = useState(false)
  // (a session row's right-click menu opens the panel on that session only)
  const [procsFocus, setProcsFocus] = useState<string | null>(null)
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  useEffect(() => {
    if (!rowMenu) return
    const off = (e: Event) => { if (!(e.target as Element)?.closest?.('.w-row-menu')) setRowMenu(null) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setRowMenu(null) } }
    document.addEventListener('pointerdown', off, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('blur', off)
    return () => { document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', off) }
  }, [rowMenu])
  const [mem, setMem] = useState<{ total: number; free: number } | null>(null)
  useEffect(() => {
    if (!bridge?.procs) return
    let gone = false
    const read = () => { void bridge!.procs!.mem().then(m => { if (!gone) setMem(m) }, () => {}) }
    read()
    const timer = setInterval(read, 10_000)
    return () => { gone = true; clearInterval(timer) }
  }, [])
  const openUsage = usageOpener(() => setUsageModal(true))
  const showClaudeLimits = typeof fiveHour === 'number' || typeof sevenDay === 'number' || claudeOpen
  // Codex CLI's windows, labelled by their length (5 hours, a week on today's plans)
  // (none while other AI tools are switched off, src/features.ts: Claude's rows only)
  const codexLimits = shownCodexLimits(meters.codexLimits)
  const codexRows = ([['primary', codexLimits?.primary], ['secondary', codexLimits?.secondary]] as const)
    .filter((e): e is readonly ['primary' | 'secondary', CodexWindow] => !!e[1])
    .map(([key, w]) => {
      const value = limitNow(w.usedPercent, w.resetsAt ?? undefined)
      const m = w.windowMinutes ?? 0
      const day = 24 * 60
      const label = !m ? 'Codex' : m === 300 ? t('Codex 5시간') : m === 7 * day ? t('Codex 주간') : m >= 28 * day && m <= 31 * day ? t('Codex 월간')
        : m >= day ? t('Codex {d}일', { d: Math.round(m / day) }) : t('Codex {h}시간', { h: Math.max(1, Math.round(m / 60)) })
      const reset = value !== 0 && w.resetsAt ? (m > 24 * 60 ? resetText(w.resetsAt) : formatClockTime(w.resetsAt)) : null
      return { key, label, value, reset }
    })

  /** Where the next throw goes: a new session (optionally in a picked folder) or a resumed one */
  const [throwing, setThrowing] = useState<{ cwd?: string; resume?: PastSession } | null>(null)

  const launch = async (pick: boolean) => {
    if (!bridge) return
    if (missing.length) { setNote(t('먼저 위의 준비 카드에서 필요한 프로그램을 설치해주세요.')); return }
    let cwd: string | undefined
    if (pick) {
      const chosenDir = await bridge.terminals.pickFolder()
      if (!chosenDir) return
      cwd = chosenDir
    }
    sendOut({ cwd })
  }

  /** 작업 폴더 나눠서 새 세션: a repo picked, its worktree on a new branch made beside it, the session opened there */
  const launchWorktree = async () => {
    if (!bridge?.worktree) return
    if (missing.length) { setNote(t('먼저 위의 준비 카드에서 필요한 프로그램을 설치해주세요.')); return }
    const repo = await bridge.terminals.pickFolder()
    if (!repo) return
    const r = await bridge.worktree.create(repo)
    if (!r.ok) { setNote(r.reason === 'not-git' ? t('git 저장소 폴더를 골라 주세요') : t('작업 폴더를 만들지 못했어요. 커밋이 하나도 없거나 같은 이름의 브랜치가 있는지 확인해 주세요')); return }
    setNote(t('{branch} 브랜치의 새 작업 폴더에서 시작해요', { branch: r.branch }))
    sendOut({ cwd: r.path })
  }

  /**
   * Who goes with a new or resumed session: the trainer picks (ThrowPicker), or in 업무 모드
   * the app picks as a restored session does, with no Pokémon on screen (src/workMode.ts).
   * With nobody resting the session opens without one, and the server sends it the next to rest
   */
  // 박스's 이 포켓몬과 새 세션 (BoxView.tsx): a new session in the default folder, that Pokémon going with it (the
  // picker skipped: it was chosen there). Only one resting can go; the sessions view opens on it
  const startWithRef = useRef<(uid: string) => void>(() => {})
  startWithRef.current = (uid: string) => {
    if (!bridge) return
    if (missing.length) { setNote(t('먼저 위의 준비 카드에서 필요한 프로그램을 설치해주세요.')); return }
    if (!dex || !restingOf(dex).includes(uid)) { setNote(t('그 포켓몬은 지금 일하는 중이에요')); return }
    const tool = sessionTools(settings.session).defaultTool
    void openSession(tool && tool !== 'claude' ? { tool } : {}, uid)
    setView('terminal'); setExpanded(true)
  }
  useEffect(() => {
    const on = (e: Event) => { const uid = (e as CustomEvent).detail; if (typeof uid === 'string' && uid) startWithRef.current(uid) }
    window.addEventListener('spawn:start-with', on)
    return () => window.removeEventListener('spawn:start-with', on)
  }, [])

  const sendOut = (where: { cwd?: string; resume?: PastSession }) => {
    // (no picker to choose the AI tool: a new session takes the default one, a resumed one its own)
    const tool = where.resume ? undefined : sessionTools(settings.session).defaultTool
    const how = { ...where, ...(tool && tool !== 'claude' ? { tool } : {}) }
    if (!dex || !restingOf(dex).length) {
      void openSession(how, null)
      // (업무 모드: the session is open, which is all it needs to say)
      if (!workMode && dex) setNote(t('쉬고 있는 포켓몬이 없어서 포켓몬 없이 열었어요. 한 마리가 쉬게 되면 바로 함께해요.'))
      return
    }
    if (workMode) {
      void openSession(how, autoPartner(dex, where.resume ? dex.remembered?.[where.resume.id] : null))
      return
    }
    setThrowing(where)
  }

  /**
   * A new (or resumed) session. With a uid that Pokémon goes with it: the session is dressed in it
   * first (the tab must never show a bare Poké Ball) and held in pendingThrows until the throw is
   * answered. With null only the terminal opens; the session waits for the next Pokémon to rest.
   * `quiet` (the restore at startup): no terminal view and no note about the throw
   */
  // 3단계: a session continued under another account, from the account chip in its header (AccountSwitch.tsx asked
  // first, in the app); never while it works. `switching`: the pane says so until the session is back
  const [switching, setSwitching] = useState<string | null>(null)
  const switchAccountOf = async (row: { sessionId: string; mood?: string; terminal?: { id: string } }, account: string) => {
    const term = row.terminal
    if (!bridge || !term) return
    if (row.mood === 'working') { setNote(t('일하는 중에는 계정을 바꿀 수 없어요. 끝난 뒤에 다시 해 주세요')); return }
    setSwitching(row.sessionId)
    try {
      const r = await bridge.terminals.switchAccount(term.id, account)
      if (!r.ok) setNote(t('계정을 바꾸지 못했어요 ({reason})', { reason: r.reason ?? t('알 수 없는 이유') }))
    } finally {
      setSwitching(null)
    }
  }
  /** The folder menu's pick: the session moved with its conversation (`/cd`), or another tool's new session there */
  const [movingFolder, setMovingFolder] = useState<ReadonlySet<string>>(() => new Set())
  const terminalsNow = useRef(terminals)
  terminalsNow.current = terminals
  const moveFolderOf = async (term: TerminalInfo, dir: string, chat: boolean) => {
    if (!bridge) return
    if ((term.tool ?? 'claude') !== 'claude') { void openSession({ cwd: dir, tool: term.tool }, null); return }
    const { id } = term
    const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
    setMovingFolder(s => new Set(s).add(id))
    try {
      const send = chat && bridge.chat
        ? chatSend(id, { bridge: bridge.chat, readScreen: termText, readDim: termDim, now: Date.now, sleep, outbox: outboxFor(id), newId: newSendId, status: chatStore.get(id)?.status ?? null, baseline: 0 })
        : async (text: string) => { const r = await bridge!.terminals.send(id, text); return r.ok ? { ok: true as const } : { ok: false as const, reason: r.reason ?? '' } }
      const r = await moveFolder(dir, { send, sleep, read: () => termText(id), alive: () => terminalsNow.current.some(x => x.id === id && x.status === 'running') })
      if (r.ok) await bridge.terminals.moved?.(id, dir)
      else setTabNote(t(r.why === 'send' ? sendNote(r.reason) : '폴더가 바뀌었는지 확인하지 못했어요. 터미널을 확인해 주세요'))
    } finally { setMovingFolder(s => { const n = new Set(s); n.delete(id); return n }) }
  }
  const folderMenu = (row: { project: string; mood?: string; terminal?: TerminalInfo; session?: { main?: { needsYou?: { kind?: string } } } | null; shell?: boolean }, chat: boolean) => {
    const term = row.terminal
    if (!term || !row.project || row.shell || !bridge?.terminals.folders) return undefined
    return <FolderMenu name={row.project} cwd={term.cwd} moves={(term.tool ?? 'claude') === 'claude'} busy={row.mood === 'working' || !!term.asking || (row.mood === 'needs-you' && row.session?.main?.needsYou?.kind === 'permission')} moving={movingFolder.has(term.id)}
      onPick={dir => { void moveFolderOf(term, dir, chat) }} />
  }
  const accountList = multiAccounts ? [{ id: 'main', label: accountLabel(accountInfo, 'main', t('기본 계정')) }, ...(accountInfo?.extra ?? []).map(a => ({ id: a.id, label: a.label || t('이름 없는 계정') }))] : []
  /** The account chip beside a session's name (several accounts, a Claude session); a button on the selected one */
  const accountChip = (row: { sessionId: string; mood?: string; terminal?: { id: string; tool?: string; account?: string }; meter?: { context?: Parameters<typeof reloadCost>[0] } }, on: boolean) => {
    const term = row.terminal
    if (!multiAccounts || !term || (term.tool && term.tool !== 'claude')) return undefined
    return <AccountSwitch accounts={accountList} current={term.account ?? 'main'} cost={reloadCost(row.meter?.context)} busy={row.mood === 'working' || switching === row.sessionId}
      onSwitch={on ? (id: string) => { void switchAccountOf(row, id) } : undefined} />
  }

  const openSession = async (where: { cwd?: string; resume?: PastSession; tool?: string }, uid: string | null, quiet = false): Promise<void> => {
    setThrowing(null)
    if (!bridge) return
    const sessionId = where.resume?.id ?? crypto.randomUUID()
    const mon = uid ? dex?.mons?.[uid] : undefined
    if (mon) castSession(sessionId, mon.dex, mon.shiny)
    if (uid !== null) pendingThrows.current.add(sessionId)
    let opened: string | null = null
    try {
      const r = await bridge.terminals.create(where.resume ? { cwd: where.resume.cwd, resume: where.resume.id, ...(where.tool ? { tool: where.tool } : {}) } : { sessionId, ...(where.cwd ? { cwd: where.cwd } : {}), ...(where.tool ? { tool: where.tool } : {}),  })
      if ('error' in r) { setNote(t('세션을 열 수 없어요: {error}', { error: r.error })); return }
      opened = r.sessionId
      if (uid !== null) {
        pendingThrows.current.add(r.sessionId)
        const thrown = await bridge.game.throw(r.sessionId, uid)
        // (업무 모드: the session is open, which is all it needs to say; these speak of the partner.
        // A quiet open is a restore at startup: the server gives it the next Pokémon, no note)
        if (!thrown.ok && !quiet && !workModeRef.current) setNote(thrown.reason === 'busy' ? t('세션은 열렸어요. 고른 파트너가 다른 세션에서 일하고 있어서 다른 파트너가 함께해요.') : thrown.reason === 'no-token' ? t('세션은 열렸어요. 서버와 연결되는 중이라 파트너는 잠시 뒤에 배정돼요.') : t('세션은 열렸지만 파트너를 배정하지 못했어요 ({reason})', { reason: thrown.reason ?? t('알 수 없는 이유') }))
      }
      // (a quiet open is the start's reopening: the session in view stays the one the last run left)
      if (!quiet) setTarget(r.sessionId)
      if (where.resume && !quiet) { setView('terminal'); setExpanded(true) }
    } finally {
      pendingThrows.current.delete(sessionId)
      if (opened) pendingThrows.current.delete(opened)
    }
  }

  /** A plain shell tab (PowerShell): no Pokémon goes with it; at most MAX_SHELLS */
  const MAX_SHELLS = 3 // (past Chromium's ~16 WebGL contexts a terminal falls back to the DOM renderer: TerminalPanel's onContextLoss)
  /** A new shell; true when one opened (at the limit or on an error it leaves a note and says false) */
  // 설정 › 계정: an account added (or 다시 로그인) opens its login tab here, in the terminal view (src/accounts.ts)
  useEffect(() => {
    const onLogin = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (!bridge || typeof id !== 'string') return
      void bridge.terminals.create({ tool: 'login', account: id }).then(r => {
        if ('error' in r) { setNote(t('세션을 열 수 없어요: {error}', { error: r.error })); return }
        setTarget(r.sessionId)
        setView('terminal')
        setExpanded(true)
      })
    }
    window.addEventListener('spawn:account-login', onLogin)
    return () => window.removeEventListener('spawn:account-login', onLogin)
  }, [])
  // 대시보드 › 인증 필요 › 연결하기, when signing in from the board failed (src/components/TodayBoard.tsx): a Claude Code
  // tab under that account, asked in words to sign the app in, sent once its prompt row is empty
  useEffect(() => {
    const onAuth = (e: Event) => {
      const d = (e as CustomEvent<{ account?: string; section?: string; server?: string | null }>).detail
      const account = d?.account
      if (!bridge || typeof account !== 'string') return
      // (the request says what and why, so the session can do it: the server's own authenticate tool when known)
      const app = d?.server ? d.server.replace(/^claude\.ai\s+/i, '') : ({ calendar: t('캘린더'), mail: t('메일'), slack: 'Slack', issues: t('이슈') } as Record<string, string>)[d?.section ?? ''] ?? t('앱')
      const tool = d?.server ? `mcp__${d.server.replace(/[^A-Za-z0-9_-]/g, '_')}__authenticate` : null
      const ask = tool
        ? t('대시보드에서 {app}이(가) 인증 필요로 나와서 다시 연결하려고 해요. {tool} 도구로 인증을 시작하고, 받은 주소를 브라우저로 열어 주세요.', { app, tool })
        : t('대시보드에서 {app}이(가) 인증 필요로 나와서 다시 연결하려고 해요. 인증이 필요한 연결 앱의 인증을 시작하고, 받은 주소를 브라우저로 열어 주세요.', { app })
      void bridge.terminals.create({ tool: 'claude', account }).then(r => {
        if ('error' in r) { setNote(t('세션을 열 수 없어요: {error}', { error: r.error })); return }
        pendingCommand.current.set(r.id, ask)
        setTarget(r.sessionId)
        setView('terminal')
        setExpanded(true)
      })
    }
    window.addEventListener('spawn:mcp-auth', onAuth)
    return () => window.removeEventListener('spawn:mcp-auth', onAuth)
  }, [])
  const openShell = async (): Promise<boolean> => {
    if (!bridge) return false
    if (terminals.filter(tm => tm.tool === 'shell' && tm.status === 'running').length >= MAX_SHELLS) {
      setNote(t('셸은 {n}개까지 열 수 있어요.', { n: MAX_SHELLS }))
      return false
    }
    const r = await bridge.terminals.create({ tool: 'shell' })
    if ('error' in r) { setNote(t('세션을 열 수 없어요: {error}', { error: r.error })); return false }
    setTarget(r.sessionId)
    setView('terminal')
    return true
  }

  const resume = async (past: PastSession) => {
    setPicking(false)
    if (!bridge) return
    // The Pokémon that worked this session comes back with it, if it is resting
    const remembered = dex?.remembered?.[past.id]
    if (dex && remembered && restingOf(dex).includes(remembered)) { await openSession({ resume: past }, remembered); return }
    sendOut({ resume: past })
  }

  // The sessions open when the app last closed come back at start (설정 › 세션), every one of them:
  // each with the Pokémon that worked it when that one rests, else the next resting one no other
  // session remembers, else with none (it waits for the next to rest, as a new session does).
  // A Pokémon goes with one session only (src/resting.ts restorePicks)
  const restored = useRef(false)
  useEffect(() => {
    if (!bridge) { setReopening(false); return }
    if (restored.current || !dex) return
    restored.current = true
    void (async () => {
      const open = await bridge.terminals.restorable().catch(() => [])
      try {
      // A session coming back may hold its own Pokémon still (the last run's record): that one is not taken
      const back = new Set(open.map(s => s.sessionId))
      const held = Object.fromEntries(Object.entries(dex.assign ?? {}).filter(([sid]) => !back.has(sid)))
      const picks = restorePicks(
        open.filter(s => s.tool !== 'shell').map(s => ({ id: s.sessionId, remembered: dex.remembered?.[s.sessionId] })),
        restingOf({ ...dex, assign: held }),
      )
      for (const s of open) {
        // A shell tab comes back as a fresh shell in its folder, with no Pokémon, under its own id (its place on the board)
        if (s.tool === 'shell') { await bridge.terminals.create({ cwd: s.cwd, tool: 'shell', sessionId: s.sessionId }); continue }
        const uid = picks.get(s.sessionId) ?? null
        // Every tab comes back under its own id (so with its Pokémon): Claude Code and Codex CLI
        // resume their conversation, another tool opens anew in the same folder
        await openSession({ resume: { id: s.sessionId, cwd: s.cwd } as PastSession, ...(s.tool && s.tool !== 'claude' ? { tool: s.tool } : {}) }, uid, true)
      }
      } finally { setReopening(false) }
    })()
  }, [dex]) // eslint-disable-line react-hooks/exhaustive-deps

  const closeSession = (r: Row) => {
    if (!r.terminal) return
    if (settings.session.confirmClose && closing !== r.sessionId) { setClosing(r.sessionId); return }
    setClosing(null)
    bridge?.terminals.close(r.terminal.id)
  }

  const openIds = new Set(terminals.filter(t => t.status === 'running').map(t => t.sessionId))

  const doSwap = async (sessionId: string, uid: string) => {
    setSwapFor(null)
    if (!bridge) return
    // Drawn as the new Pokémon at once; the server's update confirms it (or it goes back).
    // A tab placing its first one waits for the server: a refusal leaves no picture to undo
    const before = monOf(sessionId)
    const next = dex?.mons?.[uid]
    if (next && before) castSession(sessionId, next.dex, next.shiny)
    const r = await bridge.game.swap(sessionId, uid)
    if (!r.ok) {
      if (before) castSession(sessionId, before.dex, before.shiny)
      setNote(t('교체하지 못했어요 ({reason})', { reason: r.reason === 'busy' ? t('다른 세션에서 일하는 중') : r.reason === 'ended' ? t('끝난 세션') : r.reason ?? t('알 수 없음') }))
    }
  }

  // The header's profile (or 로그인): right of the logo, or in 업무 모드 in the logo's place
  // (spawn-ui Account, plan 5c; the 로그인 keeps .w-signin as the harness's hook)
  const accountButton = cloud?.enabled && (
    <Account className={cloud.user ? undefined : 'w-signin'}
      user={cloud.user ? { name: cloud.user.name ?? cloud.user.email ?? '?', photo: cloud.user.avatar ?? undefined } : undefined}
      initial={cloud.user ? (cloud.user.name ?? cloud.user.email ?? '?').slice(0, 1) : undefined}
      title={cloud.user ? `${cloud.user.email ?? ''}${cloud.lastSyncAt ? ` · ${t('{time} 동기화', { time: new Date(cloud.lastSyncAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })}` : ''}` : undefined}
      onOpen={() => setAccountOpen(!accountOpen)}
      signInLabel={t('로그인')} signInTitle={workMode ? t('Google로 로그인') : t('Google 계정으로 로그인하면 여러 PC에서 도감이 동기화돼요')} onSignIn={signIn} />
  )

  // The update button, in the primary colour: in the right bar as a window, in the header as the widget
  const updateButton = update && (update.status === 'available' || update.status === 'downloading' || update.status === 'ready') ? (
    // (spawn-ui UpdateButton, plan 5c; .w-update stays as its place's hook)
    <UpdateButton className="w-update"
      state={update.status === 'available' && update.error ? 'failed' : update.status}
      /* an icon and a word for every state: an arrow alone did not say what it would download (1.10.11) */
      label={update.status === 'ready' ? t('재시작') : update.status === 'downloading' ? t('받는 중 {pct}%', { pct: Math.round((update.progress ?? 0) * 100) }) : t('업데이트')}
      icon={update.status === 'ready' ? <RestartIcon size={12} /> : <UpdateIcon size={12} />}
      name={updateWord(update)}
      title={`${updateWord(update)} · ${update.current} → ${update.latest}${updateNotes(update) ? `

${updateNotes(update)}` : ''}${update.error ? `

${t('오류: {error}', { error: update.error })}` : ''}`}
      onClick={() => {
        if (update.needsFull) bridge?.env.openLink('release')
        else if (update.status === 'available') bridge?.update.install()
        else if (update.status === 'ready') bridge?.update.restart()
      }} />
  ) : null

  return (
    <div ref={widgetRef} className={`widget${expanded ? ' expanded' : ''} mode-${mode}${expanded && folded ? ' side-hidden' : ''}${sideDragging ? ' resizing' : ''}`}
      style={expanded ? { '--side-w': `${sideWidth}px` } as React.CSSProperties : undefined}>
      {/* The left panel folded: only the essentials, in one column (logo, new session,
          folder, resume, the open sessions, usage, settings) */}
      {expanded && folded && (
        // (spawn-ui Rail, plan 5c; the w-rail-* names stay the app's own hooks: the harness, the mac and brand rules)
        <Rail className="w-rail" label={t('왼쪽 패널 (접힘)')}>
          {/* 업무 모드: no ball, its slot kept empty, so nothing below moves when the mode toggles */}
          {workMode ? <span className="sp-rail-btn w-rail-brand w-rail-blank" aria-hidden="true" /> : (
            <BrandMenu className="sp-rail-btn w-rail-brand" title={t('spawn {version} · 패치노트와 설정', { version: update?.current ?? '' })} onNotes={() => setNotesOpen(true)} onSettings={() => setSettingsOpen(true)}>
              <PokeBall size={20} />
              <span className={`w-rail-conn${connected ? '' : ' off'}`} />
            </BrandMenu>
          )}
          {/* The panel's own fold button: here to unfold it, in the panel's header to fold it */}
          <RailButton className="w-side-toggle" label={t('왼쪽 패널 펼치기')} onClick={unfoldSide} aria-pressed={false}><SidePanelIcon size={15} /></RailButton>
          <Rail.Separator />
          <RailButton label={t('새로운 세션 시작하기')} onClick={() => launch(false)}><PlusIcon size={16} /></RailButton>
          <RailButton label={t('다른 폴더에서 새 세션')} onClick={() => launch(true)}><FolderIcon /></RailButton>
          <RailButton label={t('예전 세션 이어하기')} title={t('예전 세션 골라서 이어하기')} onClick={() => setPicking(true)}><SessionsIcon /></RailButton>
          {/* A new shell, as the list header's >_ does while the panel is open */}
          <RailButton className="w-rail-newshell" label={t('셸 열기')} onClick={() => { void openShell() }}>&gt;_</RailButton>
          <Rail.Separator />
          <Rail.Sessions>
            {withTerminal.map(r => (
              <RailButton key={r.sessionId} className="w-rail-session" mood={r.mood}
                chosen={shown?.sessionId === r.sessionId && view === 'terminal'}
                onClick={() => { addPane.current = r.sessionId; setTarget(r.sessionId); setView('terminal') }}
                // dragged onto the right side: opens beside, as from the list
                onPointerDown={e => startRowDrag(e, r.sessionId)}
                label={r.title ?? t('새 세션')} title={`${r.title ?? t('새 세션')} · ${t(MOOD_LABEL[r.mood])}`}>
                {r.shell ? <SessionPicture kind="shell" size={26} />
                  : workMode || noPokemon(r) ? <span className="w-rail-glyph" aria-hidden="true"><TerminalIcon size={18} /></span>
                  : <SessionPicture kind="picture" src={r.sprite} size={26} />}
              </RailButton>
            ))}
          </Rail.Sessions>
          {/* Usage: two thin bars (Claude's 5 h and weekly, else Codex's first two), the numbers on hover */}
          <Rail.Usage bars={showClaudeLimits
            ? [{ key: '5h', label: t('5시간'), value: fiveHour }, { key: '7d', label: t('주간'), value: sevenDay }]
            : codexRows.slice(0, 2).map(r => ({ key: r.key, label: r.label, value: r.value }))} />
          {workMode && <RailButton label={t('설정')} onClick={() => setSettingsOpen(true)}><GearIcon size={15} /></RailButton>}
          {/* The profile, as in the panel's header: it unfolds the panel onto the account card */}
          {cloud?.enabled && (cloud.user ? (
            <RailButton className="w-rail-account" label={t('계정')} title={cloud.user.email ?? ''} onClick={() => { unfoldSide(); setAccountOpen(true) }}>
              <span className="w-account">{cloud.user.avatar ? <img src={cloud.user.avatar} alt="" referrerPolicy="no-referrer" /> : (cloud.user.name ?? cloud.user.email ?? '?').slice(0, 1)}</span>
            </RailButton>
          ) : (
            <RailButton className="w-rail-signin" label={t('로그인')} aria-label={undefined} title={workMode ? t('Google로 로그인') : t('Google 계정으로 로그인하면 여러 PC에서 도감이 동기화돼요')} onClick={signIn}>{t('로그인')}</RailButton>
          ))}
        </Rail>
      )}
      <div className="w-side">
        <div className="w-bento">
          {/* (spawn-ui AppHeader, plan 5c: no brand slot — the ball is a menu, and 업무 모드 starts with the profile) */}
          <AppHeader className="w-card w-head" actions={<>
            {/* The ball, the same size and spot as the folded rail's so the logo stays put when the
                panel folds; it opens the patch notes (no wordmark beside it) */}
            {/* 업무 모드: no ball and no wordmark; the profile takes their place on the left and the
                connection dot follows it (on a Mac the window's traffic lights would sit in this corner) */}
            {!workMode && <BrandMenu className="w-brand" title={t('spawn {version} · 패치노트와 설정', { version: update?.current ?? '' })} onNotes={() => setNotesOpen(true)} onSettings={() => setSettingsOpen(true)}><PokeBall size={20} /></BrandMenu>}
            {workMode && accountButton}
            <span className={`w-conn${connected ? '' : ' off'}`} title={connected ? t('연결됨') : t('서버 연결 끊김')} />
            {!workMode && accountButton}
            {/* As a window the update button sits in the right bar; the widget has no right side */}
            {!expanded && updateButton}
            {workMode && <button className="w-icon" onClick={() => setSettingsOpen(true)} title={t('설정')} aria-label={t('설정')}><GearIcon size={14} /></button>}
            {expanded && (
              <button className="w-icon w-side-toggle on" onClick={toggleSide} title={t('왼쪽 패널 접기')} aria-label={t('왼쪽 패널 접기')} aria-pressed={true}><SidePanelIcon size={14} /></button>
            )}
            {!expanded && (
              <button className="w-icon" onClick={() => setMode('window')} title={t('창 모드로 펼쳐서 터미널 보기')} aria-label={t('펼치기')}>⇤</button>
            )}
            {/* As a window the right side has its own minimize and close */}
            {!expanded && <button className="w-icon" onClick={() => bridge?.widget.hide()} title={t(hideTitleKey(workMode, isMac()), isMac() ? { tray: t(platformWord('tray', true)) } : undefined)} aria-label={t('숨기기')}>–</button>}
          </>} />

          {accountOpen && cloud?.user && (
            <section className="w-card w-account-card">
              <div className="w-account-who">
                <b>{cloud.user.name ?? (workMode ? t('계정') : t('트레이너'))}</b>
                <span>{cloud.user.email}</span>
              </div>
              <div className="w-account-sync">
                {cloud.error ? <span className="tone-warn">{cloudErrorText(cloud.error)}</span>
                  : cloud.lastSyncAt ? t('마지막 동기화 · {time}', { time: new Date(cloud.lastSyncAt).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })
                  : t('아직 저장 전이에요')}
              </div>
              <div className="w-account-actions">
                <button onClick={() => bridge?.cloud.sync()}>{t('지금 동기화')}</button>
                <button onClick={() => { setAccountOpen(false); bridge?.cloud.signOut() }}>{t('로그아웃')}</button>
              </div>
            </section>
          )}
          {cloud?.error && !cloud.user && <div className="w-card w-note-card">{cloudErrorText(cloud.error)}</div>}

          {missing.length > 0 && (
            <section className="w-card w-setup" role="alert">
              <div className="w-setup-title">{t('시작하기 전에 설치가 필요해요')}</div>
              <p className="w-setup-desc">{/* {again} is the bold button name */}
                {t('세션을 열려면 아래 프로그램이 필요해요. 설치한 뒤 {again}을 눌러주세요.').split('{again}').flatMap((s, i) => i ? [<b key={i}>{t('다시 확인')}</b>, s] : [s])}</p>
              {missing.map(([key]) => (
                <div key={key} className="w-setup-row">
                  <span className="w-setup-name">{key === 'git' && isMac() ? 'Git' : PREREQ_LABEL[key].name}</span>
                  <span className="w-setup-why">{key === 'git' && isMac() ? t('선택 사항이에요') : t(PREREQ_LABEL[key].why)}</span>
                  <button className="w-setup-go" onClick={() => bridge?.env.openLink(key)}>{t('설치 페이지')}</button>
                </div>
              ))}
              <button className="w-setup-again" onClick={recheck} disabled={checking}>{checking ? t('확인 중…') : t('다시 확인')}</button>
            </section>
          )}

          {/* The subscription's two limits: the only numbers that decide whether work can go on */}
          {/* Limits arrive with a session's status line: before any session there is nothing to wait for */}
          {/* Codex CLI's own limits (from its session log) get rows of their own; Claude's rows show
              once Claude has reported, or while a Claude session is open (they are on their way) */}
          {!showClaudeLimits && !codexRows.length ? (
            <UsageBars as="section" className="w-card w-limits idle" idleLabel={t('사용량')} idle={t('세션을 열면 5시간·주간 사용량을 볼 수 있어요')} />
          ) : (
            multiAccounts ? <>
              <AccountLimits info={accountInfo!} meters={meters} open={openUsage} />
              {/* Codex's limits are not an account's: a section of their own after the accounts */}
              {codexRows.length > 0 && <UsageBars as="section" accounts className="w-card w-limits w-limits-accts" {...openUsage}>{codexRows.map(r => <Limit key={r.key} label={r.label} value={r.value} reset={r.reset} />)}</UsageBars>}
            </> : <UsageBars as="section" className="w-card w-limits" {...openUsage}>
              {showClaudeLimits && <>
                <Limit label={t('5시간')} value={fiveHour} reset={fiveReset ? formatClockTime(fiveReset) : null} resetAt={fiveReset} />
                <Limit label={t('주간')} value={sevenDay} reset={sevenReset ? resetText(sevenReset) : null} resetAt={sevenReset} />
              </>}
              {codexRows.map(r => <Limit key={r.key} label={r.label} value={r.value} reset={r.reset} />)}
            </UsageBars>
          )}

          {usageModal && <UsageModal info={accountInfo} meters={meters} codexRows={codexRows} onClose={() => setUsageModal(false)} />}
          {rowMenu && (
            <div className="w-dens-menu w-row-menu" role="menu" style={{ left: Math.min(rowMenu.x, window.innerWidth - 260), top: Math.min(rowMenu.y, window.innerHeight - 60) }}>
              <button type="button" role="menuitem" className="w-dens-item" autoFocus onClick={() => { setProcsFocus(rowMenu.id); setProcsOpen(true); setRowMenu(null) }}>
                <span className="w-dens-text"><span className="w-dens-item-name">{t('실행 중인 것 보기')}</span></span>
              </button>
            </div>
          )}
          {procsOpen && <ProcessPanel focus={procsFocus} onAll={() => setProcsFocus(null)} names={Object.fromEntries(rows.filter(r => r.terminal).map(r => [r.terminal!.id, sessionLabel({ ...r, noPokemon: noPokemon(r) }, workMode) ?? t('새 세션')]))} onClose={() => { setProcsOpen(false); setProcsFocus(null) }} />}

          {/* (spawn-ui Launcher, plan 5c: the card is spawn's, the buttons in it spawn-ui's; the icons stay the app's) */}
          <section className="w-card w-launch">
            <Launcher newLabel={t('새로운 세션 시작하기')} newTitle={t('문서 폴더에서 새 Claude 세션')} newIcon={<PlusIcon size={15} />} onNew={() => launch(false)}
              alts={[
                { label: t('다른 폴더에서 새 세션'), icon: <FolderIcon />, onClick: () => launch(true) },
                ...(bridge?.worktree ? [{ label: t('작업 폴더 나눠서 새 세션'), title: t('작업 폴더 나눠서 새 세션: 고른 저장소에 새 브랜치의 git worktree를 만들어 거기서 시작해요. 다른 세션과 파일이 겹치지 않아요'), icon: <BranchIcon />, onClick: () => void launchWorktree() }] : []),
                { label: t('예전 세션 이어하기'), title: t('예전 세션 골라서 이어하기'), icon: <SessionsIcon />, onClick: () => setPicking(true) },
              ]} />
          </section>

          {/* 업무 모드: no Pokédex card (not drawn, so no pictures are fetched) */}
          {!workMode && <button className="w-card w-dex" onClick={() => { setView('dex'); setExpanded(true) }} title={t('도감 열기')}>
            <span className="w-label">{t('도감')}{hasNew && <span className="w-new-dot" aria-label={t('새로 잡은 포켓몬')} />}</span>
            <span className="w-dex-count"><b>{dex ? Object.keys(dex.caught).length : 0}</b><span> / {dex?.total ?? 1025}</span></span>
            <DexRecent mons={recent.map((e, i) => ({ key: `${e.at}-${i}`, src: iconUrl(e.id), name: nameOf(pokemonById(e.id)), shiny: !!e.shiny }))} />
          </button>}

          <section className="w-card w-party">
            {/* The list's header: 간략 / 상세, then at the right a new shell, a new session (the order is the user's: drag a row) */}
            {/* (spawn-ui ListHead, plan 5c; .w-list-head stays as the harness's hook, it has no rules of its own) */}
            <ListHead className="w-list-head" mode={compact ? 'compact' : 'detail'} onMode={setListMode}
              labels={{ compact: t('간략'), detail: t('상세'), group: t('목록 보기'), compactTitle: t('한 줄씩 (많이 보기)'), detailTitle: t('이름·상태·컨텍스트·모델까지') }}
              actions={<>
                <button className="w-list-btn w-list-shell" onClick={async () => { if (await openShell()) setExpanded(true) }}
                  title={workMode ? t('셸 열기') : t('셸 열기 (포켓몬 없이 {shell})', { shell: shellLabel(rows) })} aria-label={t('셸 열기')}>&gt;_</button>
                <button className="w-list-btn" onClick={() => launch(false)} title={t('새로운 세션 시작하기')} aria-label={t('새로운 세션 시작하기')}><PlusIcon size={13} /></button>
              </>} />
            {rows.length === 0 && <div className="w-empty">{t('새 세션을 열면 여기 나타나요')}</div>}
            <div ref={rowsRef} className={`w-rows${compact ? ' compact' : ''}${rowSlide ? ' sliding' : ''}${rowSettling ? ' settling' : ''}`} onPointerEnter={() => setOverList(true)} onPointerLeave={() => setOverList(false)}>
            {/* off the list (over the panes on the right), a small card of the session follows the pointer */}
            {dragCard && (() => {
              const d = rowById.get(dragCard.sid)
              if (!d) return null
              return (
                <DragCard x={dragCard.x} y={dragCard.y} label={d.title || d.name || d.project}
                  picture={workMode || noPokemon(d) || d.shell ? <TerminalIcon size={14} /> : <img src={d.sprite} alt="" />} />
              )
            })()}
            {(() => {
              // (the list changed under the drag — a status re-sorted it, a session came or went: no slide, the rows stand)
              const slide = rowSlide && rowSlide.order === listIds.join(' ') ? (() => {
                const from = listIds.indexOf(rowSlide.sid)
                const own = rowSlide.boxes[from]
                const first = rowSlide.boxes[0]
                const last = rowSlide.boxes[rowSlide.boxes.length - 1]
                // the row moves with the pointer, kept inside the list; off the list it goes home
                const follow = rowSlide.out || !own ? 0 : Math.max(first.top - own.top, Math.min(last.top + last.height - own.top - own.height, rowSlide.y - rowSlide.startY))
                return slideOffsets(rowSlide.boxes, from, rowSlide.slot, follow)
              })() : null
              return listIds.map((sid, i) => {
              const r = rowById.get(sid)!
              const slideY = slide?.[i] ?? 0
              const mon = monOf(r.sessionId)
              const parts = sessionRowParts({ title: r.title, name: r.name, project: r.project, level: mon ? levelOf(mon) : null, helpers: (dex?.helpers?.[r.sessionId] ?? []).length, noPokemon: noPokemon(r), shell: r.shell }, workMode)
              // What is left of the context window (the tick and the tooltip in 간략)
              const ctxUsed = r.meter?.context.used
              const ctxLeft = r.shell || typeof ctxUsed !== 'number' ? null : Math.max(0, Math.min(100, 100 - ctxUsed))
              const picture = parts.picture === 'shell' ? <span className="w-row-mon w-row-shell" aria-hidden="true">&gt;_</span>
                : parts.picture === 'glyph' ? <span className="w-row-mon w-row-glyph" aria-hidden="true"><TerminalIcon size={compact ? 14 : 18} /></span>
                : <img className="w-row-mon" src={r.sprite} alt="" />
              const nameEl = renaming?.id === r.sessionId && renaming.at === 'row' ? (
                <input
                  className="sp-session-row__rename"
                  autoFocus
                  defaultValue={ownName(r) ?? ''}
                  placeholder={t('새 세션')}
                  maxLength={40}
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { endRename(r, e.currentTarget.value); backToRow(sid) }
                    if (e.key === 'Escape') { endRename(r); backToRow(sid) }
                  }}
                  onBlur={e => { keyRename.current = null; endRename(r, e.currentTarget.value) }}
                />
              ) : null
              // 확인 필요 is a button in 상세 (it opens the terminal); in 간략 a plain dot like the other
              // moods (hovered, the × takes its place, so a button there could not be pressed): the row's
              // own click opens the terminal instead
              const pill = r.mood === 'needs-you' && r.terminal && !r.shell && !compact ? (
                <button className="w-pill mood-needs-you as-button" onClick={e => { e.stopPropagation(); if (onDeck(r)) { bridge?.deck?.focus(); return } setTarget(r.sessionId); setView('terminal'); setExpanded(true) }} title={t('터미널에서 열기')}><i className="w-pill-dot" /><span className="w-pill-text">{t('확인 필요')}</span></button>
              ) : (
                <span className={`w-pill mood-${r.mood}`}><i className="w-pill-dot" /><span className="w-pill-text">{t(MOOD_LABEL[r.mood])}</span></span>
              )
              const deckTag = onDeck(r) ? <span className="w-deck-tag" title={t('세션 보드에 떠 있어요. 누르면 보드가 앞으로 와요')}>{t('보드')}</span> : null
              // A row's click (and Enter / Space on it, focused from the keyboard): open its session
              const open = () => {
                if (!r.terminal) return
                // out on the session board: the board comes forward
                if (onDeck(r)) { bridge?.deck?.focus(); return }
                addPane.current = expanded ? r.sessionId : null
                setTarget(r.sessionId)
                if (expanded) setView('terminal')
                // 간략 in the widget: a session waiting on you opens its terminal, as 상세's 확인 필요 button does
                else if (compact && r.mood === 'needs-you' && !r.shell) { setView('terminal'); setExpanded(true) }
              }
              // (spawn-ui SessionRow, plan 5c: the app owns the row's click, keys, drag and close; w-row stays its hook)
              const ctxUsedB = r.meter?.context.used
              const sizeB = r.meter?.context.size ?? null
              const leftB = typeof ctxUsedB === 'number' ? Math.max(0, Math.min(100, 100 - ctxUsedB)) : null
              const leftTokens = leftB !== null && sizeB ? Math.round((sizeB * leftB) / 100) : null
              // The context window as the session's HP: what is left, draining like a Pokémon's (green, amber at half and
              // under, red at a fifth and under); the number is the tokens left. 업무 모드: the same bar, labelled 컨텍스트
              const tip = leftB === null ? t('남은 컨텍스트')
                : leftTokens !== null ? t('남은 컨텍스트 {left} / {size} ({pct}%)', { left: tokens(leftTokens), size: tokens(sizeB!), pct: Math.round(leftB) })
                : t('남은 컨텍스트 {pct}%', { pct: Math.round(leftB) })
              const m = modelLabel(r.meter?.model, r.session?.model)
              const helperIds = parts.helpers ? dex!.helpers![r.sessionId] : null
              return (
              <SessionRow
                key={r.sessionId}
                ref={el => { if (el) rowEls.current.set(sid, el); else rowEls.current.delete(sid) }}
                data-sid={sid}
                onContextMenu={e => { if (!r.terminal) return; e.preventDefault(); setRowMenu({ x: e.clientX, y: e.clientY, id: r.terminal.id }) }}
                style={slideY ? { transform: `translateY(${slideY}px)` } : undefined}
                className={`w-row${lifted === sid && rowSlide?.out ? ' home' : ''}`}
                mood={r.mood} moodLabel={t(MOOD_LABEL[r.mood])} chosen={shown?.sessionId === r.sessionId} compact={compact}
                lifted={lifted === sid} hop={r.terminal?.status === 'running' && !!r.terminal.asking}
                picture={picture}
                name={r.title ?? t('새 세션')} rename={nameEl ?? undefined}
                nameTitle={!compact && r.terminal ? t('더블클릭해서 세션 이름 바꾸기') : null}
                onNameDoubleClick={e => { if (!r.terminal) return; e.stopPropagation(); startRename(r.sessionId, 'row') }}
                state={r.shell && !compact ? null : pill} badge={deckTag}
                helpers={helperIds && <>
                  {helperIds.slice(0, 3).map(uid => { const h = dex!.mons[uid]; return h ? <img key={uid} src={iconUrl(h.dex)} alt={nameOf(pokemonById(h.dex))} title={`${t('조력자')} · ${nameOf(pokemonById(h.dex))} Lv.${levelOf(h)}`} /> : null })}
                  {helperIds.length > 3 && <small>+{helperIds.length - 3}</small>}
                </>}
                helpersTitle={t('서브에이전트를 돕는 조력자 (박스에서 나와요)')}
                lv={parts.level ?? undefined} lvTitle={t('함께 일한 시간으로 레벨이 올라요 (처음엔 20분, 높은 레벨은 60분마다)')}
                project={parts.label || undefined}
                tool={r.terminal?.tool && r.terminal.tool !== 'claude' ? r.terminal.toolName : undefined} toolTitle={t('이 세션에서 도는 AI 도구')}
                branch={r.branch || undefined} branchTitle={t('git 브랜치')}
                // 간략: the tick (colour only); 상세: the bar, its model and the tokens left (fixed columns: every row's HP bar
                // the same length whatever its model or number). A shell has neither
                hp={r.shell ? undefined : (compact ? (ctxLeft ?? 100) : (leftB ?? 100)) / 100} hpFull={compact ? ctxLeft === null : leftB === null}
                hpLabel={parts.barLabel === 'HP' ? 'HP' : t(parts.barLabel)} hpTitle={compact ? undefined : tip}
                model={m ?? ''} modelTitle={m ? r.meter?.modelId ?? r.session?.model : undefined}
                tokens={leftTokens !== null ? tokens(leftTokens) : leftB !== null ? `${Math.round(leftB)}%` : '—'}
                onRename={r.terminal && renaming?.id !== r.sessionId ? () => startRename(r.sessionId, 'row') : undefined}
                renameLabel={t('세션 이름 바꾸기')}
                tools={parts.swap && (
                  <button className="w-row-swap" onClick={e => { e.stopPropagation(); setSwapFor(r.sessionId) }} title={noPokemon(r) ? t('포켓몬 넣기: 이 세션에서 일할 포켓몬을 골라요') : t('교체: 이 세션에서 일할 포켓몬을 바꿔요')} aria-label={noPokemon(r) ? t('포켓몬 넣기') : t('교체')}><SwapIcon size={13} /></button>
                )}
                onClose={r.terminal ? () => closeSession(r) : undefined} closing={closing === r.sessionId}
                onCloseCancel={() => setClosing(null)}
                closeLabel={t('세션 닫기')} closeConfirmLabel={t('닫기')} closeConfirmName={t('세션 닫기')} closeConfirmHint={t('한 번 더 누르면 세션을 닫아요')}
                // dragged onto the right side, or Ctrl+clicked: the session opens in a pane of its own;
                // dragged within the list: it goes where it is put (the order is manual from then on)
                // (by the pointer, src/pointerDrag.ts: a press that moves less than a few px is a click)
                onPointerDown={e => { if (r.terminal && renaming?.id !== r.sessionId && !(e.target as Element).closest('input, textarea')) startRowDrag(e, sid) }}
                onClick={e => { if ((e.ctrlKey || e.metaKey) && r.terminal && expanded) { e.preventDefault(); openInTab(r.sessionId); return } open() }}
                // The keyboard and screen readers: a row is a button (Tab reaches it, Enter / Space
                // open it, F2 renames it), the one in view is the current one, and its name says
                // the session's name and status (간략 shows only the status's dot)
                role={r.terminal ? 'button' : undefined}
                tabIndex={r.terminal ? 0 : undefined}
                aria-current={r.terminal && shown?.sessionId === r.sessionId ? 'true' : undefined}
                aria-label={rowLabel({ title: r.title, mood: MOOD_LABEL[r.mood], left: ctxLeft, barLabel: parts.barLabel }, t)}
                onKeyDown={e => {
                  if (e.target !== e.currentTarget || !r.terminal) return
                  // Alt+↑ / Alt+↓: the row up or down one place (as a drag would, 직접 정렬 from then on)
                  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault()
                    reorderRow(sid, e.key === 'ArrowUp' ? i - 1 : i + 2)
                    return
                  }
                  const act = rowKeyAction(e.key, e.nativeEvent.isComposing)
                  if (!act) return
                  e.preventDefault()
                  if (act === 'open') open()
                  else { keyRename.current = sid; startRename(r.sessionId, 'row') }
                }}
                title={compact ? rowTooltip({ title: r.title, mood: MOOD_LABEL[r.mood], left: ctxLeft, barLabel: parts.barLabel, renamable: !!r.terminal }, t) : r.terminal ? t('눌러서 이 세션 열기') : undefined}
                // Window mode (상세): a session waiting on the trainer while its terminal is not in view
                // says so in its row (its Pokémon hops). A permission is answered right here; a
                // question with choices opens its terminal, where the choices can be read. No
                // terminal in the row: one that narrow resized the session and squeezed its dialog
                asking={!compact && expanded && r.terminal?.status === 'running' && (r.terminal.asking || r.mood === 'needs-you')
                  && !(view === 'terminal' && shown?.sessionId === r.sessionId) && (() => {
                  const ny = r.session?.main?.needsYou
                  const permission = r.mood === 'needs-you' && ny?.kind === 'permission'
                  const what = permission
                    ? [ny?.toolName, ny?.summary].filter(Boolean).join(' · ') || t('도구를 써도 될지 물어요')
                    : ny?.message || t('질문에 답을 기다려요')
                  const open = () => { setTarget(r.sessionId); setView('terminal') }
                  return (
                    <div className="w-row-ask" onClick={e => e.stopPropagation()}>
                      <div className="w-row-ask-what" title={what}>{what}</div>
                      <div className="w-row-ask-actions">
                        {permission && <>
                          <button className="w-ask-quick yes" onClick={() => bridge?.terminals.write(r.terminal!.id, '\r')} title={t('허용해요 (Enter)')}>{t('허용 (Enter)')}</button>
                          <button className="w-ask-quick" onClick={() => bridge?.terminals.write(r.terminal!.id, '\x1b')} title={t('거절하거나 그만둬요 (Esc)')}>{t('거절 (Esc)')}</button>
                        </>}
                        <button className={`w-ask-quick${permission ? ' quiet' : ' yes'}`} onClick={open}>{permission ? t('터미널에서 보기') : t('터미널에서 답하기')}</button>
                      </div>
                    </div>
                  )
                })()} />
            ) }) })()}
            </div>
          </section>

          {/* A question Claude Code cannot go on without (folder trust, a permission):
              in widget mode its terminal opens right here, small, until it is answered */}
          {askRow?.terminal && (
            <section className="w-card w-ask" role="alert">
              <div className="w-ask-head">
                <span className="w-ask-dot" />
                <b>{sessionLabel({ ...askRow, noPokemon: noPokemon(askRow) }, workMode) ?? t('새 세션')}</b>
                <span>{t('의 확인이 필요해요')}</span>
                <button className="w-ask-open" onClick={() => { setTarget(askRow.sessionId); setView('terminal'); setMode('window') }} title={t('창 모드로 펼쳐서 보기')}>{t('펼치기')}</button>
              </div>
              <div className="w-ask-term">
                <Suspense fallback={null}><TerminalView key={`ask-${askRow.terminal.id}`} term={askRow.terminal} active /></Suspense>
              </div>
              <div className="w-ask-hint">{t('↑↓로 고르고 Enter, 그만두려면 Esc')}</div>
            </section>
          )}

          {/* A note (a launch that failed, the login started): its own card at the panel's foot */}
          {note && (
            <section className="w-card w-compose">
              <div className="w-note" role="status" onClick={() => setNote(null)} title={t('눌러서 닫기')}>{note}</div>
            </section>
          )}
        </div>
        {expanded && !folded && <SideResize width={sideWidth} min={sideLow} max={sideMax} onWidth={setSideWidth} onDragging={setSideDragging} />}
      </div>

      {expanded && (
        <section className={`w-card w-term${madeTaken ? ' with-made' : ''}`} style={madeOn ? { '--made-w': `${madeW}px` } as React.CSSProperties : undefined}>
          {/* (spawn-ui TopBar, plan 5c; .w-term-tabs stays the harness's and the mac rules' hook) */}
          <TopBar className="w-term-tabs" ref={viewBarRef}>
            {/* The views: icon and name, the names dropped only while the bar is too narrow for them */}
            <div className={`w-view-switch w-view-tabs${viewsCompact ? ' w-view-icons' : ''}`}>
              {/* 대시보드 (was 오늘 할 일; first since 1.13.6, the work views before the game's): only while its setting is on, in 업무 모드 too */}
              {settings.today?.on && <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'board' ? ' on' : ''}`} onClick={() => setView('board')} title={t('대시보드')} aria-label={t('대시보드')}><ChecklistIcon size={14} />{!viewsCompact && t('대시보드')}</button>}
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'terminal' ? ' on' : ''}`} onClick={() => setView('terminal')} title={t('세션 ({key})', { key: modCombo('1') })} aria-label={t('세션')}><TerminalIcon size={14} />{!viewsCompact && t('세션')}</button>
              {/* 업무 모드: the sessions view alone (src/workMode.ts visibleViews) */}
              {!workMode && <>
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'dex' ? ' on' : ''}`} onClick={() => setView('dex')} title={t('도감 ({key})', { key: modCombo('2') })} aria-label={t('도감')}><DexIcon size={14} />{!viewsCompact && t('도감')}{hasNew && <span className="w-new-dot" aria-label={t('새로 잡은 포켓몬')} />}</button>
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'box' ? ' on' : ''}`} onClick={() => setView('box')} title={t('박스 ({key})', { key: modCombo('3') })} aria-label={t('박스')}><BoxIcon size={14} />{!viewsCompact && t('박스')}</button>
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'shop' ? ' on' : ''}`} onClick={() => setView('shop')} title={t('상점')} aria-label={t('상점')}><ShopIcon size={14} />{!viewsCompact && t('상점')}</button>
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'today' ? ' on' : ''}`} onClick={() => setView('today')} title={t('기록 ({key})', { key: modCombo('4') })} aria-label={t('기록')}><TodayIcon size={14} />{!viewsCompact && t('기록')}</button>
              <button className={`${viewsCompact ? 'icon-only' : ''}${view === 'rank' ? ' on' : ''}`} onClick={() => setView('rank')} title={t('랭킹 ({key})', { key: modCombo('5') })} aria-label={t('랭킹')}><RankIcon size={14} />{!viewsCompact && t('랭킹')}</button>
              </>}
            </div>
            <span className="sp-top-bar__spacer" />
            {/* the split view: 보기 정도 and 채팅 · 터미널 are the app's, not a pane's, so they sit here once (the pane
                headers keep their names readable) */}
            {split && lens.show && (
              <div className="w-split-tools">
                {hiddenPanes.length > 0 && (
                  <button type="button" className="w-pane-more" onClick={() => focusPane(hiddenPanes[0])}
                    title={[t('창이 좁아서 {n}개는 나란히 못 보여요. 누르면 다음 세션을 보여 줘요 (창을 넓히면 다시 나란히)', { n: hiddenPanes.length }), ...hiddenPanes.map(sid => rowById.get(sid)?.title || rowById.get(sid)?.name || '')].join(' · ')}
                    aria-label={t('숨은 칸 {n}개', { n: hiddenPanes.length })}>+{hiddenPanes.length}</button>
                )}
                {lensMode === 'chat' && <Suspense fallback={null}><DensityMenu /></Suspense>}
                <LensSwitch lens={{ mode: lensMode, enabled: lens.enabled, reason: lens.reason, onMode: setLens }} />
              </div>
            )}
            {/* 디자인 모드: the shown session's page picker (not for a shell) */}
            {view === 'terminal' && shown?.terminal && shown.terminal.tool !== 'shell' && shown.terminal.tool !== 'login' && <DesignButton terminalId={shown.terminal.id} />}
            {bridge?.made && barLevel < 3 && <button type="button" className={`w-icon w-made-btn${madeOpen ? ' on' : ''}`} aria-pressed={madeOpen} onClick={toggleMade}
              title={t('만든 것 ({key})', { key: modCombo('Shift+L') })} aria-label={t('만든 것')}><MadeIcon size={15} /></button>}
            {/* 실행 중: what holds the memory, opened from its figure (amber from 80 %) */}
            {(() => { const u = memUse(mem); return u && barLevel < 3 ? (
              <button type="button" className={`w-mem${u.high ? ' high' : ''}`} onClick={() => setProcsOpen(true)}
                title={t('실행 중인 것 보기 · 메모리 {used} / {total}', { used: memText(u.used), total: memText(mem!.total) })} aria-label={t('실행 중인 것 보기')}>
                <MemoryIcon size={14} />{barLevel < 2 && memText(u.used)}
              </button>) : null })()}
            {updateButton}
            {/* The widget on and off: here it turns the widget on (the widget's ⇤ turns it off again); left of the text size.
                The last thing to give way in a narrow window (the tray reaches the widget too) */}
            {barLevel < 3 && <button className="w-icon w-widget-toggle" onClick={() => setMode('widget')} title={t('위젯으로 작게 (항상 위)')} aria-label={t('위젯 모드 켜기')}><WidgetModeIcon size={15} /></button>}
            {/* The one text size (src/textSize.ts): lists, panels and the terminal together, on every view;
                folded to one 가 button when the bar is narrow */}
            <TextSizeControl compact={barLevel >= 2} />
            {/* As Windows users know them: minimize, maximize/restore (window ↔ full screen), close */}
            <div className="w-win-controls">
              <button className="w-icon" onClick={() => bridge?.widget.minimize()} title={t('최소화')} aria-label={t('최소화')}><MinimizeIcon size={14} /></button>
              {mode === 'fullscreen'
                ? <button className="w-icon" onClick={() => setMode('window')} title={t('창 모드로')} aria-label={t('창 모드로')}><RestoreIcon size={14} /></button>
                : <button className="w-icon" onClick={() => setMode('fullscreen')} title={t('전체화면')} aria-label={t('전체화면')}><MaximizeIcon size={14} /></button>}
              <button className="w-icon w-win-close" onClick={() => bridge?.widget.hide()} title={isMac() ? t('닫기 ({tray} 아이콘을 누르면 다시 열려요. 세션은 계속 돌아가요)', { tray: t(platformWord('tray', true)) }) : t('닫기 (트레이 아이콘을 누르면 다시 열려요. 세션은 계속 돌아가요)')} aria-label={t('닫기')}><CloseIcon size={14} /></button>
            </div>
          </TopBar>
          {madeOn && <MadeDrawer width={madeW} over={!madeTaken} current={view === 'terminal' ? shown?.terminal?.id ?? null : null}
            names={Object.fromEntries(rows.filter(r => r.terminal).map(r => [r.terminal!.id, sessionLabel({ ...r, noPokemon: noPokemon(r) }, workMode) ?? t('새 세션')]))}
            onWidth={px => { setMadeW(px); writeMadeWidth(px) }} onDragging={setSideDragging} onClose={toggleMade} />}
          {/* Which session is open (the left list or the rail switches them): its picture, name,
              branch and project; rename and close here too. The bar keeps its height with none */}
          {view === 'terminal' && split && (
            <div className={`w-sess-bar split${paneSlide ? ' sliding' : ''}${paneSettling ? ' settling' : ''}`}>
              {(() => {
                // the heads' slide while one is dragged (the panes changed under the drag: none, they stand)
                const ps = paneSlide && paneSlide.order === paneSids.join(' ') ? paneSlide : null
                const from = ps ? paneSids.indexOf(ps.sid) : -1
                const own = ps?.boxes[from]
                const first = ps?.boxes[0]
                const last = ps?.boxes[ps.boxes.length - 1]
                // it follows the pointer, kept inside the bar
                const follow = ps && own && first && last ? Math.max(first.top - own.top, Math.min(last.top + last.height - own.top - own.height, ps.x - ps.startX)) : 0
                const offsets = ps ? slideOffsets(ps.boxes, from, ps.slot, follow) : null
                return paneSids.map((sid, pi) => {
                const r = rowById.get(sid)!
                const on = sid === shown?.sessionId
                return (
                  // (spawn-ui PaneHead, plan 5c; .w-pane-head stays the slide's and the harness's hook)
                  <PaneHead key={sid} ref={el => { if (el) paneHeadEls.current.set(sid, el); else paneHeadEls.current.delete(sid) }}
                    on={on} className={`w-pane-head${on ? ' on' : ''}${ps?.sid === sid ? ' lifted' : ''}`}
                    style={{ flex: `0 0 ${(fracs[paneSids.indexOf(sid)] * 100).toFixed(4)}%`, transform: offsets?.[pi] ? `translateX(${offsets[pi]}px)` : undefined }}
                    // (held and dragged: the pane moves to the half it is let go over)
                    onPointerDown={e => {
                      focusPane(sid)
                      // (the folder's name drags as the rest does; a click opens its menu)
                      if ((e.target as Element).closest('input, textarea, button:not(.w-folder-btn)')) return
                      const headEl = e.currentTarget, pid = e.pointerId
                      trackPointerDrag(e, { onStart: (f, now) => { try { headEl.setPointerCapture(pid) } catch { /* gone */ } paneDrag.current.start(sid, f); paneDrag.current.move(sid, now) }, onMove: p => paneDrag.current.move(sid, p), onDrop: p => { if (r.terminal && outsideWindow(p)) { paneDrag.current.cancel(); sendToDeck(r.terminal.id, p); return } paneDrag.current.drop(sid, p) }, onCancel: () => paneDrag.current.cancel() })
                    }}>
                    <SessionHeader
                      parts={sessionHeaderParts({ ...r, noPokemon: noPokemon(r) }, workMode)}
                      renameValue={ownName(r)}
                      sprite={r.sprite}
                      cwd={r.session?.cwd ?? r.terminal?.cwd}
                      renaming={renaming?.id === sid && renaming.at === 'header'}
                      onRenameStart={() => startRename(sid, 'header')}
                      onRenameCommit={value => endRename(r, value)}
                      onRenameCancel={() => endRename(r)}
                      closing={false}
                      onClose={() => closeTabOf(sid)}
                      onCloseCancel={() => {}}
                      paneClose
                      account={accountChip(r, on)}
                      folder={folderMenu(r, lens.show && r.terminal?.chat === 'armed')}
                    />
                  </PaneHead>
                )
              })
              })()}
            </div>
          )}
          {view === 'terminal' && !split && (
            <div className="w-sess-bar"
              // held and let go off the window: this session goes out to the session board (src/deck/)
              onPointerDown={e => {
                // a tab not shown, held: that tab's session goes, not the one on screen
                const tabSid = (e.target as Element).closest('.sp-session-header__tab[data-sid]')?.getAttribute('data-sid')
                const term = (tabSid ? rowById.get(tabSid) : shown)?.terminal
                if (!term || (e.target as Element).closest('input, textarea, button:not(.w-folder-btn)')) return
                const el = e.currentTarget, pid = e.pointerId
                trackPointerDrag(e, { onStart: () => { try { el.setPointerCapture(pid) } catch { /* gone */ } }, onMove: () => {}, onDrop: p => { if (outsideWindow(p)) sendToDeck(term.id, p) }, onCancel: () => {} })
              }}>
              {shown?.terminal && (
                <SessionHeader
                  parts={sessionHeaderParts({ ...shown, noPokemon: noPokemon(shown) }, workMode)}
                  renameValue={ownName(shown)}
                  sprite={shown.sprite}
                  cwd={shown.session?.cwd ?? shown.terminal.cwd}
                  renaming={renaming?.id === shown.sessionId && renaming.at === 'header'}
                  onRenameStart={() => startRename(shown.sessionId, 'header')}
                  onRenameCommit={value => endRename(shown, value)}
                  onRenameCancel={() => endRename(shown)}
                  closing={closing === shown.sessionId}
                  onClose={() => closeSession(shown)}
                  onCloseCancel={() => setClosing(null)}
                  account={accountChip(shown, true)}
                  folder={folderMenu(shown, lens.show && lens.enabled)}
                  lens={lens.show ? { mode: lensMode, enabled: lens.enabled, reason: lens.reason, onMode: setLens } : undefined}
                  // the chat's own tools, only while the chat is shown: 보기 정도, then 변경 사항
                  tabs={tabs.length >= 2 ? tabs.map(sid => {
                    const r = rowById.get(sid)
                    const p = r ? sessionHeaderParts({ ...r, noPokemon: noPokemon(r) }, workMode) : null
                    return { sid, name: p?.name ?? t('새 세션'), sprite: r?.sprite ?? '', picture: p?.picture ?? 'glyph', title: r?.project, mood: r?.mood }
                  }) : undefined}
                  activeTab={shown.sessionId}
                  onTab={sid => { shownTab.current = sid; setTarget(sid) }}
                  onTabClose={closeTabOf}
                  // 원격 (RemoteChip.tsx): a Claude Code session the chat speaks to, in either view
                  remote={lens.show && lens.enabled && (shown.terminal.tool ?? 'claude') === 'claude'
                    ? <RemoteChip key={shown.terminal.id} id={shown.terminal.id} name={shown.terminal.title ?? null} /> : undefined}
                  chatTools={lensMode === 'chat' && lens.show ? (
                    <Suspense fallback={null}>
                      <DensityMenu />
                      <ChangesButton id={shown.terminal.id} open={changesOpen} enabled={changesRoom} onToggle={toggleChanges} />
                    </Suspense>
                  ) : undefined}
                />
              )}
            </div>
          )}
          <Suspense fallback={null}>
            {view === 'dex' && <div className="w-dex-body"><PokedexView /></div>}
            {view === 'box' && <div className="w-dex-body"><BoxView /></div>}
            {view === 'shop' && <div className="w-dex-body"><ShopView /></div>}
            {view === 'today' && <div className="w-dex-body"><TodayLog /></div>}
            {view === 'board' && <div className="w-dex-body"><TodayBoard /></div>}
            {view === 'rank' && <div className="w-dex-body"><LeaderboardView /></div>}
          </Suspense>
          {/* (the 변경 사항 panel's width for the chat pane and the panel; folded for it, the terminals keep the box they
              had with the left panel open: --fold-pad, so a terminal fitted under the chat gets the size it will be shown at) */}
          <div className="w-term-body" style={{ display: view === 'terminal' ? undefined : 'none', ...(chPanel ? { '--ch-w': `${chWidth}px` } : {}), ...(foldNow ? { '--fold-pad': `${Math.max(0, sideWidth - RAIL_W)}px` } : {}) } as React.CSSProperties}
            // (a session dragged from the left list over here: rowDrag says where it would go, and opens it beside)
            ref={termBodyRef}
            onPointerDownCapture={split ? e => {
              const box = e.currentTarget.getBoundingClientRect()
              const i = Math.floor(((e.clientX - box.left) / Math.max(1, box.width)) * paneSids.length)
              const sid = paneSids[Math.max(0, Math.min(paneSids.length - 1, i))]
              if (sid) focusPane(sid)
            } : undefined}
>
            {paneDrop && <div className={`w-pane-drop${paneDrop.full ? ' full' : ''}`} style={{ left: `${(paneDrop.left * 100).toFixed(3)}%`, width: `${(paneDrop.width * 100).toFixed(3)}%` }} aria-hidden="true"><span>{paneDrop.hint}</span></div>}
            {tabNote && <div className="w-tab-note" role="status">{tabNote}</div>}
            {/* a session going on under another account: its pane waits, saying so, until the session is back (switchAccountOf) */}
            {switching && (() => {
              const i = split ? paneSids.indexOf(switching) : -1
              if (split ? i < 0 : shown?.sessionId !== switching) return null
              const left = split ? fracs.slice(0, i).reduce((a, b) => a + b, 0) : 0
              const width = split ? fracs[i] : 1
              return <div className="w-switching" role="status" style={{ left: `${(left * 100).toFixed(3)}%`, width: `${(width * 100).toFixed(3)}%` }}><span className="w-limit-wait" aria-hidden="true" />{t('계정을 바꾸는 중이에요…')}</div>
            })()}
            {withTerminal.length > 0 && mainRows.length === 0 && (
              <div className="w-term-empty">
                <p>{t('모든 세션이 세션 보드에 떠 있어요')}</p>
                <button className="w-launch-alt wide" onClick={() => bridge?.deck?.focus()}>{t('세션 보드 보기')}</button>
              </div>
            )}
            {withTerminal.length === 0 && (
              <div className="w-term-empty">
                <p>{t('아직 터미널이 없어요')}</p>
                <button className="w-launch-main" onClick={() => launch(false)}><PlusIcon size={15} /> {t('새로운 세션 시작하기')}</button>
                <button className="w-launch-alt wide" onClick={() => setPicking(true)}><SessionsIcon /> {t('예전 세션 이어하기')}</button>
              </div>
            )}
            <Suspense fallback={null}>
              {withTerminal.map(r => {
                if (!r.terminal) return null
                // (out on the session board: its screen is the board's; this one stays put away)
                const out = onDeck(r)
                // the shown chat session's terminal is active, never focused, under the opaque chat pane
                // until it has fitted once (src/chat/termWarm.ts); in terminal mode `warm` is always false
                const warm = lensMode === 'chat' && !out && view === 'terminal' && r.sessionId === shown?.sessionId && warmNeeded(r.terminal.id)
                const pane = split ? paneSids.indexOf(r.sessionId) : -1
                const active = out ? false : split
                  ? (view === 'terminal' && pane >= 0 && effectiveMode(r.terminal, mode, lensAll) === 'terminal') || warm
                  : (view === 'terminal' && shown?.sessionId === r.sessionId && !(r.sessionId === shown?.sessionId && lensMode === 'chat')) || warm
                // (first render only: whether its xterm fits before the replay arrives; only where this terminal
                // offers the chat, so with the chat off nothing of termWarm runs)
                if (lensAvailability(r.terminal, mode).show) noteMount(r.terminal.id, { active, visible: document.visibilityState === 'visible' })
                return <TerminalView key={r.terminal.id} term={r.terminal} active={active} mute={out} focus={warm || (split && r.sessionId !== shown?.sessionId) ? false : undefined} slot={pane >= 0 ? paneStyle(pane, paneSids.length, fracs) : undefined} />
              })}
            </Suspense>
            {split && paneSids.map((sid, i) => {
              const r = rowById.get(sid)
              if (!r?.terminal || effectiveMode(r.terminal, mode, lensAll) !== 'chat') return null
              const ref = paneRef(sid)
              const paneWho = sid === shown?.sessionId ? who : chatWho({ name: r.name ?? '', sprite: r.sprite ?? '', art: sessionArt(sid), noPokemon: noPokemon(r) }, workMode)
              const onTerm = () => { focusPane(sid); toTerminal() }
              return (
                <div key={sid} className={`w-chat-pane split${sid === shown?.sessionId ? ' on' : ''}`} style={{ ...paneStyle(i, paneSids.length, fracs), right: 'auto' }} onPointerDownCapture={() => focusPane(sid)}>
                  <ChatBoundary key={r.terminal.id} onTerminal={onTerm}>
                    <Suspense fallback={null}>
                      <ChatView
                        key={r.terminal.id}
                        term={r.terminal}
                        who={paneWho}
                        whoAt={paneWhoAt(sid, paneWho)}
                        project={r.project}
                        branch={r.branch ?? null}
                        onTerminal={onTerm}
                        onStop={readOnlyChat(r.terminal) ? undefined : () => ref.current?.stop()}
                        workMode={workMode}
                        onHelp={openChatHelp}
                        footer={readOnlyChat(r.terminal) ? <ReadOnlyFoot tool={r.terminal.toolName ?? 'Codex'} onTerminal={onTerm} />
                          : <Suspense fallback={null}><Composer key={r.terminal.id} term={r.terminal} who={paneWho} onTerminal={onTerm} control={sid === shown?.sessionId ? chatControl : controlOf(r)} focusRef={ref} /></Suspense>}
                      />
                    </Suspense>
                  </ChatBoundary>
                </div>
              )
            })}
            {split && paneSids.slice(1).map((sid, i) => (
              <PaneEdge key={sid} left={paneStyle(i + 1, paneSids.length, fracs).left} panes={paneSids.length} onDragging={setSideDragging} onEven={() => setFracs(null, true)}
                onAt={(at, done) => setFracs(moveEdge(fracs, i, at, MIN_PANE_W / Math.max(1, chRoom)), done)} />
            ))}
            {!split && lensMode === 'chat' && view === 'terminal' && shown?.terminal && (
              <div className="w-chat-pane">
                <ChatBoundary key={shown.terminal.id} onTerminal={toTerminal}>
                  <Suspense fallback={null}>
                    <ChatView
                      key={shown.terminal.id}
                      term={shown.terminal}
                      who={who}
                      whoAt={whoAt}
                      project={shown.project}
                      branch={shown.branch ?? null}
                      onTerminal={toTerminal}
                      onStop={readOnlyChat(shown.terminal) ? undefined : stopChat}
                      onChanges={changesRoom && !readOnlyChat(shown.terminal) ? openChangesAt : undefined}
                      workMode={workMode}
                      onHelp={openChatHelp}
                      footer={readOnlyChat(shown.terminal) ? <ReadOnlyFoot tool={shown.terminal.toolName ?? 'Codex'} onTerminal={toTerminal} />
                        : <Suspense fallback={null}><Composer key={shown.terminal.id} term={shown.terminal} who={who} onTerminal={toTerminal} control={chatControl} focusRef={composerRef} /></Suspense>}
                    />
                  </Suspense>
                </ChatBoundary>
              </div>
            )}
            {/* 변경 사항: the chat area's right column, after the conversation and its composer (DOM order = visual order) */}
            {chPanel && shown?.terminal && (
              <ChatBoundary key={`changes:${shown.terminal.id}`} onTerminal={toTerminal} where="w-ch-failed">
                {/* (while its code loads, its column is already the panel's grey: nothing under the chat shows through) */}
                <Suspense fallback={<div className="w-ch-wait" aria-hidden="true" />}>
                  <ChangesPanel key={shown.terminal.id} id={shown.terminal.id} width={chWidth} max={chMax} onWidth={setChangesWidth} onClose={() => setChangesOpen(false)} target={chTarget} />
                </Suspense>
              </ChatBoundary>
            )}
          </div>
        </section>
      )}

      {/* 업무 모드: no "who goes?" pickers (sendOut picks), no Pokémon beside past sessions, and
          the after-update notes wait until it is off (they may speak of the game) */}
      {swapFor && dex && !workMode && (
        <SwapPicker dex={dex} currentDex={monOf(swapFor)?.dex ?? 0} onPick={uid => doSwap(swapFor, uid)} onClose={() => setSwapFor(null)} />
      )}
      {picking && <Suspense fallback={null}><ResumePicker onPick={resume} onClose={() => setPicking(false)} openIds={openIds}
        monFor={workMode ? undefined : (sid) => { const uid = dex?.remembered?.[sid]; const m = uid ? dex?.mons?.[uid] : undefined; return m ? { src: spriteUrl(m.dex, m.shiny), name: nameOf(pokemonById(m.dex)) } : null }} /></Suspense>}
      {throwing && dex && !workMode && (
        <ThrowPicker dex={dex} resume={!!throwing.resume} tools={throwing.resume ? [] : sessionTools(settings.session).tools} defaultTool={sessionTools(settings.session).defaultTool}
          onPick={(uid, tool) => openSession({ ...throwing, ...(tool && tool !== 'claude' ? { tool } : {}) }, uid)} onClose={() => setThrowing(null)} />
      )}
      {!workMode && <PatchNotes />}
      {notesOpen && !workMode && <PatchNotesHistory onClose={() => setNotesOpen(false)} />}
      {feedbackOpen && <FeedbackPin view={expanded ? view : 'widget'} onClose={closeFeedback} />}
      {settingsOpen && <SettingsView at={settingsAt} onClose={() => { setSettingsOpen(false); setSettingsAt(undefined) }} version={update?.current} onFeedback={() => { setSettingsOpen(false); setSettingsAt(undefined); setFeedbackOpen(true) }} />}
      {jumpOpen && (
        <QuickJump
          current={expanded && view === 'terminal' ? shown?.sessionId ?? null : null}
          entries={listIds.flatMap((sid): JumpEntry[] => {
            const r = rowById.get(sid)
            if (!r || r.terminal?.status !== 'running') return []
            const parts = sessionRowParts({ title: r.title, name: r.name, project: r.project, level: null, helpers: 0, noPokemon: noPokemon(r), shell: r.shell }, workMode)
            const waiting = bucketOf({ id: sid, mood: r.mood, asking: !!r.terminal.asking }) === 0
            return [{
              id: sid,
              // (named as its row is: the trainer's name for it, else 새 세션)
              label: r.title ?? t('새 세션'),
              project: r.project, branch: r.branch ?? null, waiting,
              state: waiting ? 'wait' : r.mood === 'working' ? 'run' : 'idle',
              picture: parts.picture === 'shell' ? <span className="qj-glyph">&gt;_</span>
                : parts.picture === 'glyph' ? <span className="qj-glyph"><TerminalIcon size={14} /></span>
                : <img src={r.sprite} alt="" draggable={false} />,
            }]
          })}
          onPick={openFromJump}
          onClose={() => setJumpOpen(false)}
        />
      )}
      {mode === 'widget' && <ResizeGrip />}
    </div>
  )
}

export default Widget
