/** Plan 5a, Task 1: tests/visual/diff.mjs compares two shot folders pixel by pixel, no threshold */
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script, no types
import { diffDirs } from './visual/diff.mjs'

function png(dir: string, name: string, w: number, h: number, poke?: [number, number]) {
  const p = new PNG({ width: w, height: h })
  p.data.fill(128)
  if (poke) p.data[(poke[1] * w + poke[0]) * 4] = 0
  writeFileSync(join(dir, name), PNG.sync.write(p))
}

function dirs() {
  const root = mkdtempSync(join(tmpdir(), 'pixdiff-'))
  const a = join(root, 'a'), b = join(root, 'b')
  mkdirSync(a); mkdirSync(b)
  return { root, a, b }
}

describe('diffDirs', () => {
  it('identical folders: nothing', async () => {
    const { a, b } = dirs()
    png(a, 'x.png', 4, 4); png(b, 'x.png', 4, 4)
    expect(await diffDirs(a, b)).toEqual([])
  })
  it('one pixel changed: that file, 1 pixel, and a diff picture when asked', async () => {
    const { root, a, b } = dirs()
    png(a, 'x.png', 4, 4); png(b, 'x.png', 4, 4, [2, 1])
    const out = join(root, 'out')
    expect(await diffDirs(a, b, out)).toEqual([{ file: 'x.png', pixels: 1 }])
    expect(existsSync(join(out, 'x.png'))).toBe(true)
  })
  it('a size change and a file on one side only are reported', async () => {
    const { a, b } = dirs()
    png(a, 'x.png', 4, 4); png(b, 'x.png', 4, 5)
    png(a, 'gone.png', 2, 2)
    png(b, 'new.png', 2, 2)
    const r = await diffDirs(a, b)
    expect(r).toContainEqual({ file: 'x.png', pixels: 0, size: 'mismatch' })
    expect(r).toContainEqual({ file: 'gone.png', pixels: 0, size: 'missing' })
    expect(r).toContainEqual({ file: 'new.png', pixels: 0, size: 'missing' })
    expect(r).toHaveLength(3)
  })
  it('only PNGs count', async () => {
    const { a, b } = dirs()
    writeFileSync(join(a, 'flows.json'), '{}')
    expect(await diffDirs(a, b)).toEqual([])
  })
})
