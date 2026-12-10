/**
 * electron/remoteServer.cjs — phone access over loopback: the Host allowlist, pairing
 * (codes, tries, the global cap), bearer auth, the page and its assets, body rules,
 * and the event stream (pings, unwatch on close, revoke ends it).
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createRemoteServer } = require('../electron/remoteServer.cjs')
const { createDeviceStore } = require('../electron/remoteDevices.cjs')

const root = mkdtempSync(join(tmpdir(), 'remote-server-'))
const pageDir = join(root, 'dist')
mkdirSync(join(pageDir, 'assets', 'sub'), { recursive: true })
writeFileSync(join(pageDir, 'remote.html'), '<!doctype html><title>spawn</title>')
writeFileSync(join(pageDir, 'assets', 'app.js'), 'console.log(1)')
writeFileSync(join(pageDir, 'assets', 'sub', 'x.css'), 'a{}')
writeFileSync(join(pageDir, 'assets', 'notes.txt'), 'plain')
writeFileSync(join(root, 'secret.json'), '{"secret":1}')

type Res = { status: number; headers: http.IncomingHttpHeaders; text: string; json: any }

function call(port: number, { method = 'GET', path = '/', headers = {}, body }: { method?: string; path?: string; headers?: Record<string, string | number>; body?: string | Buffer } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: any = null
        try { json = JSON.parse(text) } catch { /* not json */ }
        resolve({ status: res.statusCode!, headers: res.headers, text, json })
      })
    })
    r.on('error', reject)
    if (body !== undefined) r.write(body)
    r.end()
  })
}

const post = (port: number, path: string, obj: unknown, headers: Record<string, string> = {}) =>
  call(port, { method: 'POST', path, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(obj) })

/** An open event stream: the text so far, a wait for some text, and close. */
function openStream(port: number, path: string, token: string) {
  return new Promise<{ status: number; text: () => string; ended: Promise<void>; waitFor: (s: string) => Promise<void>; close: () => void }>((resolve, reject) => {
    let text = ''
    const r = http.request({ host: '127.0.0.1', port, path, headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${token}` } }, (res) => {
      let endedResolve: () => void
      const ended = new Promise<void>(ok => { endedResolve = ok })
      res.on('data', c => { text += c.toString('utf8') })
      res.on('end', () => endedResolve())
      res.on('close', () => endedResolve())
      const waitFor = (s: string) => new Promise<void>((ok, bad) => {
        const started = Date.now()
        const tick = () => {
          if (text.includes(s)) return ok()
          if (Date.now() - started > 3000) return bad(new Error(`no "${s}" in: ${text}`))
          setTimeout(tick, 10)
        }
        tick()
      })
      resolve({ status: res.statusCode!, text: () => text, ended, waitFor, close: () => r.destroy() })
    })
    r.on('error', () => { /* destroyed on purpose */ })
    r.on('error', reject)
    r.end()
  })
}

const until = async (fn: () => boolean) => {
  const started = Date.now()
  while (!fn()) {
    if (Date.now() - started > 3000) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 10))
  }
}

let open: { close: () => Promise<void> }[] = []
afterEach(async () => {
  for (const s of open) await s.close()
  open = []
})

async function start(opts: Record<string, unknown> = {}) {
  let t = 1_000_000
  const clock = { now: () => t, set: (v: number) => { t = v }, add: (d: number) => { t += d } }
  const devices = createDeviceStore({ file: join(mkdtempSync(join(tmpdir(), 'remote-dev-')), 'd.json') })
  const calls: any[] = []
  const watchers: any[] = []
  const lines: string[] = []
  const api = {
    sessions: async () => ({ ok: true, sessions: [{ id: 's1' }] }),
    send: async (a: any) => { calls.push(['send', a]); return { ok: true } },
    answer: async (a: any) => { calls.push(['answer', a]); return { ok: true } },
    interrupt: async (a: any) => { calls.push(['interrupt', a]); if (a.id === 'boom') throw new Error('x'); return { ok: true } },
    watch: (w: any) => {
      const entry = { ...w, unwatched: false }
      watchers.push(entry)
      w.emit('update', { id: w.id, ops: [], rev: 1 })
      return () => { entry.unwatched = true }
    },
  }
  const server = createRemoteServer({ port: 0, devices, pageDir, api, log: (l: string) => lines.push(l), now: clock.now, ...opts })
  const got = await server.listen()
  expect(got.ok).toBe(true)
  open.push(server)
  const pairDevice = async (name = 'phone') => {
    const { code } = server.newCode()
    const res = await post(got.port, '/api/pair', { code, name })
    expect(res.status).toBe(200)
    return res.json as { token: string; device: { id: string; name: string } }
  }
  return { server, port: got.port as number, devices, calls, watchers, lines, clock, pairDevice }
}

describe('binding and Host', () => {
  it('listens on 127.0.0.1 only and returns the real port', async () => {
    const { port } = await start()
    expect(port).toBeGreaterThan(0)
    const res = await call(port)
    expect(res.status).toBe(200)
    // the same port on another address is not served (::1 may be absent; any failure is fine)
    const other = await new Promise<string>((resolve) => {
      const r = http.request({ host: '::1', port, path: '/', headers: { Host: `localhost:${port}` } }, () => resolve('served'))
      r.on('error', () => resolve('refused'))
      r.end()
    })
    expect(other).toBe('refused')
  })

  it('reports a port in use', async () => {
    const { port } = await start()
    const again = createRemoteServer({ port, devices: createDeviceStore({ file: join(root, 'x.json') }), pageDir, api: {} })
    expect(await again.listen()).toEqual({ ok: false, reason: 'EADDRINUSE' })
  })

  it('allows 127.0.0.1 / localhost on our port and *.ts.net; else 421 with no body', async () => {
    const { port } = await start()
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`, 'pc.tail1234.ts.net', 'pc.tail1234.ts.net:443']) {
      expect((await call(port, { headers: { Host: host } })).status, host).toBe(200)
    }
    for (const host of ['evil.com', `evil.com:${port}`, `127.0.0.1:${port + 1}`, 'localhost', 'ts.net', 'pc.ts.net.evil.com', `192.168.0.2:${port}`]) {
      const res = await call(port, { headers: { Host: host } })
      expect(res.status, host).toBe(421)
      expect(res.text).toBe('')
    }
  })

  it('sets the security headers', async () => {
    const { port } = await start()
    const page = await call(port)
    expect(page.headers['x-content-type-options']).toBe('nosniff')
    expect(page.headers['referrer-policy']).toBe('no-referrer')
    expect(page.headers['content-security-policy']).toBe("default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
    const apiRes = await call(port, { path: '/api/sessions' })
    expect(apiRes.headers['cache-control']).toBe('no-store')
    expect(apiRes.headers['x-content-type-options']).toBe('nosniff')
  })
})

describe('the page and assets', () => {
  it('serves remote.html and assets with their types', async () => {
    const { port } = await start()
    const page = await call(port)
    expect(page.headers['content-type']).toMatch(/^text\/html/)
    expect(page.text).toContain('<title>spawn</title>')
    const js = await call(port, { path: '/assets/app.js' })
    expect(js.status).toBe(200)
    expect(js.headers['content-type']).toMatch(/^text\/javascript/)
    const css = await call(port, { path: '/assets/sub/x.css' })
    expect(css.headers['content-type']).toMatch(/^text\/css/)
    expect((await call(port, { path: '/assets/nope.js' })).status).toBe(404)
    expect((await call(port, { path: '/assets/notes.txt' })).status).toBe(404)
    expect((await call(port, { path: '/other' })).status).toBe(404)
  })

  it('rejects traversal in every spelling', async () => {
    const { port } = await start()
    for (const p of [
      '/assets/../remote.html', '/assets/../../secret.json', '/assets/%2e%2e/%2e%2e/secret.json', '/assets/..%2f..%2fsecret.json',
      '/assets/..%5c..%5csecret.json', '/assets/sub\\..\\app.js', '/assets//etc/passwd', '/assets/%2Fetc%2Fpasswd',
      '/assets/C:%5Cwindows%5Cwin.ini', '/assets/%252e%252e/secret.json', '/assets/%E0%A4%A', '/assets/app.js%00.png',
    ]) {
      const res = await call(port, { path: p })
      expect(res.status, p).toBe(404)
      expect(res.text, p).not.toContain('secret')
    }
  })
})

describe('auth and body rules', () => {
  it('401 without a valid bearer token', async () => {
    const { port } = await start()
    for (const headers of [{}, { Authorization: 'Bearer nope' }, { Authorization: 'Basic abc' }]) {
      const res = await call(port, { path: '/api/sessions', headers })
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ ok: false, reason: 'auth' })
    }
    expect((await post(port, '/api/send', { id: 'a', text: 'b' })).status).toBe(401)
  })

  it('a paired token reaches the api', async () => {
    const { port, pairDevice } = await start()
    const { token } = await pairDevice()
    const res = await call(port, { path: '/api/sessions', headers: { Authorization: `Bearer ${token}` } })
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ ok: true, sessions: [{ id: 's1' }] })
  })

  it('needs JSON, at most 64 KB, an object', async () => {
    const { port, pairDevice } = await start()
    const { token } = await pairDevice()
    const auth = { Authorization: `Bearer ${token}` }
    const plain = await call(port, { method: 'POST', path: '/api/send', headers: { ...auth, 'Content-Type': 'text/plain' }, body: '{}' })
    expect(plain.status).toBe(415)
    const big = JSON.stringify({ id: 'a', text: 'x'.repeat(70 * 1024) })
    expect((await post(port, '/api/send', JSON.parse(big), auth)).status).toBe(413)
    // a body longer than it says (chunked, no length) is cut off too
    const chunked = await call(port, { method: 'POST', path: '/api/send', headers: { ...auth, 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' }, body: big })
    expect(chunked.status).toBe(413)
    const arr = await call(port, { method: 'POST', path: '/api/send', headers: { ...auth, 'Content-Type': 'application/json' }, body: '[1]' })
    expect(arr.json).toEqual({ ok: false, reason: 'json' })
    const bad = await call(port, { method: 'POST', path: '/api/send', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{oops' })
    expect(bad.status).toBe(400)
  })

  it('403 when the Origin is not the Host', async () => {
    const { port, pairDevice, calls } = await start()
    const { token } = await pairDevice()
    const auth = { Authorization: `Bearer ${token}` }
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Origin: 'https://evil.com' })).status).toBe(403)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Origin: `http://127.0.0.1:${port + 1}` })).status).toBe(403)
    expect((await post(port, '/api/pair', { code: '000000' }, { Origin: 'null' })).status).toBe(403)
    expect(calls).toHaveLength(0)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Origin: `http://127.0.0.1:${port}` })).status).toBe(200)
    const ts = await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Host: 'pc.x.ts.net', Origin: 'https://pc.x.ts.net' })
    expect(ts.status).toBe(200)
    // (tailscale serve on its own https port may pass the Host without that port: the same name counts, https only)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Host: 'pc.x.ts.net', Origin: 'https://pc.x.ts.net:8443' })).status).toBe(200)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Host: 'pc.x.ts.net:8443', Origin: 'https://pc.x.ts.net' })).status).toBe(200)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Host: 'pc.x.ts.net', Origin: 'https://other.x.ts.net:8443' })).status).toBe(403)
    expect((await post(port, '/api/send', { id: 'a', text: 'b' }, { ...auth, Host: 'pc.x.ts.net', Origin: 'http://pc.x.ts.net:8443' })).status).toBe(403)
  })

  it('unknown api routes are 404 JSON', async () => {
    const { port } = await start()
    const res = await call(port, { path: '/api/nope' })
    expect(res.status).toBe(404)
    expect(res.json).toEqual({ ok: false, reason: 'missing' })
    expect((await call(port, { path: '/api/send' })).status).toBe(404)
  })
})

describe('pairing', () => {
  it('a right code gives a token and a device, once', async () => {
    const { server, port, devices } = await start()
    const { code, expiresAt } = server.newCode()
    expect(code).toMatch(/^\d{6}$/)
    expect(expiresAt).toBe(1_000_000 + 5 * 60 * 1000)
    const res = await post(port, '/api/pair', { code, name: 'My phone' })
    expect(res.status).toBe(200)
    expect(res.json).toMatchObject({ ok: true, token: expect.any(String), device: { id: expect.any(String), name: 'My phone' } })
    expect(devices.check(res.json.token)).toMatchObject({ name: 'My phone' })
    const again = await post(port, '/api/pair', { code, name: 'x' })
    expect(again.status).toBe(403)
    expect(again.json).toEqual({ ok: false, reason: 'code' })
  })

  it('a wrong code fails; a new code replaces the old', async () => {
    const { server, port } = await start()
    const first = server.newCode().code
    const wrong = first === '000000' ? '000001' : '000000'
    expect((await post(port, '/api/pair', { code: wrong })).status).toBe(403)
    expect((await post(port, '/api/pair', { code: 123 })).status).toBe(403)
    expect((await post(port, '/api/pair', {})).status).toBe(403)
    let second = server.newCode().code
    while (second === first) second = server.newCode().code
    expect((await post(port, '/api/pair', { code: first })).status).toBe(403)
    expect((await post(port, '/api/pair', { code: second })).status).toBe(200)
  })

  it('a code is void after 5 minutes', async () => {
    const { server, port, clock } = await start()
    const { code } = server.newCode()
    clock.add(5 * 60 * 1000)
    expect((await post(port, '/api/pair', { code })).status).toBe(403)
  })

  it('5 wrong tries void the code', async () => {
    const { server, port } = await start()
    const { code } = server.newCode()
    const wrong = code === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) expect((await post(port, '/api/pair', { code: wrong })).status).toBe(403)
    expect((await post(port, '/api/pair', { code })).status).toBe(403)
    // a fresh code works again
    expect((await post(port, '/api/pair', { code: server.newCode().code })).status).toBe(200)
  })

  it('20 failures in 10 minutes is 429 for everyone, then it clears', async () => {
    const { server, port, clock } = await start()
    for (let i = 0; i < 20; i++) {
      expect((await post(port, '/api/pair', { code: 'nope' })).status).toBe(403)
      clock.add(1000)
    }
    const { code } = server.newCode()
    const busy = await post(port, '/api/pair', { code })
    expect(busy.status).toBe(429)
    expect(busy.json).toEqual({ ok: false, reason: 'busy' })
    clock.add(10 * 60 * 1000)
    expect((await post(port, '/api/pair', { code: server.newCode().code })).status).toBe(200)
  })

  it('never logs codes, tokens or queries', async () => {
    const { server, port, lines, pairDevice } = await start()
    const { token } = await pairDevice()
    const { code } = server.newCode()
    await post(port, '/api/pair', { code: 'x' + code })
    await call(port, { path: '/api/sessions?secret=abc', headers: { Authorization: `Bearer ${token}` } })
    await until(() => lines.length >= 3)
    const all = lines.join('\n')
    expect(all).not.toContain(token)
    expect(all).not.toContain(code)
    expect(all).not.toContain('secret')
    expect(lines).toContain('GET /api/sessions 200')
    expect(lines).toContain('POST /api/pair 403')
  })
})

describe('send, answer, interrupt', () => {
  it('validates send and passes the device', async () => {
    const { port, pairDevice, calls } = await start()
    const { token, device } = await pairDevice()
    const auth = { Authorization: `Bearer ${token}` }
    for (const body of [{ text: 'hi' }, { id: 5, text: 'hi' }, { id: 'x'.repeat(101), text: 'hi' }, { id: 'a' }, { id: 'a', text: '' }, { id: 'a', text: 'x'.repeat(20001) }, { id: 'a', text: 7 }]) {
      expect((await post(port, '/api/send', body, auth)).status, JSON.stringify(body).slice(0, 40)).toBe(400)
    }
    expect(calls).toHaveLength(0)
    const ok = await post(port, '/api/send', { id: 'term-1', text: 'x'.repeat(20000), extra: 1 }, auth)
    expect(ok.json).toEqual({ ok: true })
    expect(calls[0][0]).toBe('send')
    expect(calls[0][1]).toEqual({ id: 'term-1', text: 'x'.repeat(20000), device: expect.objectContaining({ id: device.id }) })
  })

  it('answer needs id and holdId; interrupt errors are 500', async () => {
    const { port, pairDevice, calls } = await start()
    const { token, device } = await pairDevice()
    const auth = { Authorization: `Bearer ${token}` }
    expect((await post(port, '/api/answer', { id: 'a' }, auth)).status).toBe(400)
    const ok = await post(port, '/api/answer', { id: 'a', holdId: 'h', choice: 'allow', device: 'spoof' }, auth)
    expect(ok.status).toBe(200)
    expect(calls[0][1]).toMatchObject({ id: 'a', holdId: 'h', choice: 'allow', device: { id: device.id } })
    expect((await post(port, '/api/interrupt', { id: 'a' }, auth)).json).toEqual({ ok: true })
    const boom = await post(port, '/api/interrupt', { id: 'boom' }, auth)
    expect(boom.status).toBe(500)
    expect(boom.json).toEqual({ ok: false, reason: 'error' })
  })
})

describe('the event stream', () => {
  it('needs auth and an id', async () => {
    const { port, pairDevice } = await start()
    expect((await call(port, { path: '/api/stream?id=a' })).status).toBe(401)
    const { token } = await pairDevice()
    expect((await call(port, { path: '/api/stream', headers: { Authorization: `Bearer ${token}` } })).status).toBe(400)
  })

  it('writes events and pings, and unwatches when the phone goes', async () => {
    const { port, pairDevice, watchers } = await start({ pingMs: 30 })
    const { token, device } = await pairDevice()
    const s = await openStream(port, '/api/stream?id=term-1', token)
    expect(s.status).toBe(200)
    await s.waitFor('event: update\ndata: {"id":"term-1","ops":[],"rev":1}\n\n')
    expect(watchers[0]).toMatchObject({ id: 'term-1', device: { id: device.id } })
    watchers[0].emit('update', { id: 'term-1', ops: [{ op: 'x' }], rev: 2 })
    await s.waitFor('"rev":2')
    await s.waitFor('event: ping\n')
    s.close()
    await until(() => watchers[0].unwatched)
  })

  it('end() from the watcher closes the stream', async () => {
    const { port, pairDevice, watchers } = await start()
    const { token } = await pairDevice()
    const s = await openStream(port, '/api/stream?id=a', token)
    await s.waitFor('event: update')
    watchers[0].end()
    await s.ended
    expect(watchers[0].unwatched).toBe(true)
  })

  it('revoking a device ends its streams only', async () => {
    const { server, port, pairDevice, watchers } = await start()
    const a = await pairDevice('a')
    const b = await pairDevice('b')
    const sa = await openStream(port, '/api/stream?id=x', a.token)
    const sb = await openStream(port, '/api/stream?id=x', b.token)
    await sa.waitFor('event: update')
    await sb.waitFor('event: update')
    server.revoked(a.device.id)
    await sa.ended
    expect(watchers[0].unwatched).toBe(true)
    expect(watchers[1].unwatched).toBe(false)
    watchers[1].emit('update', { still: true })
    await sb.waitFor('"still":true')
    sb.close()
  })

  it('close() ends every stream and the server', async () => {
    const { server, port, pairDevice, watchers } = await start()
    const { token } = await pairDevice()
    const s = await openStream(port, '/api/stream?id=x', token)
    await s.waitFor('event: update')
    await server.close()
    await s.ended
    expect(watchers[0].unwatched).toBe(true)
    await expect(call(port)).rejects.toThrow()
  })
})
