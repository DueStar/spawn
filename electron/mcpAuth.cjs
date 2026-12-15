'use strict'

/**
 * mcpAuth.cjs — 대시보드 › 인증 필요 › 연결하기, done where it is pressed. A connector that needs signing in has no tools
 * in `claude -p` at all, and a claude.ai connector's authenticate tool only says "run /mcp" (Claude Code 2.1.347); the
 * browser's callback must also reach a live Claude Code. So Claude Code is started in a hidden terminal under the
 * account, /mcp is opened, the connector's row is walked to (the unused ones opened when it is there), Authenticate is
 * chosen; Claude Code opens the browser itself (the address on its screen is opened only when it says it could not).
 * The account is then checked (an init run, no model call) every few seconds until the connector is connected, and the
 * terminal is closed. No model turn: no usage. Anything that goes wrong resolves { ok: false, reason } and the page
 * asks a session instead.
 */

const fs = require('fs')

const CSI = /\x1b\[[0-9;?<=>]*[ -\/]*[@-~]/g
const OSC = /\x1b\][\s\S]*?(?:\x07|\x1b\\)/g
const READY = /for shortcuts|\/rc|Advisor|Try "|❯\s*$/m
const TRUST = /trust this folder/i
const URL_RE = /https:\/\/[^\s"'<>()\[\]`]+/g

/** The connector to sign in for a section: of the ones that need it, Google's first (what 대시보드 reads most) */
function serverFor(servers, section, serves) {
  const list = (Array.isArray(servers) ? servers : []).filter(s => s && typeof s.name === 'string' && serves[section]?.test(s.name) && s.status === 'needs-auth')
  return (list.find(s => /google|gmail/i.test(s.name)) ?? list[0])?.name ?? null
}

/** The authenticate tool's name for a server (Claude Code's own naming: mcp__<name, odd characters as _>__…) */
const authTool = (server) => `mcp__${String(server).replace(/[^A-Za-z0-9_-]/g, '_')}__authenticate`

/** The sign-in address in a drawn screen: an https link that reads as an authorization one (never Claude's own pages) */
function authUrlOf(raw) {
  const plain = String(raw ?? '').replace(OSC, '').replace(CSI, '').replace(/\r/g, '')
  const found = plain.match(URL_RE) ?? []
  return found.map(u => u.replace(/[.,;:]+$/, '')).find(u => /auth|oauth|consent|signin|login/i.test(u) && !/^https:\/\/(docs\.|code\.)?claude\.(ai|com)\//i.test(u)) ?? null
}

/** The text right after the menu's cursor (❯) in a drawing, or null */
function cursorOf(raw) {
  const plain = String(raw ?? '').replace(OSC, '').replace(CSI, ' ').replace(/\r/g, ' ').replace(/ +/g, ' ')
  const i = plain.lastIndexOf('❯')
  return i < 0 ? null : plain.slice(i + 1, i + 80).replace(/^[\s✔⚠✘◯·]+/, '').trim()
}

/**
 * Sign one connector in. `connected()` → Promise<boolean> (an init run for the account); `openUrl(url)` the browser.
 * → { ok: true } | { ok: false, reason: 'start' | 'nofind' | 'timeout' | 'exit' }
 */
function signIn({ spawnPty, command, env, dir, server, openUrl, connected, findMs = 60_000, waitMs = 300_000, pollMs = 8_000, stepMs = 600, setTimer = setTimeout, clearTimer = clearTimeout }) {
  return new Promise((resolve) => {
    try { fs.mkdirSync(dir, { recursive: true }) } catch {}
    let p
    try {
      p = spawnPty(command, ['--settings', '{"disableAllHooks":true}'], { cols: 200, rows: 60, cwd: dir, env, name: 'xterm-256color' })
    } catch { resolve({ ok: false, reason: 'start' }); return }
    let out = ''
    let phase = 'start' // start → list → detail → wait
    let trusted = false
    let steps = 0
    let opened = false
    let finished = false
    const timers = []
    const later = (f, ms) => { timers.push(setTimer(f, ms)) }
    const write = (s) => { try { p.write(s) } catch {} }
    const end = (r) => {
      if (finished) return
      finished = true
      for (const t of timers) clearTimer(t)
      write('\x1b')
      try { p.kill() } catch {}
      resolve(r)
    }
    later(() => { if (phase !== 'wait') end({ ok: false, reason: 'nofind' }) }, findMs)
    const poll = () => {
      if (finished) return
      Promise.resolve().then(connected).then((yes) => { if (yes) end({ ok: true }); else later(poll, pollMs) }, () => later(poll, pollMs))
    }
    // one key at a time: what the cursor is on after each
    const walk = () => {
      if (finished || phase !== 'list') return
      const cur = cursorOf(out)
      if (cur && cur.startsWith(server)) { phase = 'detail'; out = ''; write('\r'); later(choose, stepMs * 2); return }
      if (++steps > 80) { end({ ok: false, reason: 'nofind' }); return }
      out = ''
      write(cur && /^(→\s*)?Show unused connectors/i.test(cur) ? '\r' : '\x1b[B')
      later(walk, stepMs)
    }
    let tries = 0
    const choose = () => {
      if (finished || phase !== 'detail') return
      const cur = cursorOf(out)
      if (cur && /^(Re-?)?authenticate\b/i.test(cur)) {
        phase = 'wait'
        out = ''
        write('\r')
        // Claude Code opens the browser; its address is opened here only if it says it could not
        later(() => {
          const plain = out.replace(OSC, '').replace(CSI, ' ')
          const u = authUrlOf(out)
          if (u && !opened && /(couldn.t|could not|unable to|failed to) open|manually|copy/i.test(plain)) { opened = true; try { openUrl(u) } catch {} }
        }, 4000)
        later(() => end({ ok: false, reason: 'timeout' }), waitMs)
        later(poll, pollMs)
        return
      }
      if (++tries > 6) { end({ ok: false, reason: 'nofind' }); return }
      out = ''
      write('\x1b[B')
      later(choose, stepMs)
    }
    p.onData((d) => {
      if (finished) return
      out += d
      if (out.length > 2_000_000) out = out.slice(-1_000_000)
      if (phase !== 'start') return
      const plain = out.replace(OSC, '').replace(CSI, ' ')
      if (!trusted && TRUST.test(plain)) {
        // spawn's own empty folder: Yes (the second row), then on
        trusted = true
        later(() => write('\x1b[B'), 200)
        later(() => write('\r'), 500)
        out = ''
        return
      }
      if (READY.test(plain) && (trusted || !TRUST.test(plain))) {
        phase = 'list'
        later(() => write('/mcp'), 400)
        later(() => { out = ''; write('\r') }, 1200)
        later(walk, 1200 + stepMs * 4)
      }
    })
    p.onExit?.(() => end({ ok: false, reason: 'exit' }))
  })
}

module.exports = { serverFor, authTool, authUrlOf, cursorOf, signIn }
