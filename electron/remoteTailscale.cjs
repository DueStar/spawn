'use strict'

/**
 * remoteTailscale.cjs — 폰에서 쓰기's way in from the phone: `tailscale serve` on its own https port (8443), proxying
 * to the loopback server, so the phone opens https://<pc>.<tailnet>.ts.net:8443 (tailnet only, never the internet).
 * Only on the user's button (설정 › 폰에서 쓰기 › Tailscale로 열기); only that port is ever set or taken off, so
 * another serve the user has (the root, other ports) is never touched. The CLI is run with execFile (no shell),
 * fixed arguments and a time limit.
 */

const fs = require('fs')
const { execFile } = require('child_process')

const HTTPS_PORT = 8443
const TIMEOUT_MS = 15_000

function findCli(platform = process.platform, exists = fs.existsSync) {
  const known = platform === 'win32'
    ? ['C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe']
    : platform === 'darwin' ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'] : ['/usr/bin/tailscale', '/usr/local/bin/tailscale']
  return known.find(p => { try { return exists(p) } catch { return false } }) ?? null
}

function defaultRun(cli, args) {
  return new Promise((resolve) => {
    execFile(cli, args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(stdout ?? ''), err: String(stderr ?? '') })
    })
  })
}

/** This PC's name on the tailnet (no trailing dot) and whether https works for it, from `tailscale status --json` */
function parseStatus(text) {
  let j
  try { j = JSON.parse(text) } catch { return null }
  const name = typeof j?.Self?.DNSName === 'string' ? j.Self.DNSName.replace(/\.$/, '').toLowerCase() : ''
  const certs = Array.isArray(j?.CertDomains) ? j.CertDomains.map(d => String(d).toLowerCase()) : []
  return { running: j?.BackendState === 'Running', name: /\.ts\.net$/.test(name) ? name : null, https: !!name && certs.includes(name) }
}

/** Whether `tailscale serve status --json` sends https://<name>:8443/ to our port */
function servesUs(text, name, port) {
  let j
  try { j = JSON.parse(text) } catch { return false }
  const web = j?.Web?.[`${name}:${HTTPS_PORT}`]
  const proxy = web?.Handlers?.['/']?.Proxy
  return typeof proxy === 'string' && proxy.replace(/\/$/, '') === `http://127.0.0.1:${port}`
}

function createTailscale({ run = defaultRun, cli = findCli() } = {}) {
  async function state(port) {
    if (!cli) return { installed: false }
    const s = await run(cli, ['status', '--json'])
    const st = s.ok ? parseStatus(s.out) : null
    if (!st || !st.running || !st.name) return { installed: true, running: false }
    const v = await run(cli, ['serve', 'status', '--json'])
    const served = v.ok && servesUs(v.out, st.name, port)
    return { installed: true, running: true, https: st.https, served, url: `https://${st.name}:${HTTPS_PORT}` }
  }
  async function open(port) {
    if (!cli || !Number.isInteger(port)) return { ok: false, reason: 'cli' }
    const r = await run(cli, ['serve', '--bg', `--https=${HTTPS_PORT}`, `http://127.0.0.1:${port}`])
    return r.ok ? { ok: true } : { ok: false, reason: /https/i.test(r.err) ? 'https' : 'serve' }
  }
  async function close() {
    if (!cli) return { ok: false, reason: 'cli' }
    const r = await run(cli, ['serve', `--https=${HTTPS_PORT}`, 'off'])
    return r.ok ? { ok: true } : { ok: false, reason: 'serve' }
  }
  return { state, open, close }
}

module.exports = { createTailscale, parseStatus, servesUs, findCli, HTTPS_PORT }
