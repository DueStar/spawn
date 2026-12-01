/**
 * A turn stopped with Esc (the chat's 멈추기, or the keyboard): Claude Code fires no hook for it, so the
 * session's Pokémon stayed "working" for good. The chat lens reads the interrupt from the record and the app tells
 * the server; the server lowers the session to idle (waiting, while a background task is still out).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadServer, postEvent, removeServer, type Office } from './helpers'
import { KNOWN_EVENT_TYPES } from '../server/events.js'

const ROOT = join(__dirname, '..')
const A = 'aaaaaaaa-0000-4000-8000-000000000001'

describe('session_interrupted', () => {
  let office: Office
  beforeAll(async () => { office = await loadServer() })
  afterAll(() => removeServer(office))
  const session = (id: string) => office.server.sessions.get(id)
  const start = async (id: string) => {
    await postEvent(office.server, { type: 'session_started', sessionId: id, project: 'p', cwd: '/home/me/p', source: 'startup' })
    await postEvent(office.server, { type: 'session_prompt', sessionId: id, project: 'p', cwd: '/home/me/p', text: 'go' })
  }

  it('is an event the server accepts', () => {
    expect(KNOWN_EVENT_TYPES.has('session_interrupted')).toBe(true)
  })

  it('a working session goes idle, its last prompt and reply kept', async () => {
    await start(A)
    expect(session(A).main.state).toBe('working')
    const res = await postEvent(office.server, { type: 'session_interrupted', sessionId: A })
    expect(res.status).toBe(200)
    expect(session(A).main.state).toBe('idle')
    expect(session(A).main.lastPrompt).toBe('go')
  })

  it('an idle session stays as it is (a late interrupt is no news)', async () => {
    await postEvent(office.server, { type: 'session_interrupted', sessionId: A })
    expect(session(A).main.state).toBe('idle')
  })

  it('a session with a background task still out waits for it, not idle', async () => {
    const B = 'bbbbbbbb-0000-4000-8000-000000000002'
    await start(B)
    session(B).main.waitingOn = 1
    await postEvent(office.server, { type: 'session_interrupted', sessionId: B })
    expect(session(B).main.state).toBe('waiting')
  })

  it('a dialog\'s hand (needs-you) comes down with it', async () => {
    const C = 'cccccccc-0000-4000-8000-000000000003'
    await start(C)
    await postEvent(office.server, { type: 'session_needs_you', sessionId: C, kind: 'idle', message: 'waiting' })
    await new Promise(r => setTimeout(r, 20))
    await postEvent(office.server, { type: 'session_interrupted', sessionId: C })
    expect(session(C).main.state).toBe('idle')
    expect(session(C).main.needsYou).toBeUndefined()
  })

  it('an unknown session is not made by it', async () => {
    await postEvent(office.server, { type: 'session_interrupted', sessionId: 'dddddddd-0000-4000-8000-000000000004' })
    expect(session('dddddddd-0000-4000-8000-000000000004')).toBeUndefined()
  })
})

describe('the app tells the server', () => {
  const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')
  it('the lens names a live interrupt to its host (never a replayed one), the host to main, main posts the event', () => {
    const lens = read('electron/chatLens.cjs')
    expect(lens).toMatch(/onInterrupt/)
    // only where an item is read as it was written, not from the history
    const live = lens.slice(lens.indexOf('function onItem('), lens.indexOf('function interrupted('))
    expect(live).toMatch(/interruptSignal\(t\.id\)/)
    expect(read('electron/main.cjs')).toMatch(/type: 'session_interrupted'/)
  })
})
