/**
 * The 원격 pill's clicks (src/chat/remote.ts): /rc sent as the composer sends a command; off picks the panel's
 * Disconnect row (the panel as 2.1.328 draws it, reconstructed), and leaves any other panel alone.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: string[] = []
let sendOk = true
vi.mock('../src/chat/send', () => ({
  sendDraft: async (draft: { text: string }) => { sent.push(draft.text); return sendOk ? { ok: true, command: true } : { ok: false, reason: 'prompt-busy', leftOnPrompt: true } },
}))

const { disconnectRow, reasonWords, turnOff, turnOn } = await import('../src/chat/remote')
const { parseDialog } = await import('../src/chat/dialog')

const PANEL = readFileSync(join(__dirname, 'fixtures', 'chat', 'screens', 'reconstructed-rc-panel.txt'), 'utf8')
const QUESTION = readFileSync(join(__dirname, 'fixtures', 'chat', 'screens', 'dialog-question.txt'), 'utf8')

/** The panel with its mark moved to row `at` (0: Disconnect this session) */
const panelAt = (at: number) => {
  const rows = ['Disconnect this session', 'Show QR code', 'Continue']
  return PANEL.split('\n').map(l => {
    const row = rows.findIndex(r => l.trim().replace(/^❯\s*/, '') === r)
    if (row < 0) return l
    return `${row === at ? ' ❯ ' : '   '}${rows[row]}`
  }).join('\n')
}

function deps(screens: () => string | null) {
  return {
    bridge: {} as never, readScreen: screens, now: () => 0, sleep: async () => {}, outbox: {} as never,
    newId: () => 'x', status: null, baseline: 0,
  }
}

beforeEach(() => { sent.length = 0; sendOk = true })

describe('the /remote-control panel', () => {
  it('its Disconnect row is found; a question is not that panel', () => {
    expect(disconnectRow(parseDialog(PANEL))).toBe(0)
    expect(disconnectRow(parseDialog(QUESTION))).toBeNull()
    expect(disconnectRow(null)).toBeNull()
  })
  it('the reasons in the user\'s words; another one as it was said', () => {
    expect(reasonWords('Session creation failed — see debug log')).toBe('시작할 때 연결하지 못했어요')
    expect(reasonWords("Couldn't reconnect to your Remote Control session.")).toBe('이어서 열 때 다시 연결하지 못했어요')
    expect(reasonWords('something new')).toBe('something new')
    expect(reasonWords(undefined)).toBeNull()
  })
})

describe('turning it on and off', () => {
  it('on: /rc alone (words after it would reach Claude as a prompt since Claude Code 2.1.347)', async () => {
    expect(await turnOn('t1', deps(() => null))).toEqual({ ok: true })
    expect(sent).toEqual(['/rc'])
  })
  it('on, refused (text on the prompt): said', async () => {
    sendOk = false
    const r = await turnOn('t1', deps(() => null))
    expect(r.ok).toBe(false)
  })
  it('off: /rc, then Enter on Disconnect (the mark on it already)', async () => {
    const keys: string[] = []
    const r = await turnOff('t1', deps(() => panelAt(0)), { key: async k => { keys.push(k); return true }, paste: async () => true })
    expect(r).toEqual({ ok: true })
    expect(sent).toEqual(['/rc'])
    expect(keys).toEqual(['enter'])
  })
  it('off with the mark on Continue: up twice, each move seen, then Enter', async () => {
    let at = 2
    const keys: string[] = []
    const r = await turnOff('t1', deps(() => panelAt(at)), { key: async k => { keys.push(k); if (k === 'up') at -= 1; return true }, paste: async () => true })
    expect(r).toEqual({ ok: true })
    expect(keys).toEqual(['up', 'up', 'enter'])
  })
  it('off, but no panel shows: nothing pressed, the user is told', async () => {
    const keys: string[] = []
    const r = await turnOff('t1', deps(() => QUESTION), { key: async k => { keys.push(k); return true }, paste: async () => true }, 300)
    expect(r).toEqual({ ok: false, why: 'panel' })
    expect(keys).toEqual([])
  })
})
