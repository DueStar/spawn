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
  // a spawn worktree (<repo>.worktrees/spawn-…, electron/worktree.cjs) goes as its repo's folder
  const alt = dir.replace(/^(.*)\.worktrees\/spawn-[^/]+/, '$1')
  let best: { len: number; id: string } | null = null
  for (const f of folders) {
    const p = normDir(f.path)
    if (!p || ![dir, alt].some(d => d === p || d.startsWith(`${p}/`))) continue
    if (!best || p.length > best.len) best = { len: p.length, id: f.accountId }
  }
  return best?.id ?? null
}

/** What continuing a session under another account reads again (no cache there): its context, rounded to thousands; null when unknown */
export function reloadCost(context: { input?: number; used?: number | null; size?: number | null } | undefined): number | null {
  if (!context) return null
  const tokens = context.input && context.input > 0 ? context.input
    : typeof context.used === 'number' && context.size ? (context.used * context.size) / 100 : 0
  return tokens > 0 ? Math.round(tokens / 1000) * 1000 : null
}


/** 설정 › 계정 › 연동된 앱 (electron/connections.cjs): a cell's state ('off' and 'configured' are Codex's, no health check) */
export type ConnectionState = 'connected' | 'auth' | 'failed' | 'pending' | 'unchecked' | 'unknown' | 'configured' | 'off'

export interface ConnectionsInfo {
  at: number
  /** One a Claude account ('main' first), then Codex when it is installed. ok: false — its list could not be read */
  columns: { id: string; label: string; tool: 'claude' | 'codex'; ok: boolean }[]
  /** One an app: claude.ai connectors, then plugins, then local servers; a cell a column (null: not there) */
  table: { name: string; kind: 'connector' | 'plugin' | 'local'; cells: (ConnectionState | null)[] }[]
}
