/**
 * The page's view of the Claude accounts (electron/accounts.cjs through the bridge): the list with each extra account's
 * login state, the default for a new session, the folder rules. `useAccounts` reads it once and again on a change the
 * page made, or when main says the list changed. `multi`: at least one extra account — every account UI is hidden without.
 */
import { useEffect, useState } from 'react'
import { bridge } from './desktop'

export interface AccountsInfo {
  main: { label: string }
  extra: { id: string; label: string; loggedIn: boolean | null }[]
  defaultId: string
  folders: { path: string; accountId: string }[]
  /** folders whose "always this account?" was answered no */
  declinedFolders?: string[]
  /** accounts can be added here (not on a Mac yet) */
  canAdd: boolean
}

export type AccountAction =
  | { kind: 'add'; label: string }
  | { kind: 'login' | 'logout' | 'remove' | 'default'; id: string }
  | { kind: 'rename'; id: string; label: string }
  | { kind: 'folders'; folders: { path: string; accountId: string }[] }
  | { kind: 'decline'; path: string }

let current: AccountsInfo | null = null
const listeners = new Set<(a: AccountsInfo | null) => void>()

export async function refreshAccounts(): Promise<AccountsInfo | null> {
  try { current = (await bridge?.accounts?.list()) ?? null } catch { current = null }
  for (const l of listeners) l(current)
  return current
}

export async function accountAct(a: AccountAction): Promise<{ ok: boolean; reason?: string; id?: string }> {
  let r: { ok: boolean; reason?: string; id?: string } = { ok: false, reason: 'off' }
  try { r = (await bridge?.accounts?.act(a)) ?? r } catch { /* r stays */ }
  // an account added, or 다시 로그인: the widget opens its login tab in the terminal view (Widget.tsx spawn:account-login)
  if (r.ok && r.id && (a.kind === 'add' || a.kind === 'login')) window.dispatchEvent(new CustomEvent('spawn:account-login', { detail: r.id }))
  void refreshAccounts()
  return r
}

/** The name shown for an account id ('main': its label or 기본 계정) */
export function accountLabel(info: AccountsInfo | null, id: string | undefined, mainFallback: string): string {
  if (!id || id === 'main') return info?.main.label || mainFallback
  return info?.extra.find(a => a.id === id)?.label || id
}

export function useAccounts(): { accounts: AccountsInfo | null; multi: boolean } {
  const [accounts, setAccounts] = useState<AccountsInfo | null>(current)
  useEffect(() => {
    listeners.add(setAccounts)
    if (!current) void refreshAccounts()
    const off = bridge?.accounts?.onChange?.(() => { void refreshAccounts() })
    return () => { listeners.delete(setAccounts); off?.() }
  }, [])
  return { accounts, multi: !!accounts && accounts.extra.length > 0 }
}

/** An account's last limits: its own (the server keeps them per account); main falls back to the single list older servers send */
export function limitsFor(m: { limits?: import('./meters').SavedLimits; limitsByAccount?: Record<string, import('./meters').SavedLimits> }, accountId: string | undefined): import('./meters').SavedLimits | undefined {
  const id = accountId || 'main'
  return m.limitsByAccount?.[id] ?? (id === 'main' ? m.limits : undefined)
}

/** A folder as compared: one kind of slash, no trailing one, lower case (Windows and macOS folders ignore case) */
const normDir = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()

/** The account a folder goes to by the rules (the longest rule holding it), or null (electron/accounts.cjs resolveAccount) */
export function ruleFor(folders: { path: string; accountId: string }[], cwd: string): string | null {
  const dir = normDir(cwd)
  let best: { len: number; id: string } | null = null
  for (const f of folders) {
    const p = normDir(f.path)
    if (!p || (dir !== p && !dir.startsWith(`${p}/`))) continue
    if (!best || p.length > best.len) best = { len: p.length, id: f.accountId }
  }
  return best?.id ?? null
}

/**
 * After a session is sent out from a picked folder with a picked account: offer "this folder always goes to this account"
 * once — not when the rules already send it there, nor for a folder the user said no to, nor for the main account when
 * no rule says otherwise (that is what happens anyway).
 */
export function folderOffer(info: AccountsInfo | null, cwd: string | undefined, picked: string | undefined): { path: string; accountId: string } | null {
  if (!info || !cwd || !picked) return null
  if ((info.declinedFolders ?? []).some(d => normDir(d) === normDir(cwd))) return null
  const now = ruleFor(info.folders, cwd) ?? (info.defaultId || 'main')
  if (now === picked) return null
  return { path: cwd, accountId: picked }
}

/** What continuing a session under another account reads again (no cache there): its context, rounded to thousands; null when unknown */
export function reloadCost(context: { input?: number; used?: number | null; size?: number | null } | undefined): number | null {
  if (!context) return null
  const tokens = context.input && context.input > 0 ? context.input
    : typeof context.used === 'number' && context.size ? (context.used * context.size) / 100 : 0
  return tokens > 0 ? Math.round(tokens / 1000) * 1000 : null
}

/** The account to suggest when the session's own is nearly out (5 hours at 95% or more) and another has room (under 80%) */
export function switchSuggestion(limits: Record<string, { fiveHour?: number }> | undefined, current: string | undefined, known: string[]): string | null {
  const cur = current || 'main'
  const five = limits?.[cur]?.fiveHour
  if (typeof five !== 'number' || five < 95) return null
  let best: { id: string; v: number } | null = null
  for (const id of known) {
    if (id === cur) continue
    const v = limits?.[id]?.fiveHour
    if (typeof v !== 'number' || v >= 80) continue
    if (!best || v < best.v) best = { id, v }
  }
  return best?.id ?? null
}
