/** The picture pack (server/picturePack.js): downloaded once into the sprite cache, marker last */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { ensurePicturePack, hasPack, packUrl } from '../server/picturePack.js'

const okBody = () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })
/** a fake unzip: lays out what the real zip holds */
const fakeUnzip = (version = 1, files: Record<string, string> = { 'art/1.png': 'A', 'art-shiny/1.png': 'S', 'icon/25.png': 'I', 'items-sv/rare-candy.png': 'C', 'evil/x.png': 'X' }) =>
  async (_zip: string, dest: string) => {
    writeFileSync(join(dest, 'pack.json'), JSON.stringify({ version }))
    for (const [p, v] of Object.entries(files)) {
      mkdirSync(join(dest, p, '..'), { recursive: true })
      writeFileSync(join(dest, p), v)
    }
  }
const fresh = () => mkdtempSync(join(tmpdir(), 'pack-'))

describe('ensurePicturePack', () => {
  it('moves the pictures into the cache folders and writes the marker last', async () => {
    const cacheDir = fresh()
    const urls: string[] = []
    const r = await ensurePicturePack({ cacheDir, fetchImpl: async (u: string) => { urls.push(u); return okBody() }, unzip: fakeUnzip(), log: () => {} })
    expect(r).toBe('done')
    expect(urls).toEqual([packUrl(1)])
    expect(readFileSync(join(cacheDir, 'art', '1.png'), 'utf8')).toBe('A')
    expect(readFileSync(join(cacheDir, 'art-shiny', '1.png'), 'utf8')).toBe('S')
    expect(readFileSync(join(cacheDir, 'icon', '25.png'), 'utf8')).toBe('I')
    expect(readFileSync(join(cacheDir, 'items-sv', 'rare-candy.png'), 'utf8')).toBe('C')
    expect(existsSync(join(cacheDir, 'evil'))).toBe(false)
    expect(existsSync(join(cacheDir, '.pack-tmp'))).toBe(false)
    expect(hasPack(cacheDir)).toBe(true)
  })
  it('does nothing once the pack is in', async () => {
    const cacheDir = fresh()
    writeFileSync(join(cacheDir, '.pack'), '1\n')
    let asked = 0
    expect(await ensurePicturePack({ cacheDir, fetchImpl: async () => { asked++; return okBody() }, unzip: fakeUnzip(), log: () => {} })).toBe('have')
    expect(asked).toBe(0)
  })
  it('a failed download, a wrong pack or a broken zip leaves no marker (tried again next start)', async () => {
    for (const [fetchImpl, unzip] of [
      [async () => new Response('no', { status: 404 }), fakeUnzip()],
      [async () => { throw new Error('offline') }, fakeUnzip()],
      [async () => okBody(), fakeUnzip(2)],
      [async () => okBody(), async () => { throw new Error('tar exited 1') }],
    ] as const) {
      const cacheDir = fresh()
      const lines: string[] = []
      expect(await ensurePicturePack({ cacheDir, fetchImpl: fetchImpl as any, unzip: unzip as any, log: (l: string) => lines.push(l) })).toBe('failed')
      expect(hasPack(cacheDir)).toBe(false)
      expect(existsSync(join(cacheDir, '.pack-tmp'))).toBe(false)
      expect(lines[0]).toMatch(/^\[pictures\] pack 1 not taken: /)
    }
  })
  it('a picture already in the cache is replaced by the pack copy', async () => {
    const cacheDir = fresh()
    mkdirSync(join(cacheDir, 'art'), { recursive: true })
    writeFileSync(join(cacheDir, 'art', '1.png'), 'old')
    await ensurePicturePack({ cacheDir, fetchImpl: async () => okBody(), unzip: fakeUnzip(), log: () => {} })
    expect(readFileSync(join(cacheDir, 'art', '1.png'), 'utf8')).toBe('A')
  })
  it('the server starts it in the background, not under tests', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(src).toMatch(/if \(!process\.env\.VITEST && process\.env\.SPAWN_PICTURE_PACK !== '0'\) \{\s+setTimeout\(\(\) => \{ void ensurePicturePack\(\{ cacheDir: join\(RUNTIME_DIR, 'sprites'\) \}\) \}, 15_000\)\.unref\(\)/)
  })
})
