'use strict'

/**
 * remoteServer.cjs — phone access, phase A: the HTTP server the phone page talks to
 * (docs/superpowers/specs/2026-12-10-phone-access-design.md). A pure factory: the
 * device store and the `api` that reaches chatHost / the PC page are handed in.
 *
 * Bound to 127.0.0.1 only; the way in from the phone is `tailscale serve` later,
 * never the LAN. Every request first passes the Host allowlist (127.0.0.1 /
 * localhost on our port, or a *.ts.net name), the DNS-rebinding guard; a POST
 * needs JSON, at most 64 KB, and an Origin (when sent) naming that same Host.
 *
 * Pairing trades a 6-digit code shown on the PC (5 min, one use, 5 wrong tries,
 * 20 failures per 10 min for everyone) for a device token; every other /api route
 * needs `Authorization: Bearer <token>`. Tokens, codes and bodies are never logged:
 * a log line is method, path (no query) and status.
 */

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const BODY_MAX = 64 * 1024
const CODE_TTL_MS = 5 * 60 * 1000
const CODE_TRIES = 5
const FAIL_WINDOW_MS = 10 * 60 * 1000
const FAIL_MAX = 20
const PING_MS = 20 * 1000
const TEXT_MAX = 20000
const ID_MAX = 100

const CSP = "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"

const TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
}

const TS_NET = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.ts\.net(:\d{1,5})?$/
const BEARER = /^Bearer ([A-Za-z0-9_-]{1,200})$/
const EVENT_NAME = /^[a-z][a-z0-9_-]{0,40}$/i

const isStr = (v, max) => typeof v === 'string' && v.length <= max

function createRemoteServer({ port, devices, pageDir, api, log = () => {}, now = Date.now, http = require('http'), pingMs = PING_MS } = {}) {
  if (!devices || typeof devices.check !== 'function') throw new Error('createRemoteServer: devices are needed')
  if (!api) throw new Error('createRemoteServer: an api is needed')

  let realPort = null
  let server = null
  let pair = null // { code, expiresAt, wrong }
  let fails = [] // times of failed pair tries, the last 10 minutes
  const streams = new Set() // { deviceId, close }

  const assetsDir = pageDir ? path.resolve(pageDir, 'assets') : null

  // --- responses ---

  function base(res, isApi) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', CSP)
    if (isApi) res.setHeader('Cache-Control', 'no-store')
  }

  function json(res, status, obj) {
    const body = JSON.stringify(obj)
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) })
    res.end(body)
  }

  const fail = (res, status, reason) => json(res, status, { ok: false, reason })

  // --- guards ---

  function hostOk(host) {
    if (typeof host !== 'string' || !host) return false
    const h = host.toLowerCase()
    if (realPort != null && (h === `127.0.0.1:${realPort}` || h === `localhost:${realPort}`)) return true
    return TS_NET.test(h)
  }

  /** An Origin, when sent, must be this very Host (http or https). */
  function originOk(req) {
    const origin = req.headers.origin
    if (origin === undefined) return true
    const host = String(req.headers.host).toLowerCase()
    const o = String(origin).toLowerCase()
    if (o === `http://${host}` || o === `https://${host}`) return true
    // tailscale serve on its own https port (:8443) may pass the Host with or without that port: the same *.ts.net
    // name over https counts, whatever the port
    const name = (h) => h.replace(/:\d{1,5}$/, '')
    return TS_NET.test(host) && o.startsWith('https://') && TS_NET.test(o.slice(8)) && name(o.slice(8)) === name(host)
  }

  function deviceOf(req) {
    const m = BEARER.exec(req.headers.authorization || '')
    if (!m) return null
    try { return devices.check(m[1]) || null } catch { return null }
  }

  /** The JSON object body, or a status + reason. Reading stops past 64 KB. */
  function readBody(req) {
    return new Promise((resolve) => {
      const type = String(req.headers['content-type'] || '').toLowerCase()
      if (!type.startsWith('application/json')) return resolve({ status: 415, reason: 'type' })
      const declared = Number(req.headers['content-length'])
      if (Number.isFinite(declared) && declared > BODY_MAX) return resolve({ status: 413, reason: 'size' })
      const chunks = []
      let size = 0
      let done = false
      const finish = (r) => { if (!done) { done = true; resolve(r) } }
      req.on('data', (chunk) => {
        if (done) return
        size += chunk.length
        if (size > BODY_MAX) {
          req.removeAllListeners('data')
          req.pause()
          return finish({ status: 413, reason: 'size' })
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        let body
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return finish({ status: 400, reason: 'json' }) }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return finish({ status: 400, reason: 'json' })
        finish({ body })
      })
      req.on('error', () => finish({ status: 400, reason: 'json' }))
    })
  }

  // --- pairing ---

  function newCode() {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
    pair = { code, expiresAt: now() + CODE_TTL_MS, wrong: 0 }
    return { code, expiresAt: pair.expiresAt }
  }

  function codeMatches(given) {
    const want = Buffer.from(pair.code, 'utf8')
    const got = Buffer.from(given, 'utf8')
    if (got.length !== want.length) return false
    return crypto.timingSafeEqual(got, want)
  }

  function tryPair(res, body) {
    const t = now()
    fails = fails.filter(at => t - at < FAIL_WINDOW_MS)
    if (fails.length >= FAIL_MAX) return fail(res, 429, 'busy')
    const given = typeof body.code === 'number' ? String(body.code) : body.code
    if (pair && t >= pair.expiresAt) pair = null
    if (!pair || typeof given !== 'string' || !codeMatches(given)) {
      fails.push(t)
      if (pair && ++pair.wrong >= CODE_TRIES) pair = null
      return fail(res, 403, 'code')
    }
    pair = null
    const { token, device } = devices.add(typeof body.name === 'string' ? body.name : '')
    return json(res, 200, { ok: true, token, device })
  }

  // --- the page ---

  function sendFile(res, file) {
    const type = TYPES[path.extname(file).toLowerCase()]
    if (!type) return fail(res, 404, 'missing')
    fs.readFile(file, (err, data) => {
      if (err) return fail(res, 404, 'missing')
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-cache' })
      res.end(data)
    })
  }

  /** A file under pageDir/assets, or null: no `..`, no absolute, no backslash, no encoded tricks. */
  function assetPath(rawRest) {
    if (!assetsDir || !rawRest) return null
    let rel
    try { rel = decodeURIComponent(rawRest) } catch { return null }
    if (rel.includes('\\') || rel.includes('\0') || rel.includes(':') || rel.startsWith('/')) return null
    if (rel.split('/').some(part => part === '..' || part === '.' || part === '')) return null
    if (path.isAbsolute(rel)) return null
    const full = path.resolve(assetsDir, rel)
    if (!full.startsWith(assetsDir + path.sep)) return null
    return full
  }

  // --- streams ---

  function openStream(req, res, device, id) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    let closed = false
    let unwatch = null
    const write = (event, data) => {
      if (closed || !EVENT_NAME.test(event)) return
      let text
      try { text = JSON.stringify(data === undefined ? null : data) } catch { return }
      res.write(`event: ${event}\ndata: ${text}\n\n`)
    }
    const ping = setInterval(() => write('ping', { t: now() }), pingMs)
    if (ping.unref) ping.unref()
    const entry = { deviceId: device.id, close: () => end() }
    function end() {
      if (closed) return
      closed = true
      clearInterval(ping)
      streams.delete(entry)
      const u = unwatch
      unwatch = null
      if (typeof u === 'function') { try { u() } catch { /* the watcher is gone already */ } }
      try { res.end() } catch { /* the socket is gone already */ }
    }
    streams.add(entry)
    res.on('close', end)
    let got
    try {
      got = api.watch({ id, device, emit: write, end })
    } catch {
      return end()
    }
    Promise.resolve(got).then((u) => {
      if (closed) { if (typeof u === 'function') { try { u() } catch { /* ignore */ } } return }
      unwatch = u
    }, () => end())
  }

  // --- routing ---

  async function callApi(res, fn) {
    let out
    try { out = await fn() } catch { return fail(res, 500, 'error') }
    return json(res, 200, out && typeof out === 'object' ? out : { ok: true })
  }

  const ROUTES = {
    'GET /api/sessions': { auth: true },
    'GET /api/stream': { auth: true },
    'POST /api/pair': { auth: false },
    'POST /api/send': { auth: true },
    'POST /api/answer': { auth: true },
    'POST /api/interrupt': { auth: true },
  }

  async function handle(req, res) {
    const raw = String(req.url || '/')
    const q = raw.indexOf('?')
    const pathname = q < 0 ? raw : raw.slice(0, q)
    const query = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
    const isApi = pathname === '/api' || pathname.startsWith('/api/')
    res.on('finish', () => { try { log(`${req.method} ${pathname} ${res.statusCode}`) } catch { /* ignore */ } })
    base(res, isApi)

    if (!hostOk(req.headers.host)) {
      res.writeHead(421, { 'Content-Length': 0 })
      return res.end()
    }

    if (!isApi) {
      if (req.method !== 'GET') return fail(res, 404, 'missing')
      if (pathname === '/' || pathname === '/index.html') {
        return pageDir ? sendFile(res, path.join(pageDir, 'remote.html')) : fail(res, 404, 'missing')
      }
      if (pathname.startsWith('/assets/')) {
        const file = assetPath(pathname.slice('/assets/'.length))
        return file ? sendFile(res, file) : fail(res, 404, 'missing')
      }
      return fail(res, 404, 'missing')
    }

    const key = `${req.method} ${pathname}`
    const route = ROUTES[key]
    if (!route) return fail(res, 404, 'missing')
    if (!originOk(req)) return fail(res, 403, 'origin')

    let device = null
    if (route.auth) {
      device = deviceOf(req)
      if (!device) return fail(res, 401, 'auth')
    }

    if (req.method === 'GET') {
      if (key === 'GET /api/sessions') return callApi(res, () => api.sessions({ device }))
      const id = query.get('id')
      if (!id || !isStr(id, ID_MAX)) return fail(res, 400, 'id')
      return openStream(req, res, device, id)
    }

    const got = await readBody(req)
    if (!got.body) {
      if (got.status === 413) res.setHeader('Connection', 'close')
      return fail(res, got.status, got.reason)
    }
    const body = got.body

    if (key === 'POST /api/pair') return tryPair(res, body)
    if (key === 'POST /api/send') {
      if (!isStr(body.id, ID_MAX) || !body.id) return fail(res, 400, 'id')
      if (typeof body.text !== 'string' || body.text.length < 1 || body.text.length > TEXT_MAX) return fail(res, 400, 'text')
      return callApi(res, () => api.send({ id: body.id, text: body.text, device }))
    }
    if (key === 'POST /api/answer') {
      if (!isStr(body.id, ID_MAX) || !body.id) return fail(res, 400, 'id')
      if (!isStr(body.holdId, ID_MAX) || !body.holdId) return fail(res, 400, 'holdId')
      return callApi(res, () => api.answer({ ...body, device }))
    }
    // POST /api/interrupt
    if (!isStr(body.id, ID_MAX) || !body.id) return fail(res, 400, 'id')
    return callApi(res, () => api.interrupt({ id: body.id, device }))
  }

  // --- lifecycle ---

  function listen() {
    return new Promise((resolve) => {
      if (server) return resolve({ ok: true, port: realPort })
      const s = http.createServer((req, res) => {
        handle(req, res).catch(() => {
          try { if (!res.headersSent) fail(res, 500, 'error'); else res.end() } catch { /* ignore */ }
        })
      })
      s.once('error', (err) => {
        resolve({ ok: false, reason: (err && err.code) || 'error' })
      })
      s.listen(port, '127.0.0.1', () => {
        server = s
        realPort = s.address().port
        resolve({ ok: true, port: realPort })
      })
    })
  }

  function revoked(deviceId) {
    for (const st of [...streams]) if (st.deviceId === deviceId) st.close()
  }

  function close() {
    for (const st of [...streams]) st.close()
    pair = null
    const s = server
    server = null
    realPort = null
    if (!s) return Promise.resolve()
    return new Promise((resolve) => {
      s.close(() => resolve())
      if (typeof s.closeAllConnections === 'function') s.closeAllConnections()
    })
  }

  return { listen, close, newCode, revoked }
}

module.exports = { createRemoteServer }
