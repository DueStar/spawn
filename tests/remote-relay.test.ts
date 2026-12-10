/**
 * src/remoteRelay.ts — a phone's send run by the PC page: the session brought up, an empty prompt box waited for,
 * then the composer's own send (never typed over words on the prompt row, never past a dialog).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/chat/send', () => ({ sendDraft: vi.fn(async () => ({ ok: true, command: false })) }))
import { sendDraft } from '../src/chat/send'
import { relaySend, SHOW_WAIT_MS } from '../src/remoteRelay'

const screen = (name: string) => readFileSync(join(__dirname, 'fixtures', 'chat', 'screens', `${name}.txt`), 'utf8')

function deps(screens: (string | null)[]) {
  let t = 0
  let i = 0
  const shown: string[] = []
  return {
    shown,
    d: {
      show: (id: string) => { shown.push(id) },
      readScreen: () => screens[Math.min(i++, screens.length - 1)],
      sendDeps: () => ({} as any),
      sleep: async (ms: number) => { t += ms },
      now: () => t,
    },
  }
}

describe('relaySend', () => {
  it('shows the session, waits for the empty prompt box, then sends as the composer does', async () => {
    vi.mocked(sendDraft).mockClear()
    const { d, shown } = deps([null, screen('short'), screen('idle-empty')])
    expect(await relaySend({ id: 'T1', text: 'hello' }, d)).toEqual({ ok: true })
    expect(shown).toEqual(['T1'])
    expect(vi.mocked(sendDraft)).toHaveBeenCalledWith({ id: 'T1', text: 'hello', images: [] }, {})
  })
  it('words already on the prompt row: refused, nothing sent', async () => {
    vi.mocked(sendDraft).mockClear()
    expect(await relaySend({ id: 'T1', text: 'hi' }, deps([screen('typed')]).d)).toEqual({ ok: false, reason: 'prompt-busy' })
    expect(vi.mocked(sendDraft)).not.toHaveBeenCalled()
  })
  it('a dialog on the screen: refused as waiting', async () => {
    expect(await relaySend({ id: 'T1', text: 'hi' }, deps([screen('dialog-bash')]).d)).toEqual({ ok: false, reason: 'waiting' })
  })
  it('no readable prompt box within the wait: refused as screen', async () => {
    const { d } = deps([null])
    expect(await relaySend({ id: 'T1', text: 'hi' }, d)).toEqual({ ok: false, reason: 'screen' })
    expect(d.now()).toBeGreaterThanOrEqual(SHOW_WAIT_MS)
  })
  it('empty or too long text: invalid', async () => {
    expect(await relaySend({ id: 'T1', text: '   ' }, deps([screen('idle-empty')]).d)).toEqual({ ok: false, reason: 'invalid' })
    expect(await relaySend({ id: 'T1', text: 'x'.repeat(20_001) }, deps([screen('idle-empty')]).d)).toEqual({ ok: false, reason: 'invalid' })
  })
  it('the composer refusing: its reason', async () => {
    vi.mocked(sendDraft).mockResolvedValueOnce({ ok: false, reason: 'busy', leftOnPrompt: false } as any)
    expect(await relaySend({ id: 'T1', text: 'hi' }, deps([screen('idle-empty')]).d)).toEqual({ ok: false, reason: 'busy' })
  })
})
