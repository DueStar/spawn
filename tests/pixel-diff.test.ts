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

describe('shotArgs (regress.mjs: one shot taken again from its file name)', async () => {
  // @ts-expect-error a plain .mjs script, no types
  const { shotArgs } = await import('./visual/regress.mjs')
  it('reads the surface, size, side, text step and language', () => {
    expect(shotArgs('chat-agents-1440x900.png')).toEqual(['--only', 'chat-agents', '--size', '1440x900'])
    expect(shotArgs('session-1100x720-side240.png')).toEqual(['--only', 'session', '--size', '1100x720', '--side', '240'])
    expect(shotArgs('dex-1440x900-ts-xlarge.png')).toEqual(['--only', 'dex', '--size', '1440x900', '--text', 'xlarge'])
    expect(shotArgs('dex-1100x720-ja.png')).toEqual(['--only', 'dex', '--size', '1100x720', '--lang', 'ja'])
    expect(shotArgs('session-work-mac-1440x900.png')).toEqual(['--only', 'session-work-mac', '--size', '1440x900'])
  })
  it('a picture cut to its element keeps its own size: no --size', () => {
    expect(shotArgs('toast-1342x1630.png')).toEqual(['--only', 'toast'])
  })
  it('a file it cannot read: null', () => {
    expect(shotArgs('notes.png')).toBeNull()
  })
})

describe('flowChanges (regress.mjs: a flow failing in the base is still watched)', async () => {
  // @ts-expect-error a plain .mjs script, no types
  const { flowChanges, flowProblems } = await import('./visual/regress.mjs')
  it('a flow that passed and now fails is new; one failing the same way in both is not', () => {
    const base = { a: [], b: ['x is 20px'] }
    const now = { a: ['broke'], b: ['x is 20px'] }
    expect(flowChanges(base, now)).toEqual([{ flow: 'a', lines: ['broke'] }])
  })
  it('a flow failing in the base that fails with a new problem is reported with only the new lines', () => {
    expect(flowChanges({ k: ['old'] }, { k: ['old', 'Timeout 15000ms exceeded'] })).toEqual([{ flow: 'k', lines: ['Timeout 15000ms exceeded'] }])
  })
  it('a flow that passed in the base and is missing now is reported', () => {
    expect(flowChanges({ a: [] }, {})).toEqual([{ flow: 'a', lines: ['(not run)'] }])
  })
  it('reads each flow\'s problems from the harness output', () => {
    const log = '$ shots.mjs --flow k\nspawn 1.10.14\nBAD flow k\n      one\n      two\n\n0 of 1 passed; failed: flow k\n$ shots.mjs --flow p\nok  flow p\n'
    expect(flowProblems(log)).toEqual({ k: ['one', 'two'], p: [] })
  })
})
