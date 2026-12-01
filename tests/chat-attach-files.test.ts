/**
 * Any file can go into the composer, not only images: an image is read to a chip (as before), every other file
 * (a PDF …) is its path on disk, a badge over the text, sent as `@path`. Nothing of it is copied.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sortFiles } from '../src/chat/attach'
import DICTS from '../src/locales'

const ROOT = join(__dirname, '..')
const file = (name: string, type = '') => ({ name, type }) as File
const PLAN = 'C:\\Users\\x\\My Docs\\plan.pdf'
const TXT = 'C:\\w\\a.txt'
const paths: Record<string, string> = { 'plan.pdf': PLAN, 'a.txt': TXT }
const pathOf = (f: File) => paths[f.name] ?? ''

describe('sortFiles', () => {
  it('images go as images (even with a path), every other file as its path', () => {
    const out = sortFiles([file('a.png', 'image/png'), file('plan.pdf', 'application/pdf'), file('a.txt', 'text/plain')], pathOf)
    expect(out.images.map(f => f.name)).toEqual(['a.png'])
    expect(out.paths).toEqual([PLAN, TXT])
    expect(out.missing).toBe(0)
  })
  it('a file with no path on disk (a blob from another app) is counted, not added', () => {
    const out = sortFiles([file('blob.pdf', 'application/pdf'), file('plan.pdf')], pathOf)
    expect(out.paths).toEqual([PLAN])
    expect(out.missing).toBe(1)
  })
  it('the same file twice is one', () => {
    expect(sortFiles([file('plan.pdf'), file('plan.pdf')], pathOf).paths).toHaveLength(1)
  })
  it('a type that is not a supported image is a file too (its path), never an image', () => {
    const out = sortFiles([file('a.txt', 'text/plain'), file('a.svg', 'image/svg+xml')], pathOf)
    expect(out.images).toEqual([])
    expect(out.paths).toEqual([TXT])
    expect(out.missing).toBe(1)
  })
})

describe('the composer', () => {
  const src = readFileSync(join(ROOT, 'src', 'components', 'chat', 'Composer.tsx'), 'utf8')
  it('the picker takes any file; the button says files', () => {
    expect(src).not.toMatch(/accept="image\//)
    expect(src).toMatch(/t\('파일 붙이기'\)/)
    expect(src).not.toMatch(/t\('이미지 붙이기'\)/)
  })
  it('a non-image goes through the path, into the badges; a shell takes none', () => {
    expect(src).toMatch(/sortFiles\(/)
    expect(src).toMatch(/pathForFile/)
    expect(src).toMatch(/셸에는 파일을 붙일 수 없어요/)
    expect(src).not.toMatch(/say\(\{ key: 'PNG, JPEG, GIF, WebP 이미지만 붙일 수 있어요' \}\)/)
  })
  it('every new string in en and ja', () => {
    for (const k of ['파일 붙이기', '파일의 위치를 알 수 없어서 붙이지 못했어요', '셸에는 파일을 붙일 수 없어요']) {
      expect(DICTS.en[k] ?? null, `en: ${k}`).not.toBeNull()
      expect(DICTS.ja[k] ?? null, `ja: ${k}`).not.toBeNull()
    }
  })
})
