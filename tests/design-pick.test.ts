/**
 * electron/designPick.cjs — 디자인 모드: what a picked element becomes in the session (a short block the user then
 * writes their request under), what a pick may carry, and which pages the window opens.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const D = require('../electron/designPick.cjs')

const PICK = {
  url: 'http://localhost:3000/pricing',
  selector: 'main > section.hero > h1.title',
  size: { w: 640.4, h: 96 },
  styles: { 'font-size': '48px', 'font-weight': '600', color: 'rgb(17, 17, 17)' },
  html: '<h1 class="title">Simple pricing</h1>',
  text: 'Simple pricing',
}

describe('sanitizePick', () => {
  it('keeps the known fields, capped; drops the rest', () => {
    const p = D.sanitizePick({ ...PICK, html: 'x'.repeat(5000), selector: 's'.repeat(900), extra: 'no', styles: { ...PICK.styles, evil: 'x'.repeat(500), 'bad key!': 'v' } })
    expect(p.html.length).toBeLessThanOrEqual(1500)
    expect(p.selector.length).toBeLessThanOrEqual(300)
    expect(p).not.toHaveProperty('extra')
    expect(p.styles['font-size']).toBe('48px')
    expect(p.styles).not.toHaveProperty('bad key!')
    expect(p.styles.evil.length).toBeLessThanOrEqual(120)
    expect(p.size).toEqual({ w: 640, h: 96 })
  })
  it('not an object, or no selector: null', () => {
    expect(D.sanitizePick(null)).toBeNull()
    expect(D.sanitizePick({ url: 'http://x' })).toBeNull()
  })
  it('a url that is not http(s) is dropped', () => {
    expect(D.sanitizePick({ ...PICK, url: 'file:///C:/secret' }).url).toBe('')
  })
})

describe('pickText', () => {
  it('a short block: the page, the element, its size, its styles and its HTML; ends with a blank line to write under', () => {
    const s = D.pickText(D.sanitizePick(PICK), 'ko')
    expect(s).toContain('http://localhost:3000/pricing')
    expect(s).toContain('main > section.hero > h1.title')
    expect(s).toContain('640×96')
    expect(s).toContain('font-size: 48px')
    expect(s).toContain('<h1 class="title">Simple pricing</h1>')
    expect(s.endsWith('\n\n')).toBe(true)
  })
  it('in the app language', () => {
    expect(D.pickText(D.sanitizePick(PICK), 'en')).toMatch(/^\[Design mode\]/)
    expect(D.pickText(D.sanitizePick(PICK), 'ko')).toMatch(/^\[디자인 모드\]/)
    expect(D.pickText(D.sanitizePick(PICK), 'ja')).toMatch(/^\[デザインモード\]/)
  })
})

describe('designUrl', () => {
  it('http(s) only; a bare host:port becomes http', () => {
    expect(D.designUrl('localhost:5173')).toBe('http://localhost:5173/')
    expect(D.designUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(D.designUrl('file:///C:/x.html')).toBeNull()
    expect(D.designUrl('javascript:alert(1)')).toBeNull()
    expect(D.designUrl('')).toBeNull()
  })
})

describe('the picker in the window', () => {
  const src = readFileSync(join(__dirname, '..', 'electron', 'designPreload.cjs'), 'utf8')
  it('is the window\'s own preload: sends only design:picked, exposes nothing to the page', () => {
    expect(src).toContain("ipcRenderer.send('design:picked'")
    expect(src).not.toContain('contextBridge')
  })
  it('main opens it sandboxed, isolated, with no node, and takes picks only from that window', () => {
    const main = readFileSync(join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')
    expect(main).toMatch(/designWin = new BrowserWindow\([\s\S]{0,600}sandbox: true[\s\S]{0,200}preload: DESIGN_PRELOAD/)
    expect(main).toMatch(/ipcMain\.on\('design:picked', \(event, raw\) => \{\s*if \(!designWin \|\| designWin\.isDestroyed\(\) \|\| event\.sender !== designWin\.webContents\) return/)
  })
})
