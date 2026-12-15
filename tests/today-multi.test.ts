/**
 * 대시보드 (was 오늘 할 일) gathers from several accounts at once (설정 › 계정 › 모을 계정, more than one may be on):
 * each account its own run, the board shows them merged, each item says its account when there is more than one.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { runsOf, sectionView, shouldAutoRun, todayAccounts, type TodayResult } from '../src/today'

const require = createRequire(import.meta.url)
const { createSettingsStore } = require('../electron/settings.cjs')
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

const run = (account: string, mail: any[], state = 'connected'): any => ({ account, ok: true, sources: { calendar: 'absent', mail: state, slack: 'absent', issues: 'absent' }, data: { calendar: [], mail, slack: [], issues: [] } })

describe('several accounts', () => {
  it('the accounts asked: the list, else the one account of an older settings file; never empty', () => {
    expect(todayAccounts({ accounts: ['main', 'ab12cd34'], account: 'main' })).toEqual(['main', 'ab12cd34'])
    expect(todayAccounts({ account: 'ab12cd34' } as any)).toEqual(['ab12cd34'])
    expect(todayAccounts({ accounts: [], account: 'main' })).toEqual(['main'])
  })

  it('a saved result of one account (before 1.13.6) reads as one run', () => {
    const old: TodayResult = { ok: true, account: 'main', sources: run('main', []).sources, data: run('main', []).data }
    expect(runsOf(old).map(r => r.account)).toEqual(['main'])
    expect(runsOf({ ok: true, runs: [run('main', []), run('ab12cd34', [])] } as any).map(r => r.account)).toEqual(['main', 'ab12cd34'])
    expect(runsOf(null)).toEqual([])
  })

  it('a section merges every account\'s items, each with its account; the accounts that need signing in are named', () => {
    const r = { ok: true, runs: [run('main', [{ subject: 'A' }]), run('ab12cd34', [{ subject: 'B' }, { subject: 'C' }]), run('ffffffff', [], 'needs-auth')] } as any
    const v = sectionView(runsOf(r), 'mail')
    expect(v.items.map(i => [i.account, i.item.subject])).toEqual([['main', 'A'], ['ab12cd34', 'B'], ['ab12cd34', 'C']])
    expect(v.needsAuth).toEqual(['ffffffff'])
    expect(v.connected).toBe(true)
    expect(sectionView(runsOf(r), 'slack')).toEqual({ items: [], needsAuth: [], connected: false })
  })

  it('opening the board runs again when the accounts asked changed', () => {
    const last = { ok: true, date: '2026-12-15', model: 'sonnet', asked: ['main'], runs: [] } as any
    expect(shouldAutoRun({ on: true, running: false, today: '2026-12-15', last, accounts: ['main'], model: 'sonnet' })).toBe(false)
    expect(shouldAutoRun({ on: true, running: false, today: '2026-12-15', last, accounts: ['main', 'ab12cd34'], model: 'sonnet' })).toBe(true)
    // an older result (asked: one id)
    expect(shouldAutoRun({ on: true, running: false, today: '2026-12-15', last: { ...last, asked: 'main' }, accounts: ['main'], model: 'sonnet' })).toBe(false)
  })

  it('settings keep a list of accounts: ids only, each once, at most 6, never empty', () => {
    const dir = require('node:fs').mkdtempSync(join(require('node:os').tmpdir(), 'today-multi-'))
    const store = createSettingsStore(join(dir, 's.json'))
    expect(store.get().today.accounts).toEqual(['main'])
    expect(store.set({ today: { accounts: ['main', 'ab12cd34'] } }).today.accounts).toEqual(['main', 'ab12cd34'])
    expect(store.set({ today: { accounts: [] } }).today.accounts).toEqual(['main', 'ab12cd34'])
    expect(store.set({ today: { accounts: ['main', 'main'] } }).today.accounts).toEqual(['main', 'ab12cd34'])
    expect(store.set({ today: { accounts: ['../x'] } }).today.accounts).toEqual(['main', 'ab12cd34'])
    // a file from before the list: its one account
    const old = join(dir, 'old.json')
    require('node:fs').writeFileSync(old, JSON.stringify({ today: { on: true, account: 'ab12cd34' } }))
    expect(createSettingsStore(old).get().today.accounts).toEqual(['ab12cd34'])
  })

  it('main runs each account at once and keeps every run; the board is 대시보드, first in the bar', () => {
    const m = read('electron/main.cjs')
    expect(m).toMatch(/Promise\.all\(accounts\.map\(/)
    const w = read('src/Widget.tsx')
    const at = w.indexOf('w-view-switch w-view-tabs')
    const bar = w.slice(at, w.indexOf("setView('dex')", at))
    expect(bar.indexOf("setView('board')")).toBeGreaterThan(-1)
    expect(bar.indexOf("setView('board')")).toBeLessThan(bar.indexOf("setView('terminal')"))
    expect(read('src/components/TodayBoard.tsx')).toContain("t('대시보드')")
  })
})
