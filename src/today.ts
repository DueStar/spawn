/**
 * 오늘 할 일 (electron/today.cjs): the shape of a run's result and the page's small decisions about it.
 */

export type TodaySection = 'calendar' | 'mail' | 'slack' | 'issues'
export type SourceState = 'connected' | 'needs-auth' | 'absent'
export const TODAY_SECTIONS: readonly TodaySection[] = ['calendar', 'mail', 'slack', 'issues']

export interface TodayItem { time?: string; title?: string; where?: string; from?: string; subject?: string; why?: string; channel?: string; text?: string; key?: string; status?: string; link?: string }

export interface TodayResult {
  ok: boolean
  /** off (the setting), init (Claude Code did not start), none (no usable app: no model call), fill, timeout */
  reason?: 'off' | 'init' | 'none' | 'fill' | 'timeout'
  date?: string
  account?: string
  /** the account 설정 asked for (account is the one used: main when that one is gone) */
  asked?: string
  model?: string
  at?: number
  data?: Record<TodaySection, TodayItem[]>
  sources?: Record<TodaySection, SourceState> | null
  cost?: number | null
}

/**
 * Whether opening the view runs by itself: the setting is on, nothing runs, and the last result is not today's
 * (or was made for another account or model). A failed run of today waits for 새로고침 (no retry loop).
 */
export function shouldAutoRun(o: { on: boolean; running: boolean; today: string; last: TodayResult | null; account: string; model: string }): boolean {
  if (!o.on || o.running) return false
  const l = o.last
  if (!l || l.date !== o.today) return true
  return (l.asked ?? l.account) !== o.account || l.model !== o.model
}

/** One item's lines: the main text and a quiet line under it */
export function itemLines(section: TodaySection, i: TodayItem): { lead?: string; main: string; sub?: string } {
  switch (section) {
    case 'calendar': return { lead: i.time, main: i.title ?? '', sub: i.where }
    case 'mail': return { main: i.subject ?? '', sub: [i.from, i.why].filter(Boolean).join(' · ') || undefined }
    case 'slack': return { main: i.text ?? '', sub: [i.channel, i.from].filter(Boolean).join(' · ') || undefined }
    case 'issues': return { lead: i.key, main: i.title ?? '', sub: i.status }
  }
}
