/**
 * The phone page's calls to the PC (docs/superpowers/specs/2026-12-10-phone-access-design.md, HTTP contract).
 * Same origin, relative URLs, JSON both ways, the device token as `Authorization: Bearer`. The token lives in
 * localStorage only; a 401 on any call that carried it drops it and the page goes back to pairing.
 */

import type { AnswerChoice, ChatUpdate } from '../chat/types'
import { createSseParser } from './sse'

export const TOKEN_KEY = 'spawn-remote-token'
export const TEXT_MAX = 20_000
export const NAME_MAX = 40

export type Fail = { ok: false; reason: string }
export type Result<T = object> = ({ ok: true } & T) | Fail

export interface RemoteSession { id: string; title: string; tool: string; state: string; dex?: number; waiting: boolean }
export interface AnswerPayload { id: string; holdId: string; choice: AnswerChoice; option?: number; picks?: number[][]; other?: (string | null)[] }

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch { /* private mode: the token lasts as long as the page */ }
  authListeners.forEach(fn => fn(token))
}

const authListeners = new Set<(token: string | null) => void>()
/** Told when the token comes (paired) or goes (401, forgotten) */
export function onAuth(fn: (token: string | null) => void): () => void {
  authListeners.add(fn)
  return () => { authListeners.delete(fn) }
}
export function forget() { setToken(null) }

const authHeaders = (token: string | null): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {})

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, authed = true): Promise<Result<T>> {
  const token = authed ? getToken() : null
  if (authed && !token) return { ok: false, reason: 'unauthorized' }
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    return { ok: false, reason: 'network' }
  }
  if (authed && res.status === 401) {
    if (getToken() === token) setToken(null)
    return { ok: false, reason: 'unauthorized' }
  }
  let json: unknown = null
  try { json = await res.json() } catch { /* not JSON */ }
  if (json && typeof json === 'object' && 'ok' in json) {
    const j = json as { ok: unknown; reason?: unknown }
    if (j.ok === true) return json as Result<T>
    return { ok: false, reason: typeof j.reason === 'string' ? j.reason : `http-${res.status}` }
  }
  return { ok: false, reason: res.ok ? 'bad-answer' : `http-${res.status}` }
}

export async function pair(code: string, name: string): Promise<Result<{ token: string; device: { id: string; name: string } }>> {
  const r = await call<{ token: string; device: { id: string; name: string } }>('POST', '/api/pair', { code: code.trim(), name: name.trim().slice(0, NAME_MAX) }, false)
  if (r.ok) {
    if (typeof r.token !== 'string' || !r.token) return { ok: false, reason: 'bad-answer' }
    setToken(r.token)
  }
  return r
}

export const sessions = () => call<{ sessions: RemoteSession[] }>('GET', '/api/sessions')
export function send(id: string, text: string): Promise<Result> {
  if (!text.trim()) return Promise.resolve({ ok: false, reason: 'empty' })
  if (text.length > TEXT_MAX) return Promise.resolve({ ok: false, reason: 'too-long' })
  return call('POST', '/api/send', { id, text })
}
export const answer = (payload: AnswerPayload) => call('POST', '/api/answer', payload)
export const interrupt = (id: string) => call('POST', '/api/interrupt', { id })

/** The wait before the next try: 1s, 2s, 4s, 8s, then 10s */
export const backoff = (tries: number) => Math.min(10_000, 1000 * 2 ** Math.max(0, tries))

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve()
    const t = setTimeout(done, ms)
    function done() { clearTimeout(t); signal.removeEventListener('abort', done); resolve() }
    signal.addEventListener('abort', done)
  })
}

/**
 * Reads /api/stream?id= until `signal` aborts: every `update` event to `onUpdate`, opening again after a drop
 * (1s doubling to 10s; back to 1s once an event arrived). `onState` says whether it is connected. Ends for good
 * on a 401 (the token is dropped), a 404 (no such session) or a `refused` event (the PC would not open that chat:
 * its `reason` goes to `onState`).
 */
export type StreamState = 'open' | 'retry' | 'gone' | 'refused'
export async function stream(id: string, onUpdate: (u: ChatUpdate) => void, signal: AbortSignal, onState?: (s: StreamState, reason?: string) => void): Promise<void> {
  let tries = 0
  let refused: string | null = null
  while (!signal.aborted) {
    const token = getToken()
    if (!token) return
    try {
      const res = await fetch(`/api/stream?id=${encodeURIComponent(id)}`, {
        headers: { Accept: 'text/event-stream', ...authHeaders(token) },
        cache: 'no-store',
        signal,
      })
      if (res.status === 401) { if (getToken() === token) setToken(null); return }
      if (res.status === 404) { onState?.('gone'); return }
      if (res.ok && res.body) {
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        const parser = createSseParser(e => {
          if (refused !== null) return
          if (e.event === 'refused') {
            let reason = 'refused'
            try { const r = JSON.parse(e.data); if (r && typeof r.reason === 'string') reason = r.reason } catch { /* no reason */ }
            refused = reason
            return
          }
          tries = 0
          onState?.('open')
          if (e.event !== 'update') return
          let u: unknown
          try { u = JSON.parse(e.data) } catch { return }
          if (u && typeof u === 'object') onUpdate(u as ChatUpdate)
        })
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          parser.push(decoder.decode(value, { stream: true }))
          if (signal.aborted || refused !== null) break
        }
        reader.cancel().catch(() => { /* already closed */ })
      }
    } catch {
      /* dropped or aborted */
    }
    if (signal.aborted) return
    if (refused !== null) { onState?.('refused', refused); return }
    onState?.('retry')
    await sleep(backoff(tries), signal)
    tries += 1
  }
}
