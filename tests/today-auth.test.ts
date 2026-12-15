/**
 * 오늘 할 일 › 인증 필요 › 연결하기: Gmail / Calendar sign in once in Claude Code, which only a live Claude Code can
 * finish (the browser's callback goes to the process that started it; `claude -p` is gone by then). So the button opens
 * a Claude Code tab under the account 오늘 할 일 uses, and `/mcp` is typed there once its prompt row is empty (the
 * same guard as /rename: never into the user's text, never while they type).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

describe('연결하기 for a source that needs signing in', () => {
  it('the board asks for a Claude Code tab under the account it runs on', () => {
    const src = read('src/components/TodayBoard.tsx')
    // (1.13.6: one 연결하기 per account that needs it, several accounts on one board)
    expect(src).toMatch(/new CustomEvent\('spawn:mcp-auth', \{ detail: \{ account, section: s \} \}\)/)
    expect(src).toMatch(/v\.needsAuth\.map\(a =>/)
    // a source with no app at all still goes to claude.ai's connection settings
    expect(src).toContain('bridge?.connections?.openSettings()')
  })
  it('the window opens that tab and queues /mcp for an empty prompt row', () => {
    const w = read('src/Widget.tsx')
    expect(w).toMatch(/window\.addEventListener\('spawn:mcp-auth'/)
    expect(w).toMatch(/bridge\.terminals\.create\(\{ tool: 'claude', account \}\)/)
    expect(w).toMatch(/pendingCommand\.current\.set\(r\.id, '\/mcp'\)/)
    const loop = w.slice(w.indexOf('// queued commands'), w.indexOf('// queued commands') + 1200)
    expect(loop).toMatch(/renameReady\(promptRow\(termText\(id\), termDim\(id\)\)\)/)
    expect(loop).toMatch(/isFree\(r\)/)
  })
})
