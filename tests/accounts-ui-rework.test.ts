/**
 * The accounts UI after the user's first try (1.11.0 candidate): the usage card keeps its old rows (5 hours, weekly,
 * with the reset times) for each account in turn, the account's name a quiet vertical badge beside its two rows (no
 * height added); no "continue here" link nor "has room" hint on the card; the switch is an icon beside the selected
 * session's close button, asking in the app (never window.confirm, after which Electron leaves inputs unfocusable);
 * the launcher has no account picker (설정 › 계정 decides); renaming and removing an account ask in the app too.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/i18n', async (orig) => ({
  ...(await orig<typeof import('../src/i18n')>()),
  t: (k: string, v?: Record<string, unknown>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)),
}))

const ROOT = join(__dirname, '..')
const src = (...p: string[]) => readFileSync(join(ROOT, 'src', ...p), 'utf8')
const info = { main: { label: '회사' }, extra: [{ id: 'a1b2c3d4', label: '개인', loggedIn: true }], defaultId: 'main', folders: [], canAdd: true }

describe('the usage card with several accounts', async () => {
  const { AccountLimits } = await import('../src/components/AccountLimits')
  const now = 1_000_000_000_000
  const meters = { limitsByAccount: {
    main: { fiveHour: 42, fiveHourResetsAt: now / 1000 + 3600, sevenDay: 12, sevenDayResetsAt: now / 1000 + 86400 * 2, at: 1 },
    a1b2c3d4: { fiveHour: 3, sevenDay: 1, at: 1 },
  } }
  const h = renderToStaticMarkup(React.createElement(AccountLimits, { info, meters: meters as any, now }))
  it('the old rows for each account in turn: 5 hours and weekly, with the reset', () => {
    expect((h.match(/class="sp-usage__row[ "]/g) ?? []).length).toBe(4) // (plan 5c: spawn-ui UsageRow)
    expect(h.indexOf('회사')).toBeLessThan(h.indexOf('개인'))
    expect(h).toContain('↻')
  })
  it('a hairline group per account; its name is there (shown on hover only), no badge column', () => {
    expect((h.match(/<section class="sp-usage sp-usage--accounts w-card w-limits w-limits-accts w-acct"/g) ?? []).length).toBe(2)
    expect((h.match(/class="w-acct-name"/g) ?? []).length).toBe(2)
    expect(h).not.toContain('w-acct-badge')
  })
  it('no switching on the card', () => {
    expect(h).not.toContain('이 세션을 여기서 이어서')
    expect(h).not.toContain('여유가 있어요')
  })
})

describe('the account chip beside the session name', async () => {
  const { AccountSwitch, AccountSwitchMenu } = await import('../src/components/AccountSwitch')
  const accounts = [{ id: 'main', label: '회사' }, { id: 'a1b2c3d4', label: '개인' }]
  it('a session not selected: only the name; the selected one: a button', () => {
    const quiet = renderToStaticMarkup(React.createElement(AccountSwitch, { accounts, current: 'a1b2c3d4', cost: null, busy: false }))
    expect(quiet).toContain('개인')
    expect(quiet).not.toContain('<button')
    const btn = renderToStaticMarkup(React.createElement(AccountSwitch, { accounts, current: 'a1b2c3d4', cost: null, busy: false, onSwitch() {} }))
    expect(btn).toMatch(/<button[^>]*aria-haspopup="menu"/)
  })
  it('lists the accounts, the current one marked and not pickable', () => {
    const h = renderToStaticMarkup(React.createElement(AccountSwitchMenu, { accounts, current: 'main', picked: null, cost: null, onPick() {}, onConfirm() {}, onCancel() {} }))
    expect(h).toContain('회사')
    expect(h).toContain('개인')
    expect((h.match(/aria-current="true"/g) ?? []).length).toBe(1)
  })
  it('a picked account asks in the app, with what it costs', () => {
    const h = renderToStaticMarkup(React.createElement(AccountSwitchMenu, { accounts, current: 'main', picked: 'a1b2c3d4', cost: 40_000, onPick() {}, onConfirm() {}, onCancel() {} }))
    expect(h).toContain('40,000')
    expect(h).toContain('이어서 열기')
    expect(h).toContain('취소')
  })
})

describe('the widget and settings', () => {
  const w = src('Widget.tsx')
  const s = src('components', 'AccountsSection.tsx')
  it('never a native dialog for accounts (Electron leaves inputs dead after one; prompt does nothing)', () => {
    expect(w).not.toMatch(/window\.confirm\(ask\)/)
    expect(s).not.toMatch(/window\.(confirm|prompt)\(/)
  })
  it('no account picker in the launcher, no folder offer from it', () => {
    expect(w).not.toContain('w-launch-acct')
    expect(w).not.toContain('launchAccount')
  })
  it('every session header names its account just before the ×, its switch mark on hover; only the selected one switches; the pane shows it is switching', async () => {
    const { SessionHeader } = await import('../src/components/SessionHeader')
    const h = renderToStaticMarkup(React.createElement(SessionHeader, { parts: { picture: 'glyph', name: 'n', branch: null, project: '' }, sprite: '', renaming: false, onRenameStart() {}, onRenameCommit() {}, onRenameCancel() {}, closing: false, onClose() {}, onCloseCancel() {}, account: React.createElement('i', { className: 'acct' }) } as any))
    expect(h).toMatch(/<i class="acct"><\/i><button type="button" class="sp-session-header__close"/)
    // (plan 5c: spawn-ui SessionHeader puts the account just before its ×)
    expect(src('components', 'SessionHeader.tsx')).toMatch(/account=\{account\}\s*closing=\{closing\}/)
    expect(src('styles', 'widget-expanded.css')).toMatch(/\.w-acsw-btn > svg \{[^}]*width: 0; opacity: 0/)
    expect(w).toMatch(/onSwitch=\{on \?/)
    expect(w).toContain('w-switching')
  })
  it("with several accounts Codex's limits still show, in a section after the accounts", () => {
    expect(w).toMatch(/<AccountLimits [^>]*\/>\s*\{\/\*[^*]*\*\/\}\s*\{codexRows\.length > 0 && <UsageBars as="section"/) // (plan 5c: spawn-ui UsageBars)
  })
})
