/**
 * Remote Control's state from a transcript (electron/remoteControl.cjs): the line shapes are real ones (2026-12-11),
 * in the orders real sessions wrote them.
 */

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createTracker, bridgeUrl, reasonOf } = require('../electron/remoteControl.cjs')

const bridge = (id: string, seq = 0) => ({ type: 'bridge-session', sessionId: 's', bridgeSessionId: id, lastSequenceNum: seq })
const status = (url: string) => ({ type: 'system', subtype: 'bridge_status', content: `/remote-control is active · Continue here, on your phone, or at ${url}`, url })
const info = (text: string) => ({ type: 'system', subtype: 'informational', content: text, level: 'warning' })
const userOff = { type: 'system', subtype: 'local_command', content: '<local-command-stdout>Remote Control disconnected.</local-command-stdout>' }
const FAILED = 'Remote Control disconnected — Session creation failed — see debug log — run /remote-control to reconnect'
const RECONNECT = "Remote Control disconnected — Couldn't reconnect to your Remote Control session. Retry, or start a fresh session without --resume. — run /remote-control to reconnect"
const ACCOUNT = 'Remote Control disconnected — signed-in claude.ai account or organization changed on this machine — run /remote-control to start a session for the current account, or /login to switch back, then /remote-control'

function run(lines: unknown[]) {
  const t = createTracker()
  for (const l of lines) {
    const text = JSON.stringify(l)
    if (t.want(text)) t.feed(JSON.parse(text))
  }
  return t.state()
}

describe('Remote Control state', () => {
  it('nothing said: unknown', () => {
    expect(run([{ type: 'user', message: { content: 'hi' } }])).toEqual({ state: 'unknown' })
  })
  it('joined at start (remoteControlAtStartup): on, with the session page', () => {
    expect(run([bridge('cse_01LECh1DD2whthcPswmG617k'), bridge('cse_01LECh1DD2whthcPswmG617k')]))
      .toEqual({ state: 'on', url: 'https://claude.ai/code/session_01LECh1DD2whthcPswmG617k' })
  })
  it('failed at start: off, with why', () => {
    expect(run([info(FAILED)])).toEqual({ state: 'off', reason: 'Session creation failed — see debug log' })
  })
  it('a resume that could not reconnect: the old bridge written again after it stays off', () => {
    const id = 'cse_01CcxfRxds3BWi8gZf4ygFWW'
    expect(run([bridge(id), info(RECONNECT), bridge(id), bridge(id)]))
      .toEqual({ state: 'off', reason: "Couldn't reconnect to your Remote Control session. Retry, or start a fresh session without --resume." })
  })
  it('/rc after that: on again (bridge_status), and off again when it disconnects', () => {
    const id = 'cse_01CcxfRxds3BWi8gZf4ygFWW'
    const url = 'https://claude.ai/code/session_01CcxfRxds3BWi8gZf4ygFWW'
    expect(run([bridge(id), info(RECONNECT), bridge(id), status(url), bridge(id)])).toEqual({ state: 'on', url })
    expect(run([bridge(id), info(RECONNECT), status(url), bridge(id), info(RECONNECT), bridge(id)]).state).toBe('off')
  })
  it('a failed start, then /rc: on', () => {
    const url = 'https://claude.ai/code/session_01CcxfRxma8KtGTrZcysj2Vw'
    expect(run([info(FAILED), bridge('cse_01CcxfRxma8KtGTrZcysj2Vw'), status(url), bridge('cse_01CcxfRxma8KtGTrZcysj2Vw', 7497)])).toEqual({ state: 'on', url })
  })
  it('disconnected by the user (/rc → Disconnect this session): off, no reason', () => {
    expect(run([bridge('cse_01LECh1DD2whthcPswmG617k'), userOff, bridge('cse_01LECh1DD2whthcPswmG617k')])).toEqual({ state: 'off' })
  })
  it('a new bridge after going off: on', () => {
    expect(run([bridge('cse_01AAAAAAAAAAAAAAAAAAAAAA'), userOff, bridge('cse_01BBBBBBBBBBBBBBBBBBBBBB')]).state).toBe('on')
  })
  it('the account changed: off with why', () => {
    expect(run([info(ACCOUNT)])).toEqual({ state: 'off', reason: 'signed-in claude.ai account or organization changed on this machine' })
  })
  it('a url that is not claude.ai\'s own is never passed on', () => {
    expect(run([status('https://evil.example/x')])).toEqual({ state: 'on' })
    expect(bridgeUrl('cse_../x')).toBeNull()
  })
  it('the words in a user\'s or Claude\'s message never count', () => {
    expect(run([{ type: 'user', message: { content: 'Remote Control disconnected — Session creation failed' } }])).toEqual({ state: 'unknown' })
    expect(run([{ type: 'assistant', message: { content: [{ type: 'text', text: '"type":"bridge-session"' }] } }])).toEqual({ state: 'unknown' })
  })
  it('reasonOf: none without a dash', () => {
    expect(reasonOf('Remote Control disconnected.')).toBeNull()
  })
})
