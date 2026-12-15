/** A notice while the window is away flashes it; however many come, one focus listener stops the flashing */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('widget:alert adds the stop-flashing focus listener once per window', () => {
  const m = readFileSync(join(__dirname, '..', 'electron/main.cjs'), 'utf8')
  const h = m.slice(m.indexOf("ipcMain.on('widget:alert'"), m.indexOf("ipcMain.handle('widget:minimize'"))
  expect(h).toMatch(/if \(!win\.__flashStop\) \{\s*win\.__flashStop = true\s*win\.once\('focus'/)
  expect(h.match(/win\.once\('focus'/g)).toHaveLength(1)
})
