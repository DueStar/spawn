/**
 * The composer's review findings that live in the components: each
 * pinned by what the component renders or does (react-dom/server, node environment), or by its
 * source where only a browser could act it out (the harness flows act them out too).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ControlRow } from '../src/components/chat/ControlRow'
import { UserMessage } from '../src/components/chat/UserMessage'
import { ChatContext } from '../src/components/chat/context'
import { filesOf } from '../src/components/chat/Composer'

const src = (f: string) => readFileSync(join(__dirname, '..', 'src', ...f.split('/')), 'utf8')

/** a DataTransfer as a paste from an office app gives it: text, and a picture of it */
function clipboard(text: string | null, files: { name: string; type: string }[]) {
  const fl = files.map(f => ({ ...f, size: 10 })) as unknown as File[]
  return {
    files: fl,
    items: [],
    getData: (t: string) => (t === 'text/plain' && text !== null ? text : ''),
  } as unknown as DataTransfer
}

describe('m5: a paste of text that also carries a picture of it', () => {
  it('is the text only; a picture with no text (a screenshot) comes in', () => {
    expect(filesOf(clipboard('A1\tB1\n1\t2', [{ name: 'image.png', type: 'image/png' }]), true)).toEqual([])
    expect(filesOf(clipboard(null, [{ name: 'image.png', type: 'image/png' }]), true)).toHaveLength(1)
    expect(filesOf(clipboard('   ', [{ name: 'image.png', type: 'image/png' }]), true)).toHaveLength(1)
    // a drop is never a paste: its files come in
    expect(filesOf(clipboard('x', [{ name: 'a.png', type: 'image/png' }]))).toHaveLength(1)
  })
})

describe('m12: the context meter with no number yet', () => {
  const control = (left: number | null) => ({ model: 'Opus', context: { left, tip: 'tip', label: 'HP' as const }, usage: {} })
  it('says it is not known, never 100', () => {
    const html = renderToStaticMarkup(React.createElement(ControlRow, { control: control(null), mode: null }))
    expect(html).not.toContain('aria-valuenow')
    expect(html).toContain('aria-valuetext')
    const known = renderToStaticMarkup(React.createElement(ControlRow, { control: control(42), mode: null }))
    expect(known).toContain('aria-valuenow="42"')
    expect(known).not.toContain('aria-valuetext')
  })
})

describe('m6: a bubble the record never shows does not float for good', () => {
  it('no "not in the record yet" note (2026-11-23); it goes once the session is idle a while (tests/chat-prompt-blocked.test.ts)', () => {
    const item = { id: 'pending:x', order: 1, at: 0, kind: 'user' as const, text: 'hi', images: 0, pending: 'unconfirmed' as const, local: 'x' }
    const ctx = { id: 'T', onTerminal() {}, onLink() {}, onPath() {}, loadAgent: async () => ({ ok: false }), waitingAgents: [] }
    const html = renderToStaticMarkup(React.createElement(ChatContext.Provider, { value: ctx }, React.createElement(UserMessage, { item, time: null })))
    expect(html).not.toContain('기록에서 아직 보이지 않아요')
    expect(html).toContain('hi')
  })
})

describe('I-5: the side panel while a chat send is in flight', () => {
  const widget = src('Widget.tsx')
  // (the side box that said why is gone)
  it('a pending /rename refused as busy stays pending (never typed into that send)', () => {
    // (1.6.2: and refused as typing, tests/rename-pending.test.ts)
    expect(widget).toMatch(/res\.reason === 'busy' \|\| res\.reason === 'typing'\) && !pendingRename\.current\.has\(id\)\) pendingRename\.current\.set\(id, name\)/)
  })
})

describe('m2 and m11: the composer', () => {
  const composer = src('components/chat/Composer.tsx')
  it('m2: the "/ goes as a command" hint only for text that goes as a command', () => {
    expect(composer).toContain("{!shell && isCommandText(text) && !chips.length ? <div className=\"chat-chint\">")
    expect(composer).not.toContain("text.startsWith('/') ? <div className=\"chat-chint\">")
  })
  it('m11: a mention picked or text inserted is the browser\'s own edit (undo keeps working), the value set only as a fallback', () => {
    expect(composer).toContain("document.execCommand('insertText', false, s)")
    // (a picked file leaves the text for a badge: the typed `@query` is taken out the same way)
    expect(composer).toMatch(/replaceRange\(el, mention\.start, caret, ''\)/)
  })
  it('m7: a send whose page went away is said once as the composer opens', () => {
    expect(composer).toMatch(/chat\.stranded\(id\)\.then\(r => \{ if \(live && r\?\.stranded\) say\(/)
  })
})

describe('a sent picture\'s marker (2026-12-08)', () => {
  const ctx = { id: 'T', onTerminal() {}, onLink() {}, onPath() {}, loadAgent: async () => ({ ok: false }), waitingAgents: [] }
  const html = (text: string, images: number) => renderToStaticMarkup(React.createElement(ChatContext.Provider, { value: ctx }, React.createElement(UserMessage, { item: { id: 'u1', order: 1, at: 0, kind: 'user' as const, text, images }, time: null })))
  it('the bubble never shows Claude Code\'s [Image #n]: the picture shows above it', () => {
    expect(html('what is this? [Image #1]', 1)).not.toContain('[Image #')
    expect(html('what is this? [Image #1]', 1)).toContain('what is this?')
    expect(html('[Image #1] [Image #2]', 2)).not.toContain('chat-bubble')
    // typed by hand with no picture sent: the words stay as typed
    expect(html('see [Image #1] in the doc', 0)).toContain('[Image #1]')
  })
})
