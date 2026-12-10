/**
 * electron/remoteTailscale.cjs — tailscale serve on its own https port for 폰에서 쓰기: only :8443 is ever set or taken
 * off (another serve, e.g. the root proxied elsewhere, is never touched); fixed arguments, no shell.
 */
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createTailscale, parseStatus, servesUs } = require('../electron/remoteTailscale.cjs')

const NAME = 'pc.tail0.ts.net'
const STATUS = JSON.stringify({ BackendState: 'Running', Self: { DNSName: `${NAME}.` }, CertDomains: [NAME] })
const SERVE_OTHER = JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:4300' } } } } })
const SERVE_US = JSON.stringify({ TCP: { 443: { HTTPS: true }, 8443: { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:4300' } } }, [`${NAME}:8443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:47613' } } } } })

describe('remoteTailscale', () => {
  it('parseStatus: the name without its dot, whether https works for it', () => {
    expect(parseStatus(STATUS)).toEqual({ running: true, name: NAME, https: true })
    expect(parseStatus('not json')).toBeNull()
  })
  it('servesUs: only :8443 to our port counts; the root proxied elsewhere does not', () => {
    expect(servesUs(SERVE_OTHER, NAME, 47613)).toBe(false)
    expect(servesUs(SERVE_US, NAME, 47613)).toBe(true)
    expect(servesUs(SERVE_US, NAME, 47614)).toBe(false)
  })
  it('state: not installed, not running, or the url and whether it is served', async () => {
    expect(await createTailscale({ cli: null }).state(47613)).toEqual({ installed: false })
    const run = vi.fn(async (_c: string, a: string[]) => ({ ok: true, out: a[0] === 'status' ? STATUS : SERVE_US, err: '' }))
    expect(await createTailscale({ cli: 'ts', run }).state(47613)).toEqual({ installed: true, running: true, https: true, served: true, url: `https://${NAME}:8443` })
    const down = vi.fn(async () => ({ ok: true, out: JSON.stringify({ BackendState: 'Stopped', Self: {} }), err: '' }))
    expect(await createTailscale({ cli: 'ts', run: down }).state(47613)).toEqual({ installed: true, running: false })
  })
  it('open and close touch :8443 only, with fixed arguments', async () => {
    const run = vi.fn(async () => ({ ok: true, out: '', err: '' }))
    const ts = createTailscale({ cli: 'ts', run })
    expect(await ts.open(47613)).toEqual({ ok: true })
    expect(await ts.close()).toEqual({ ok: true })
    expect(run.mock.calls).toEqual([
      ['ts', ['serve', '--bg', '--https=8443', 'http://127.0.0.1:47613']],
      ['ts', ['serve', '--https=8443', 'off']],
    ])
    expect(await ts.open('47613; rm' as any)).toEqual({ ok: false, reason: 'cli' })
  })
})
