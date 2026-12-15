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
  asked?: string | string[]
  model?: string
  at?: number
  data?: Record<TodaySection, TodayItem[]>
  sources?: Record<TodaySection, SourceState> | null
  cost?: number | null
  /** 1.13.6: one run per account asked, in their order (an older result is one run: runsOf) */
  runs?: TodayRun[]
}

/** One account's run */
export interface TodayRun { account: string; ok: boolean; reason?: TodayResult['reason']; data?: Record<TodaySection, TodayItem[]>; sources?: Record<TodaySection, SourceState> | null; cost?: number | null }

/** The accounts 설정 asks for: the list, else an older file's one account; never empty */
export function todayAccounts(st: { accounts?: string[]; account?: string }): string[] {
  return st.accounts?.length ? st.accounts : [st.account || 'main']
}

/** A result's runs (an older result, of one account, is one run) */
export function runsOf(r: TodayResult | null | undefined): TodayRun[] {
  if (!r) return []
  if (Array.isArray(r.runs)) return r.runs
  return [{ account: r.account ?? 'main', ok: r.ok, reason: r.reason, data: r.data, sources: r.sources, cost: r.cost }]
}

/** A section over every run: the items (each with its account), the accounts that need signing in, whether any reads it */
export function sectionView(runs: TodayRun[], s: TodaySection): { items: { account: string; item: TodayItem }[]; needsAuth: string[]; connected: boolean } {
  const items = runs.flatMap(r => (r.ok && r.sources?.[s] === 'connected' ? (r.data?.[s] ?? []) : []).map(item => ({ account: r.account, item })))
  return { items, needsAuth: runs.filter(r => r.sources?.[s] === 'needs-auth').map(r => r.account), connected: runs.some(r => r.sources?.[s] === 'connected') }
}

/**
 * Whether opening the view runs by itself: the setting is on, nothing runs, and the last result is not today's
 * (or was made for another account or model). A failed run of today waits for 새로고침 (no retry loop).
 */
export function shouldAutoRun(o: { on: boolean; running: boolean; today: string; last: TodayResult | null; accounts: string[]; model: string }): boolean {
  if (!o.on || o.running) return false
  const l = o.last
  if (!l || l.date !== o.today) return true
  const asked = Array.isArray(l.asked) ? l.asked : [l.asked ?? l.account ?? 'main']
  return asked.join(',') !== o.accounts.join(',') || l.model !== o.model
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
