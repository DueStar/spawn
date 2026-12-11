'use strict'

/**
 * remoteHost.cjs — 폰에서 쓰기 in the main process (docs/superpowers/specs/2026-12-10-phone-access-design.md): the
 * loopback server (remoteServer.cjs) and its phones (remoteDevices.cjs) wired to the chat host and the page.
 *
 *   apply(settings)  on with 설정 › 폰에서 쓰기 and 채팅으로 보기, off otherwise; a new port restarts it
 *   sessions         the open sessions, title and state only
 *   watch            a phone's stream of one chat: chatHost.remoteOpen (counted apart from the page's view, and
 *                    seeing the chat so its questions stay answerable), every update of that terminal, a resync first
 *   send             asked of the page (src/remoteRelay.ts runs the composer's send: never typed blind from here)
 *   answer           chatHost.remoteAnswer: only the phone that watches that chat, the hold registry checks the rest
 *   interrupt        one Esc (chatHost.interrupt), only for a chat that phone watches
 *
 * While the server listens the page is not throttled in the background (its echo watch polls every 50 ms).
 */

const path = require('path')
const crypto = require('crypto')
const { createRemoteServer } = require('./remoteServer.cjs')
const { createDeviceStore } = require('./remoteDevices.cjs')

const PAGE_WAIT_MS = 15_000
const ID = /^[A-Za-z0-9-]{1,100}$/

function createRemoteHost({ userDataDir, pageDir, chatHost, terminals, toPage, setThrottle = () => {}, log = () => {}, makeServer = createRemoteServer, devices: deviceStore = null, timers = { setTimeout, clearTimeout } }) {
  const devices = deviceStore ?? createDeviceStore({ file: path.join(userDataDir, 'remote-devices.json') })
  let server = null
  let port = null
  let listening = false
  let reason = null
  const pending = new Map() // reqId → { resolve, timer }
  // streams open per chat and phone: a reconnect opens the new one before the old one's close arrives
  const streams = new Map() // `${id} ${device}` → count

  const owner = (device) => `remote:${device.id}`
  const termOf = (id) => { try { return terminals.list().find(t => t && t.id === id) ?? null } catch { return null } }
  const watching = (id, device) => chatHost.remoteViewers(id).includes(owner(device))

  const api = {
    sessions() {
      let list = []
      try { list = terminals.list() } catch { list = [] }
      return {
        ok: true,
        sessions: list.filter(t => t && t.status !== 'exited').map(t => ({
          id: t.id, title: t.title || t.project || '', tool: t.tool, account: t.account ?? 'main',
          state: t.asking ? 'waiting' : 'running', chat: t.chat === 'armed',
        })),
      }
    },
    watch({ id, device, emit, end }) {
      if (!ID.test(String(id))) { emit('refused', { reason: 'id' }); end(); return () => {} }
      const r = chatHost.remoteOpen(id, owner(device))
      if (!r.ok) { emit('refused', { reason: r.reason }); end(); return () => {} }
      const key = `${id} ${device.id}`
      streams.set(key, (streams.get(key) ?? 0) + 1)
      const off = chatHost.onUpdate(u => { if (u.id === id) emit('update', u) })
      // the view again from the start: the phone's first update is a reset
      Promise.resolve(chatHost.resync(id)).catch(() => {})
      let closed = false
      return () => {
        if (closed) return
        closed = true
        off()
        const n = (streams.get(key) ?? 1) - 1
        if (n > 0) { streams.set(key, n); return }
        streams.delete(key)
        chatHost.remoteClose(id, owner(device))
      }
    },
    async send({ id, text, device }) {
      if (!termOf(id)) return { ok: false, reason: 'gone' }
      if (!watching(id, device)) return { ok: false, reason: 'not-watching' }
      return askPage(id, text)
    },
    answer(body) {
      const { device, ...p } = body
      return chatHost.remoteAnswer(p, owner(device))
    },
    interrupt({ id, device }) {
      if (!watching(id, device)) return { ok: false, reason: 'not-watching' }
      return chatHost.interrupt(id)
    },
  }

  function askPage(id, text) {
    return new Promise((resolve) => {
      const reqId = crypto.randomBytes(8).toString('hex')
      const timer = timers.setTimeout(() => { pending.delete(reqId); resolve({ ok: false, reason: 'page' }) }, PAGE_WAIT_MS)
      pending.set(reqId, { resolve, timer })
      if (!toPage('remote:send', { reqId, id, text })) { timers.clearTimeout(timer); pending.delete(reqId); resolve({ ok: false, reason: 'page' }) }
    })
  }

  /** The page's answer to a send (remote:send-result); an unknown id is dropped */
  function onPageReply(p) {
    const w = pending.get(String(p?.reqId ?? ''))
    if (!w) return
    pending.delete(String(p.reqId))
    timers.clearTimeout(w.timer)
    const r = p.result
    w.resolve(r && r.ok === true ? { ok: true } : { ok: false, reason: typeof r?.reason === 'string' ? r.reason.slice(0, 40) : 'error' })
  }

  async function start(p) {
    server = makeServer({ port: p, devices, pageDir, api, log })
    port = p
    reason = null
    const r = await server.listen()
    listening = !!r.ok
    if (!r.ok) reason = r.reason === 'EADDRINUSE' ? 'port' : 'error'
    setThrottle(listening)
    log(listening ? `remote: listening on 127.0.0.1:${p}` : `remote: could not listen (${reason})`)
  }

  async function stop() {
    const s = server
    server = null
    listening = false
    port = null
    setThrottle(false)
    for (const [k, w] of pending) { timers.clearTimeout(w.timer); w.resolve({ ok: false, reason: 'off' }); pending.delete(k) }
    if (s) await s.close().catch(() => {})
  }

  let applying = Promise.resolve()
  function apply(settings) {
    const want = settings?.remote?.on === true && settings?.session?.chatView === true ? settings.remote.port : null
    applying = applying.then(async () => {
      // (a listen that failed is tried again)
      if (want === port && (want === null || (server && listening))) return
      await stop()
      if (want !== null) await start(want)
    }).catch(() => {})
    return applying
  }

  function state() {
    return {
      on: server !== null, listening, port: port ?? 0,
      url: listening ? `http://127.0.0.1:${port}` : null,
      ...(reason ? { reason } : {}),
      devices: devices.list(),
    }
  }

  function newCode() {
    if (!server || !listening) return { ok: false, reason: 'off' }
    return { ok: true, ...server.newCode() }
  }

  function remove(id) {
    const ok = devices.remove(String(id))
    if (ok && server) server.revoked(String(id))
    return ok
  }

  return { apply, state, newCode, remove, onPageReply, stop, api }
}

module.exports = { createRemoteHost, PAGE_WAIT_MS }
