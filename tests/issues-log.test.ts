import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error plain CJS
import { createIssues, clean, MAX_TEXT } from '../electron/issues.cjs'
import { digest } from '../tools/issues-digest.mjs'

describe('issues kept for the next session', () => {
  it('the same trouble again adds to its count; numbers and ids do not make it new', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'iss-')), 'issues.jsonl')
    let t = 1000
    const iss = createIssues(file, { version: '1.13.0', now: () => t, home: 'C:\\Users\\me' })
    iss.note('page', 'TypeError: x is undefined at row 12', 'index.js:40')
    t = 2000
    iss.note('page', 'TypeError: x is undefined at row 99', 'index.js:40')
    iss.note('server', 'EADDRINUSE 3334')
    iss.flush()
    const rows = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    expect(rows).toHaveLength(2)
    expect(rows.find(r => r.source === 'page')).toMatchObject({ count: 2, firstAt: 1000, lastAt: 2000, version: '1.13.0' })
    // read back on the next start
    const again = createIssues(file, { now: () => 3000 })
    again.note('server', 'EADDRINUSE 3335'); again.flush()
    expect(readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(r => r.source === 'server').count).toBe(2)
  })
  it('the home folder, the token and long text are cut', () => {
    const s = clean('failed C:\\Users\\me\\proj\\a.ts http://x/#token=abc ' + 'y'.repeat(500), 'C:\\Users\\me')
    expect(s).toContain('~\\proj\\a.ts')
    expect(s).not.toContain('abc')
    expect(s.length).toBeLessThanOrEqual(MAX_TEXT)
  })
  it('the digest lists what is new or seen again since the mark, most frequent first', () => {
    const e = [
      { sig: 'a', source: 'page', text: 'A', count: 1, firstAt: 10, lastAt: 10, version: '1' },
      { sig: 'b', source: 'server', text: 'B', count: 5, firstAt: 1, lastAt: 30, version: '1' },
      { sig: 'c', source: 'ipc', where: 'game:buy', text: 'C', count: 9, firstAt: 25, lastAt: 40, version: '1' },
    ]
    const out = digest(e, 20)
    expect(out).not.toContain(': A')
    expect(out.indexOf('[ipc game:buy] ×9 (new')).toBeLessThan(out.indexOf('[server] ×5 (again'))
    expect(digest(e, 50)).toBe('')
  })
})
