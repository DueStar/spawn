/**
 * A shell tab reopened at start keeps its id (as Claude Code and Codex tabs do), so whatever is keyed by it — its
 * place on the session board (electron/deck.cjs matches by session id) — finds it again. Still a fresh shell.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('restoring a shell tab', () => {
  it('asks for the same id back', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'Widget.tsx'), 'utf8')
    expect(src).toContain("if (s.tool === 'shell') { await bridge.terminals.create({ cwd: s.cwd, tool: 'shell', sessionId: s.sessionId }); continue }")
  })
})
