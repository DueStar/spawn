/**
 * workMode — 업무 모드 (설정 › 앱, Ctrl+Shift+H / ⌘⇧H): one switch that hides
 * everything Pokémon, so the app looks like a plain session tool at the office
 * or in public. The game keeps running underneath (steps, levels, encounters,
 * catches, the Pokédex, cloud sync, ranking); turning it off shows it all again.
 *
 * One source of truth: settings `app.workMode` (electron/settings.cjs). The
 * pages read it through useWorkMode() and put WORK_MODE_CLASS on their root
 * element (src/settingsStore.ts); the main process reads the same setting for
 * the catch cards and its own words. What each surface shows is decided here,
 * in small functions the tests can call.
 */

import { isMac } from './platform'
import { pickResting, type RestingDex } from './resting'

/** On the document element of every page while the mode is on */
export const WORK_MODE_CLASS = 'work-mode'

/**
 * The shortcut: Ctrl+Shift+H on Windows, ⌘⇧H on macOS. It is read in src/keys.ts
 * (appShortcut → 'workMode'), where the app's other keys are. Free on Windows, in
 * Chromium and in the app; Claude Code has nothing on it either (a terminal can't tell
 * Ctrl+Shift+H from Ctrl+H, which is backspace there). On a Mac the menu has ⌘H and ⌥⌘H,
 * not ⌘⇧H. The app takes it before the terminal, so the pty never gets it. Named as
 * the platform names keys (src/platform.ts modCombo: Ctrl+1 / ⌘1; ⇧ on a Mac as in its menus).
 */
export function workModeKeyLabel(mac: boolean = isMac()): string {
  return mac ? '⌘⇧H' : 'Ctrl+Shift+H'
}

/** The app's views, in their Ctrl+1–5 order */
export const VIEWS = ['terminal', 'dex', 'box', 'today', 'rank'] as const
/** 'board': 오늘 할 일 (electron/today.cjs), a view only while its setting is on; 'shop': 상점 (src/components/ShopView.tsx),
 * right after 박스; neither has a Ctrl+number of its own (Ctrl+1–5 stay as they were) */
export type View = (typeof VIEWS)[number] | 'board' | 'shop'

/**
 * The views that can be opened: only the sessions in work mode (도감 / 박스 / 기록 / 랭킹 hidden); 오늘 할 일 right after
 * the sessions while it is on (a work tool: in work mode too)
 */
export function visibleViews(workMode: boolean, board = false): readonly View[] {
  const base: View[] = workMode ? ['terminal'] : ['terminal', 'dex', 'box', 'shop', 'today', 'rank']
  return board ? [base[0], 'board', ...base.slice(1)] : base
}

/** The view on screen: a hidden one gives way to the sessions */
export function viewIn(view: View, workMode: boolean, board = false): View {
  return visibleViews(workMode, board).includes(view) ? view : 'terminal'
}

/** The game events that pop up as a card (the ?toast window): none in work mode */
const TOAST_KINDS = new Set(['catch', 'flee', 'evolve', 'levelup'])
export function shouldToast(event: { kind?: string } | null | undefined, workMode: boolean): boolean {
  return !workMode && !!event && TOAST_KINDS.has(String(event.kind))
}

export interface SessionRowInput {
  /** The trainer's name for the session */
  title: string | null
  /** The Pokémon working it (its name) */
  name: string
  /** The session's folder */
  project: string
  /** The Pokémon's level, when one works it */
  level: number | null
  /** Box Pokémon helping its subagents */
  helpers: number
  /** A spawn tab no Pokémon works (none rested when it opened, or it lost its own): one can be placed */
  noPokemon?: boolean
  /** A plain shell tab */
  shell?: boolean
}

export interface SessionRowParts {
  /** Left of the row: the Pokémon, a neutral session glyph, or the shell's prompt mark */
  picture: 'pokemon' | 'glyph' | 'shell'
  /** "Lv.17" before the name; null: none */
  level: number | null
  /** Line 2's first words: the Pokémon's name, or in work mode the folder */
  label: string
  /** The helpers' pictures */
  helpers: boolean
  /** The swap button (another Pokémon for the session, or one for a tab that has none) */
  swap: boolean
  /** The context bar's label: 'HP', or in work mode '컨텍스트' (a Korean key, through t()) */
  barLabel: 'HP' | '컨텍스트'
}

/**
 * What a session row in the side panel shows. In work mode it keeps the session's
 * name, folder, branch, status, model and tokens; the context bar stays, as a
 * plain context bar. A session no Pokémon works yet shows the plain glyph and its
 * folder (as in work mode), with its HP bar and any subagent helpers.
 */
export function sessionRowParts(row: SessionRowInput, workMode: boolean): SessionRowParts {
  if (workMode) {
    return { picture: row.shell ? 'shell' : 'glyph', level: null, label: row.project, helpers: false, swap: false, barLabel: '컨텍스트' }
  }
  if (row.noPokemon && !row.shell) {
    return { picture: 'glyph', level: null, label: row.project, helpers: row.helpers > 0, swap: true, barLabel: 'HP' }
  }
  return {
    picture: row.shell ? 'shell' : 'pokemon', level: row.level, label: row.name,
    helpers: row.helpers > 0, swap: row.level !== null, barLabel: 'HP',
  }
}

/**
 * The name a session goes by in a notification, the question card and notes: the
 * trainer's name for it, else its Pokémon's, in work mode (or while no Pokémon works
 * it: its picture may still be the last one's) its folder. null: none (the caller
 * says 새 세션).
 */
export function sessionLabel(row: { title: string | null; name: string; project: string; noPokemon?: boolean }, workMode: boolean): string | null {
  if (row.title) return row.title
  return workMode || row.noPokemon ? (row.project || null) : row.name
}

/**
 * Work mode opens a session without the "who goes?" picker: the Pokémon goes out
 * all the same, picked as the server picks one for a session nobody threw for
 * (src/resting.ts pickResting: `prefer` if it rests, else the resting one that
 * worked most recently, else a random resting one). null: nobody rests (the
 * session opens without one and gets the next to rest).
 */
export function autoPartner(dex: RestingDex, prefer?: string | null, random?: () => number): string | null {
  return pickResting(dex, prefer, random)
}

/**
 * The widget's hide button's tooltip, as its Korean key (t() fills {tray} with the
 * platform's word on a Mac): in work mode the tray icon, not the Poké Ball
 */
export function hideTitleKey(workMode: boolean, mac: boolean): string {
  if (mac) return workMode ? '숨기기 ({tray} 아이콘을 누르면 다시 열려요)' : '숨기기 ({tray}의 몬스터볼을 누르면 다시 열려요)'
  return workMode ? '숨기기 (트레이 아이콘을 누르면 다시 열려요)' : '숨기기 (작업 표시줄 트레이의 몬스터볼을 누르면 다시 열려요)'
}

/**
 * The words the session UI shows only in work mode (Korean keys; en / ja in
 * src/locales/workMode.ts). None of them may name the game.
 */
export const WORK_MODE_UI_TEXT = [
  '컨텍스트',
  '지시하기…',
  '숨기기 (트레이 아이콘을 누르면 다시 열려요)',
  '숨기기 ({tray} 아이콘을 누르면 다시 열려요)',
] as const

/** The switch in 설정 › 앱 (settings may speak of the game: a passer-by does not open them) */
export const WORK_MODE_SETTING_TEXT = [
  '업무 모드',
  '포켓몬 그림과 이름, 도감·박스·기록·랭킹, 포획 알림을 숨겨서 평범한 세션 도구처럼 보여요. 게임은 그대로 계속돼요. 단축키 {key}',
  '업무 모드 켜고 끄기 ({key})',
] as const
