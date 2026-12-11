'use strict'

/**
 * remoteControl.cjs — whether a Claude Code session's Remote Control (/remote-control, /rc) is on, read from its
 * transcript (the session header's 원격 pill, src/components/RemoteChip.tsx). Runs in the chat worker (chatLens.cjs).
 *
 * What the transcripts show (2.1.3xx, read from real ones on 2026-12-11):
 * - `{ type: 'bridge-session', bridgeSessionId: 'cse_…', lastSequenceNum }`: written when the session joins Remote
 *   Control (at start with remoteControlAtStartup, or by /rc) and then written again, unchanged, every few lines as the
 *   session's metadata — also after the bridge went away. So it turns the state on only when nothing turned it off,
 *   or when it names a bridge other than the one that was on when it went off.
 * - `system` / `bridge_status` ("/remote-control is active", its `url`): /rc turned it on.
 * - a `system` line (`informational` or a `local_command`'s stdout) whose text holds "Remote Control disconnected":
 *   off. The informational one says why after " — " (Session creation failed, Couldn't reconnect …).
 * The last of them wins; none: unknown.
 */

const MARK = /bridge-session|bridge_status|Remote Control disconnected/
const URL_OK = /^https:\/\/claude\.ai\/code\/[A-Za-z0-9_\-/?=&.]{1,200}$/
const BRIDGE_ID = /^cse_[A-Za-z0-9]{8,64}$/
const REASON_MAX = 200

/** The session page a bridge id names (cse_X → claude.ai/code/session_X), as Claude Code's own link reads */
function bridgeUrl(id) {
  return BRIDGE_ID.test(id) ? `https://claude.ai/code/session_${id.slice(4)}` : null
}

/** The text of a system line's content (a string; a local command's stdout inside its tags) */
function systemText(obj) {
  const c = obj && obj.content
  return typeof c === 'string' ? c : ''
}

/** Why it went off: what follows "Remote Control disconnected —", up to its "run /remote-control" advice */
function reasonOf(text) {
  const m = /Remote Control disconnected\s*[—-]\s*([^\n<]*)/.exec(text)
  if (!m) return null
  const r = m[1].split(/\s+[—-]\s+(?:run )?\/remote-control/i)[0].replace(/\s+[—-]\s*$/, '').trim()
  return r ? r.slice(0, REASON_MAX) : null
}

/**
 * A tracker fed one transcript's lines in order. `state()`: { state: 'on' | 'off' | 'unknown', url?, reason? }.
 * `want(text)`: whether a raw line may matter (a cheap test before JSON.parse).
 */
function createTracker() {
  let state = 'unknown'
  let url = null
  let reason = null
  let bridge = null // the bridge id last seen
  let offBridge = null // the bridge id that was on when it went off

  function feed(obj) {
    if (!obj || typeof obj !== 'object') return
    if (obj.type === 'bridge-session') {
      const id = typeof obj.bridgeSessionId === 'string' ? obj.bridgeSessionId : null
      if (!id) return
      bridge = id
      if (state === 'off' && id === offBridge) return
      if (state !== 'on') { state = 'on'; reason = null; url = bridgeUrl(id) } else if (!url) url = bridgeUrl(id)
      return
    }
    if (obj.type !== 'system') return
    if (obj.subtype === 'bridge_status') {
      state = 'on'
      reason = null
      url = typeof obj.url === 'string' && URL_OK.test(obj.url) ? obj.url : (bridge ? bridgeUrl(bridge) : null)
      return
    }
    const text = systemText(obj)
    if ((obj.subtype === 'informational' || obj.subtype === 'local_command') && text.includes('Remote Control disconnected')) {
      state = 'off'
      url = null
      reason = reasonOf(text)
      offBridge = bridge
    }
  }

  return {
    want: (text) => typeof text === 'string' && MARK.test(text),
    feed,
    state: () => (state === 'on' ? { state, ...(url ? { url } : {}) } : state === 'off' ? { state, ...(reason ? { reason } : {}) } : { state }),
  }
}

module.exports = { createTracker, bridgeUrl, reasonOf }
