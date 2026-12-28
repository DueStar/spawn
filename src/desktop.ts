/**
 * desktop.ts — the bridge to the desktop app (electron/preload.cjs). In a
 * plain browser `window.spawn` is absent and every helper is a no-op
 * (no terminals, no game actions).
 */

import { useSyncExternalStore } from 'react'
import type { AnswerChoice, AnswerRefusal, ChangeEdit, ChangeFile, ChangeSummary, ChatUpdate, EchoVerdict, Expect, ImageRefusal, InterruptRefusal, LinkCardData, RedrawRefusal, ScreenVerdict, SendRefusal, SubmitRefusal } from './chat/types'

/** A move 하트비늘 (상점) can remember: names [ko, en, ja], type id, the level it is learned at (null: by no level) */
export interface RemindMove { id: number; n?: [string, string, string]; t?: string; lv: number | null }

export interface TerminalInfo {
  id: string
  sessionId: string
  cwd: string
  project: string
  status: 'running' | 'exited'
  createdAt: number
  exitCode: number | null
  /** The trainer's name for the session, if given */
  title: string | null
  /** The session is waiting on a question (folder trust, a permission, a choice) */
  asking?: boolean
  /** The AI tool it runs: 'claude' (Claude Code) or an id from 설정 › 세션 › AI 도구 */
  tool?: string
  toolName?: string
  /** Only Claude Code sessions resume by id */
  canResume?: boolean
  /** The Claude account it runs under: 'main' (the user's own login) or an extra account's id (electron/accounts.cjs) */
  account?: string
  /**
   * The chat view (present only while it is on, and only on a Claude Code session): 'armed' when
   * the session was launched with its hooks; otherwise why not ('unarmed': opened before it was
   * turned on; 'version': a Claude Code version not checked; 'starting': getting ready)
   */
  chat?: 'armed' | 'unarmed' | 'version' | 'starting' | 'failed' | 'codex-waiting'
}

/** Another AI tool a session can run (설정 › 세션 › AI 도구) */
export interface AiTool { id: string; name: string; command: string }

export interface PastSession {
  id: string
  cwd: string
  project: string
  title: string
  updatedAt: number
  sizeKb: number
  /** Its Claude Code process is still running somewhere else (another terminal): not one of the app's tabs */
  running: boolean
  /** Open in one of the app's tabs (the tab's own id, or the conversation a /clear gave it) */
  open?: boolean
  /** Its tab was just closed and its Claude Code is still ending (deleting it waits for that) */
  closing?: boolean
  /** A conversation a /clear in an app tab left behind (the one after it has the same title): folded by default */
  superseded?: boolean
  /** The trainer named it in the app */
  named?: boolean
}

/** A listed past session's state now (sessions:states) */
export interface PastSessionState { id: string; open: boolean; closing: boolean; running: boolean }

interface spawnBridge {
  isDesktop: true
  terminals: {
    list(): Promise<TerminalInfo[]>
    create(opts?: { cwd?: string; resume?: string; sessionId?: string; tool?: string; account?: string }): Promise<TerminalInfo | { error: string }>
    pickFolder(): Promise<string | null>
    /** 3단계: continue a Claude session under another account (src/accounts.ts) */
    switchAccount(id: string, account: string): Promise<{ ok: true } | { ok: false; reason: string }>
    /** The sessions open when the app last closed, once per run; none when 설정 › 세션 says not to */
    restorable(): Promise<{ sessionId: string; cwd: string; tool: string }[]>
    /** The git branch of each folder (null: not in a repository) */
    branches(dirs: string[]): Promise<Record<string, string | null>>
    history(): Promise<PastSession[]>
    /** The state now of sessions listed by history() */
    states(ids: string[]): Promise<PastSessionState[]>
    /** Deletes a past session (its transcript into the trash for 7 days); never one open or running. One whose tab was
     * just closed is waited for while its Claude Code ends (up to 30 s) */
    trash(id: string): Promise<{ ok: true; moved: number; waited?: number } | { ok: false; reason: 'invalid' | 'open' | 'running' | 'none' | 'failed' }>
    /** Puts a trashed session back */
    restore(id: string): Promise<{ ok: boolean; reason?: string }>
    /** The output so far, and the number of the last batch in it (terminals:data carries each batch's) */
    buffer(id: string): Promise<{ data: string; seq: number }>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    send(id: string, text: string): Promise<{ ok: boolean; reason?: string }>
    close(id: string): Promise<void>
    rename(id: string, title: string): Promise<boolean>
    /** The folders of the open and past sessions, the latest first, those still there */
    folders?(): Promise<string[]>
    /** The session's `/cd` was seen: the tab's folder from now on */
    moved?(id: string, dir: string): Promise<boolean>
    /** Drag a tab: put it at `index` in the tab order */
    move(id: string, index: number): Promise<boolean>
    pathForFile(file: File): string
    openUrl(url: string): Promise<void>
    /** A file named in a session's output, at a line: opened in the code editor (Ctrl+click) */
    /** opts.from 'chat': a path chip in the chat view — opened in the code editor or shown in its folder, never run */
    openPath(id: string, file: string, line?: number, col?: number, opts?: { from: 'chat' }): Promise<boolean>
    onData(fn: (p: { id: string; data: string; seq: number }) => void): () => void
    onList(fn: (list: TerminalInfo[]) => void): () => void
  }
  /** The chat view of a Claude Code session (electron/chatHost.cjs; the event model in src/chat/types.ts) */
  chat: {
    /** Start showing a session as chat: a `reset` follows on onUpdate */
    open(id: string): Promise<{ ok: true } | { ok: false; reason: 'off' | 'not-claude' | 'unarmed' | 'version' }>
    /** The view is gone (the reading stops a minute later unless opened again) */
    close(id: string): void
    /** The page before the first item: items arrive as an upsert */
    older(id: string): Promise<{ ok: boolean; loaded: number }>
    /** Read again from the start (다시 읽기): banners re-judged, a `reset` follows */
    reload(id: string): Promise<{ ok: boolean }>
    /** Send the view again as it is (after a lost update): a `reset` with the same banners follows */
    resync(id: string): Promise<{ ok: boolean }>
    /** A sub-agent's items, under its Agent row (`parent: toolId`), as an upsert */
    agent(id: string, toolId: string): Promise<{ ok: boolean }>
    /** Remote Control on or off in the session (its transcript: electron/remoteControl.cjs) */
    remote?(id: string): Promise<{ ok: true; state: 'on' | 'off' | 'unknown'; url?: string; reason?: string } | { ok: false }>
    /** "전체 보기": one item read again whole from the transcript (main caps it at 2 000 000 characters) */
    full(id: string, itemId: string): Promise<{ ok: true; text: string; truncated: boolean; md: boolean } | { ok: false; reason: 'gone' | 'unknown' | 'none' }>
    /** A picture this conversation names (electron/chatPictures.cjs), for its thumbnail */
    localImage?(id: string, path: string): Promise<{ ok: true; type: string; bytes: Uint8Array } | { ok: false; reason: 'type' | 'unnamed' | 'missing' | 'size' | 'gone' }>
    /** A picture the user sent with a message, read again from its transcript line (electron/chatFull.cjs readUserImage) */
    userImage?(id: string, itemId: string, index: number): Promise<{ ok: true; type: string; bytes: Uint8Array } | { ok: false; reason: 'unknown' | 'gone' | 'type' | 'size' }>
    /** The changes panel: every file this conversation changed (the worker's index of the whole transcript) */
    changes(id: string): Promise<{ ok: true; summary: ChangeSummary; files: ChangeFile[]; agentsUnread: number } | { ok: false }>
    /** One file's edits, newest last (at most 20 with their diffs, read again from the transcript); `more` older ones */
    changeFile(p: { id: string; file: string; before?: number }): Promise<{ ok: true; file: ChangeFile; edits: ChangeEdit[]; more: number } | { ok: false; reason: 'unknown' | 'gone' }>
    onUpdate(fn: (u: ChatUpdate) => void): () => void
    /** The composer, step one: the text typed into the terminal without Enter (src/chat/send.ts) */
    send(p: { id: string; sendId: string; text: string; images: string[]; screen: ScreenVerdict; shell?: boolean; noDialog?: boolean }): Promise<{ ok: true; expect: Expect; command: boolean; minEnterMs: number } | { ok: false; reason: SendRefusal }>
    /** Step two: Enter, once, only when the page saw the echo (`echo: 'ok'`) */
    submit(p: { id: string; sendId: string; echo: EchoVerdict }): Promise<{ ok: true } | { ok: false; reason: SubmitRefusal }>
    /** 멈추기: one Esc while the session works */
    interrupt(id: string): Promise<{ ok: true } | { ok: false; reason: InterruptRefusal }>
    /** the mode menu: one Shift+Tab (main checks the session, no dialog, no send in flight) */
    cycleMode(id: string): Promise<{ ok: true } | { ok: false; reason: string }>
    /** the dialog card: one key, or one line of words (main checks the session, no hold, no send in flight) */
    dialogKey(p: { id: string; key: 'up' | 'down' | 'enter' | 'esc' | 'end' | 'backspace' | 'text'; text?: string; n?: number }): Promise<{ ok: true } | { ok: false; reason: string }>
    /** An image's bytes: main checks them by their first bytes and keeps the file; the page gets a token */
    image(p: { id: string; bytes: Uint8Array }): Promise<{ ok: true; token: string; type: 'png' | 'jpeg' | 'gif' | 'webp' } | { ok: false; reason: ImageRefusal }>
    /** A chip removed before sending: its file goes */
    dropImage(p: { id: string; token: string }): void
    /** The @ mention: file names from the session's own folder that match (names only) */
    files(p: { id: string; query: string }): Promise<{ ok: true; files: string[] } | { ok: false }>
    /** The / menu: the session's commands and skills besides Claude Code's own (front matter only; main picks the folders) */
    commands?(p: { id: string }): Promise<{ ok: true; commands: unknown[] } | { ok: false }>
    /** Whether a send of this session ended without Enter because its page went away (asked once, as the composer opens) */
    stranded(id: string): Promise<{ stranded: boolean }>
    /** The session whose chat is the shown view, or null (a question is answered from the chat only while shown) */
    visible(id: string | null, on?: boolean): void
    /** An answer card's choice: main checks it and builds what is sent (never the page) */
    answer(p: { id: string; holdId: string; choice: AnswerChoice; option?: number; picks?: number[][]; other?: (string | null)[] }): Promise<{ ok: true } | { ok: false; reason: AnswerRefusal }>
    /** One resize nudge (a row less, then back) for the shown chat's terminal that replayed before it fitted; never a write */
    redraw(id: string): Promise<{ ok: true } | { ok: false; reason: RedrawRefusal }>
    /** spawn.log only (1.5.3): a send the page refused for its screen, with the screen's masked shape */
    diag?(p: { id: string; why: string; shape: string }): void
    /** Link previews: one link's card for the view of terminal `id`, fetched by the chat worker under the preview
     *  policy; { ok: false } at once while off, and for a link that is not in that view's answers */
    preview(p: { id: string; url: string }): Promise<{ ok: true; card: LinkCardData } | { ok: false; again?: true }>
  }
  cloud: {
    signIn(): Promise<{ ok: boolean; reason?: string }>
    signOut(): Promise<{ ok: boolean }>
    sync(): Promise<{ ok: boolean; reason?: string }>
  }
  settings: {
    get(): Promise<AppSettings>
    /** A part of the settings ({ notify: { flee: false } }); the whole new settings come back */
    set(patch: SettingsPatch): Promise<AppSettings>
    onChange(fn: (s: AppSettings) => void): () => void
    /** The tray's 설정: open the settings screen */
    onOpen(fn: () => void): () => void
    /** 업무 모드 when the page loaded (read before the first paint, electron/preload.cjs) */
    workModeAtLoad?: boolean
  }
  board: {
    get(board: BoardKind): Promise<{ ok: boolean; reason?: string; rows?: BoardRow[] }>
    profile(): Promise<{ ok: boolean; reason?: string; profile?: BoardProfile | null }>
    setProfile(p: { nickname: string; isPublic: boolean; partner: number | null }): Promise<{ ok: boolean; reason?: string }>
  }
  /** 설정 › 계정: the Claude accounts (src/accounts.ts) */
  accounts?: {
    list(): Promise<import('./accounts').AccountsInfo>
    act(a: import('./accounts').AccountAction): Promise<{ ok: boolean; reason?: string; id?: string }>
    onChange(fn: () => void): () => void
  }
  /** 작업 폴더 나눠서 새 세션 (electron/worktree.cjs): a git worktree of the picked repo on a new branch */
  worktree?: {
    create(cwd: string): Promise<{ ok: true; path: string; branch: string } | { ok: false; reason: 'not-git' | 'git' }>
    /** 작업 폴더 정리 */
    list(): Promise<{ ok: true; list: WorktreeInfo[] }>
    remove(path: string): Promise<{ ok: true; branchKept: boolean } | { ok: false; reason: 'dirty' | 'in-use' | 'gone' | 'not-spawn' }>
  }
  /** 디자인 모드 (electron/designPick.cjs): a page for a terminal; its picks come back as text for that terminal */
  design?: {
    open(url: string, terminalId: string): Promise<{ ok: boolean; url?: string; reason?: string }>
    onPick(fn: (p: { terminalId: string; text: string }) => void): () => void
  }
  /** The session board (electron/deck.cjs) */
  deck?: {
    get(): Promise<BoardState & { tiles: Record<string, BoardTile> }>
    add(id: string, x: number, y: number): Promise<{ ok: boolean; reason?: string }>
    remove(id: string): void
    dropped(id: string, x: number, y: number): Promise<boolean>
    layout(l: BoardLayout): void
    focus(): void
    close(): void
    minimize(): void
    tiles(t: Record<string, BoardTile>): void
    onState(fn: (s: BoardState) => void): () => void
    onTiles(fn: (t: Record<string, BoardTile>) => void): () => void
    onBack(fn: (id: string) => void): () => void
    rename(id: string, name: string): Promise<{ ok: boolean }>
    onRename(fn: (p: { id: string; name: string }) => void): () => void
  }
  /** The usage modal's per-model weeks, read from Claude Code's own /usage (electron/usageProbe.cjs) */
  usage?: { probe(account: string): Promise<UsageProbe>; refresh?(): void }
  /** 폰에서 쓰기 (electron/remoteServer.cjs): a phone's send for this page to run; the server's state, pairing, devices */
  remote?: {
    onSend(fn: (p: { reqId: string; id: string; text: string }) => void): () => void
    reply(reqId: string, result: { ok: true } | { ok: false; reason: string }): void
    state(): Promise<RemoteState>
    newCode(): Promise<{ ok: true; code: string; expiresAt: number } | { ok: false; reason: string }>
    remove(deviceId: string): Promise<boolean>
    /** tailscale serve on :8443 (electron/remoteTailscale.cjs): its state, and the user's 열기 / 닫기 */
    tailscale(): Promise<TailscaleState>
    tailscaleOpen(): Promise<{ ok: boolean; reason?: string }>
    tailscaleClose(): Promise<{ ok: boolean; reason?: string }>
  }
  /** 오늘 할 일 (electron/today.cjs): the last result, a run (only with the setting on), a link of the result */
  /** 실행 중 패널 (electron/procs.cjs) */
  procs?: {
    mem(): Promise<{ total: number; free: number }>
    list(): Promise<import('./procs').ProcsList>
    kill(pid: number): Promise<{ ok: boolean; reason?: string }>
  }
  /** 만든 것 (electron/made.cjs): artifacts, local pages, deployed sites and .html files the sessions made */
  made?: {
    list(): Promise<import('./made').MadeList>
    mark(key: string, what: 'pin' | 'unpin' | 'hide' | 'unhide-all'): Promise<boolean>
    open(key: string, folder?: boolean): Promise<boolean>
  }
  today?: {
    get(): Promise<{ last: import('./today').TodayResult | null; running: boolean; date: string }>
    run(): Promise<import('./today').TodayResult>
    open(url: string): Promise<void>
    /** 인증 필요 › 연결하기 (electron/mcpAuth.cjs): signs the section's connector in; server null: nothing needed it */
    auth?(account: string, section: string): Promise<{ ok: boolean; reason?: string; server?: string | null }>
  }
  /** 설정 › 계정 › 연동된 앱 (electron/connections.cjs): read only, names and states */
  connections?: {
    list(fresh?: boolean): Promise<import('./accounts').ConnectionsInfo>
    openSettings(): Promise<void>
  }
  data: {
    exportBackup(): Promise<{ ok: boolean; path?: string; reason?: string }>
    openFolder(): Promise<boolean>
  }
  env: {
    check(): Promise<Record<'claude' | 'git', { ok: boolean; version: string | null; link: string }>>
    openLink(key: 'claude' | 'git' | 'release'): Promise<void>
  }
  toast: {
    show(event: unknown): void
    done(): void
    /** The toast page listens now: main sends what waited */
    ready(): void
    /** A notification was clicked: the app window opens the Pokédex at this species */
    open(id: number): void
    onEvent(fn: (event: any) => void): () => void
  }
  game: {
    throw(sessionId: string, uid: string): Promise<{ ok: boolean; reason?: string }>
    release(uid: string): Promise<{ ok: boolean; reason?: string; dust?: number }>
    /** 상점: an item bought with 별의모래 (server/pokedex.js buy) */
    buy(item: string, arg?: { uid?: string; to?: number; ball?: string; type?: string; dex?: number; anyway?: boolean; item?: string; move?: number }): Promise<{ ok: boolean; reason?: string; options?: number[]; uids?: string[]; moves?: RemindMove[]; balance?: number }>
    /** the box's 놓아주기 for several: shiny / legendary / mythical come back as `ask` unless sure */
    releaseMany(uids: string[], sure?: boolean): Promise<{ ok: boolean; reason?: string; ask?: string[]; released?: string[]; kept?: { uid: string; reason: string }[]; dust?: number }>
    /** Kept for older pages; nothing calls it; always refused now that party is [] */
    exchange(boxUid: string, partyUid: string): Promise<{ ok: boolean; reason?: string }>
    /** The box in the trainer's own order (every box Pokémon, each once) */
    arrange(order: string[]): Promise<{ ok: boolean; reason?: string }>
    /** 진화하지 않기: levels up without evolving until switched off (server/pokedex.js setNoEvolve) */
    noEvolve?(uid: string, on: boolean): Promise<{ ok: boolean; reason?: string }>
    swap(sessionId: string, uid: string): Promise<{ ok: boolean; reason?: string }>
  }
  update: {
    get(): Promise<UpdateState | null>
    install(): Promise<UpdateState | null>
    restart(): Promise<boolean>
    onState(fn: (s: UpdateState) => void): () => void
  }
  /** Feedback from a pin on the screen (electron/feedback.cjs) */
  feedback: {
    /** A picture of that part of the page (page pixels), for the preview; null if it could not be taken */
    capture(rect: { x: number; y: number; width: number; height: number }): Promise<string | null>
    /** Sends it to our Supabase feedback table (write-only); with attach, the spot's picture goes too */
    send(note: FeedbackNote & { attach: boolean }): Promise<{ ok: boolean; attached?: boolean; reason?: string }>
    copy(note: FeedbackNote): Promise<{ ok: boolean; reason?: string }>
  }
  widget: {
    hide(): Promise<void>
    getMode(): Promise<WidgetMode>
    minimize(): Promise<void>
    setMode(mode: WidgetMode): Promise<WidgetMode>
    onMode(fn: (mode: WidgetMode) => void): () => void
    onOpenDex(fn: (id: number) => void): () => void
    resize(width: number, height: number): void
    /** A Windows notification and a flashing taskbar button, only while the app is not in front */
    alert(title: string, body: string): void
  }
}

/** 폰에서 쓰기: whether the server listens, where, and the phones that may use it */
export interface RemoteState { on: boolean; listening: boolean; port: number; url: string | null; reason?: string; devices: { id: string; name: string; addedAt: number; lastSeen: number | null }[] }

export type TailscaleState = { installed: false } | { installed: true; running: false } | { installed: true; running: true; https: boolean; served: boolean; url: string }

/** A worktree spawn made (electron/worktree.cjs listWorktrees) */
export interface WorktreeInfo { root: string; path: string; branch: string; inUse: boolean; dirty: boolean; merged: boolean }

export type BoardLayout = 'auto' | '1' | '2' | '3'
export interface BoardState { ids: string[]; layout: BoardLayout }
/** What the main page says about a tile (src/board/tiles.ts): its header, its chat's who, its composer's control */
export interface BoardTile {
  sessionId: string
  name: string
  title: string
  sprite: string
  state: string
  stateLabel: string
  project: string
  branch: string | null
  who: import('./chat/lensMode').ChatWho
  control: import('./components/chat/ControlRow').ComposerControl
  mode: 'chat' | 'terminal'
  chatOk: boolean
  /** the header's picture rule (sessionHeaderParts) */
  picture?: 'pokemon' | 'glyph' | 'shell'
  /** what the rename box starts with: the session's own name */
  ownName?: string | null
  /** with several accounts: the account's name */
  account?: string | null
  /** 1.13.6: switched from the board too (the main window's AccountSwitch): its id, the accounts, the re-read cost, busy */
  accountId?: string
  accounts?: { id: string; label: string }[]
  reloadCost?: number | null
  switchBusy?: boolean
}

/** /usage's rows: Current session, Current week (all models), Current week (<model>) */
export type UsageProbe = { ok: true; rows: { key: 'session' | 'week' | 'model'; label: string; model?: string; pct: number; resets?: string }[] } | { ok: false; reason: string }

export interface FeedbackNote {
  text: string
  context: { view: string; element?: string; text?: string; width: number; height: number; lang: string }
}

export interface UpdateState {
  status: 'idle' | 'current' | 'available' | 'downloading' | 'ready'
  current: string
  latest: string | null
  notes: string
  /** The same notes in English and Japanese; empty from a manifest that has none */
  notesEn?: string
  notesJa?: string
  progress: number
  error: string | null
  /** The new release needs a new Electron: download the full app instead */
  needsFull: boolean
  page: string
}

export type WidgetMode = 'widget' | 'window' | 'fullscreen'

declare global {
  interface Window { spawn?: spawnBridge }
}

/** The app's languages (src/i18n.ts) */
export type Lang = 'ko' | 'en' | 'ja'

/** The 설정 screen's values (electron/settings.cjs keeps them and checks every change) */
export interface AppSettings {
  notify: { catch: boolean; flee: boolean; evolve: boolean; levelup: boolean; rareOnly: boolean; duration: 'short' | 'normal' | 'long'; quiet: boolean; quietFrom: string; quietTo: string; sound: boolean; sessions: boolean }
  privacy: { hidePrompts: boolean }
  session: { defaultCwd: string; model: '' | 'opus' | 'sonnet' | 'haiku'; permissionMode: '' | 'default' | 'acceptEdits' | 'plan' | 'auto'; confirmClose: boolean; restoreOnStart: boolean; tools: AiTool[]; defaultTool: string; chatView: boolean; chatViewOn?: boolean; linkPreviews: boolean; autoSort: boolean; manualOrderOn?: boolean }
  /** workMode: 업무 모드 (src/workMode.ts) */
  app: { openAtLogin: boolean; startHidden: boolean; widgetOnTop: boolean; language: 'auto' | Lang; workMode: boolean }
  terminal: { scrollback: 1000 | 5000 | 10000; font: TerminalFont }
  /** 오늘 할 일 모아보기 (electron/today.cjs) */
  today: { on: boolean; account: string; accounts: string[]; model: 'sonnet' | 'opus' | 'haiku' }
  /** 폰에서 쓰기 (electron/remoteServer.cjs) */
  remote: { on: boolean; port: number }
  /** 서브에이전트 조력자 (server/helperRules.js) */
  helpers: { order: 'random' | 'high' | 'low'; only: 'all' | 'final' | 'unevolved'; noEvolve: boolean }
}
/** The terminal font choices (their font stacks: src/termFont.ts) */
export type TerminalFont = 'default' | 'consolas' | 'cascadia' | 'd2coding'
export type BoardKind = 'caught' | 'shiny' | 'legends' | 'week'
export interface BoardRow { place: number; rn: number; nickname: string; partner: number | null; value: number; me: boolean }
export interface BoardProfile { nickname: string; isPublic: boolean; partner: number | null; caught: number; shiny: number; legends: number; week: number; flagged: boolean }
export type SettingsPatch = { [G in keyof AppSettings]?: Partial<AppSettings[G]> }

export const bridge: spawnBridge | null = typeof window !== 'undefined' ? window.spawn ?? null : null
export const isDesktop = !!bridge

let terminals: TerminalInfo[] = []
const listeners = new Set<() => void>()

function setList(list: TerminalInfo[]) {
  terminals = list
  // Who each session is drawn as comes from the server's game state (src/pokedexStore.ts)
  listeners.forEach(l => l())
}

if (bridge) {
  bridge.terminals.list().then(setList).catch(() => {})
  bridge.terminals.onList(setList)
}

// Terminal output: one subscription for the whole page, handed to the terminal it is for.
// A subscription per terminal copied every chunk across the bridge once per open terminal.
const dataHandlers = new Map<string, Set<(data: string, seq: number) => void>>()
let dataSubscribed = false

/** Output of one terminal; returns the unsubscribe */
export function onTerminalData(id: string, fn: (data: string, seq: number) => void): () => void {
  if (!bridge) return () => {}
  if (!dataSubscribed) {
    dataSubscribed = true
    bridge.terminals.onData(({ id: from, data, seq }) => { dataHandlers.get(from)?.forEach(h => h(data, seq)) })
  }
  let set = dataHandlers.get(id)
  if (!set) { set = new Set(); dataHandlers.set(id, set) }
  set.add(fn)
  return () => {
    const s = dataHandlers.get(id)
    if (!s) return
    s.delete(fn)
    if (!s.size) dataHandlers.delete(id)
  }
}

export function useTerminals(): TerminalInfo[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => terminals,
    () => terminals,
  )
}
