/**
 * The portfolio's screen archive is taken with every published release (2026-11-30: it had stopped at 11-19 because
 * it ran only when a session remembered to). scripts/portfolio-archive.mjs names the shots as the archive does,
 * shoots only harness surfaces that exist, and release.mjs runs it after the release without ever failing it.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script
import { STANDARD, archiveName, today } from '../scripts/portfolio-archive.mjs'

const shots = readFileSync(new URL('../tests/visual/shots.mjs', import.meta.url), 'utf8')
const release = readFileSync(new URL('../scripts/release.mjs', import.meta.url), 'utf8')

describe('portfolio archive', () => {
  it('names a shot date_screen[_state]_vversion', () => {
    expect(archiveName('2026-11-30', '도감', undefined, '1.10.20')).toBe('2026-11-30_도감_v1.10.20.png')
    expect(archiveName('2026-11-30', '세션-채팅', '변경사항패널', '1.10.20')).toBe('2026-11-30_세션-채팅_변경사항패널_v1.10.20.png')
    expect(today(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
  it('every standard screen is a harness surface (a -work one where the harness has it)', () => {
    for (const [id] of STANDARD as [string][]) {
      const base = id.replace(/-work$/, '')
      expect(shots, id).toMatch(new RegExp(`(^|[\\s'])${base}[':]`, 'm'))
      if (id.endsWith('-work')) expect(shots).toMatch(new RegExp(`const WORK = \\[[^\\]]*'${base}'`))
    }
  })
  it('the harness shoots at a desktop size and pixel ratio when asked', () => {
    expect(shots).toMatch(/else if \(a === '--viewport'\)/)
    expect(shots).toMatch(/deviceScaleFactor: opts\.scale \?\? 1/)
  })
  it('release.mjs runs it after a published release, and its failure never fails the release', () => {
    const at = release.indexOf("'portfolio-archive.mjs'")
    expect(at).toBeGreaterThan(release.indexOf("run('gh', ['release', 'create'"))
    expect(release.slice(at - 300, at)).toMatch(/try \{/)
    expect(release.slice(at, at + 400)).not.toMatch(/process\.exit/)
  })
})
