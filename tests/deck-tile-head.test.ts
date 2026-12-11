/**
 * The session board's tile header is the main window's (SessionHeader): name (double-click renames), branch, the
 * account (read only), ×. A rename goes to the main window, which runs it as its own header does (the title, and
 * /rename typed into an empty Claude Code prompt row); only from the board window, only for a tile on it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

describe('tile header', () => {
  it('main passes a rename from the board window, for a tile on the board, to the main window', () => {
    const main = read('electron/main.cjs')
    expect(main).toMatch(/ipcMain\.handle\('deck:rename', guard\(\(p, e\) => \{\s*if \(!fromBoard\(e\) \|\| typeof p\?\.id !== 'string' \|\| !board\.state\(\)\.ids\.includes\(p\.id\)\) return \{ ok: false \}/)
    expect(main).toMatch(/widgetWin\.webContents\.send\('deck:rename', \{ id: p\.id, name: String\(p\.name \?\? ''\)\.slice\(0, 40\) \}\)/)
  })
  it('the main window renames as its own header does', () => {
    const w = read('src/Widget.tsx')
    expect(w).toMatch(/bridge\?\.deck\?\.onRename\(\(\{ id, name \}\) => \{[\s\S]{0,200}commitRef\.current\(r, name\)/)
  })
  it('the board uses the main window\'s header', () => {
    const d = read('src/deck/DeckApp.tsx')
    expect(d).toContain('<SessionHeader')
    expect(d).toContain("bridge?.terminals.close(term.id)")
  })
})
