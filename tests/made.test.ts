/** 만든 것: what a transcript line gives (electron/madeScan.cjs), and the list, ★ and opening (electron/made.cjs) */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { madeTakes, madeText } from '../src/made'

const require = createRequire(import.meta.url)
const S = require('../electron/madeScan.cjs')
const { createMade } = require('../electron/made.cjs')
const says = (text: string, timestamp = '2026-12-28T01:00:00Z') => JSON.stringify({ type: 'assistant', timestamp, cwd: 'C:\\w\\shop', message: { content: [{ type: 'text', text }] } })
const result = (o: unknown) => JSON.stringify({ type: 'user', timestamp: '2026-12-28T01:00:00Z', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: JSON.stringify(o) }] }] } })

describe('links in a reply', () => {
  it('ends where the link does: a particle, a bracket, bold', () => {
    expect(S.fromText('[데스크](http://127.0.0.1:4176/desk.html)입니다, **https://a.github.io/x/**에서')).toEqual([
      { kind: 'local', url: 'http://localhost:4176/desk.html', title: '데스크' }, { kind: 'site', url: 'https://a.github.io/x', title: undefined }])
  })
  it('research links and claude-mem\'s page are not made things', () => {
    expect(S.fromText('https://techcrunch.com/a.html http://localhost:37777/restart https://claude.ai/settings')).toEqual([])
  })
  it('.html paths', () => {
    expect(S.fromText('`C:\\w\\한글 폴더\\index.html`').map((i: { url: string }) => i.url)).toEqual(['C:\\w\\한글 폴더\\index.html'])
  })
})

describe('publishing an artifact', () => {
  it('its answer is kept with its title; a list of artifacts is not', () => {
    const one = { url: 'https://claude.ai/artifact/Abc', title: '시안', seq: 1 }
    expect(S.readLine(result(one)).items).toMatchObject([{ kind: 'artifact', url: one.url, title: '시안' }])
    expect(S.readLine(result({ artifacts: [one] })).items).toEqual([])
  })
})

describe('an artifact without a title', () => {
  it('takes it from a list, and shows its link\'s end otherwise', () => {
    expect(S.readLine(result({ artifacts: [{ url: 'https://claude.ai/artifact/Abc', title: '시안' }] })).names).toEqual([['https://claude.ai/artifact/Abc', '시안']])
    expect(madeText({ kind: 'artifact', url: 'https://claude.ai/artifact/Abc123456', title: null }).where).toBe('claude.ai · …123456')
  })
})

describe('the list', () => {
  let dir: string
  const conv = '11111111-1111-4111-8111-111111111111', old = '22222222-2222-4222-8222-222222222222'
  const opened: string[] = []
  const make = () => {
    let on: (m: unknown) => void = () => {}
    const makeWorker = () => ({ on: (e: string, f: (m: unknown) => void) => { if (e === 'message') on = f }, postMessage: ({ id, args }: { id: number; args: unknown }) => queueMicrotask(() => on({ id, ok: true, list: S.scan(args) })) })
    return createMade({ userDataDir: dir, projectsDir: join(dir, 'projects'), open: () => [{ id: 't1', conv }], makeWorker, isUp: async (p: number) => p === 5173, openUrl: async (u: string) => { opened.push(u) }, openFile: async () => {}, showFile: () => {} })
  }
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'spawn-made-')); mkdirSync(join(dir, 'projects', 'p'), { recursive: true }); opened.length = 0 })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const file = (c: string) => join(dir, 'projects', 'p', `${c}.jsonl`)

  it('open sessions keep a server that is off, past ones do not; one page once; missing files left out', async () => {
    writeFileSync(file(conv), says('http://localhost:5173/a?x=1 http://localhost:5173/a?x=2 http://localhost:9999 C:\\none\\x.html') + '\n')
    writeFileSync(file(old), says('http://localhost:9999') + '\n')
    const r = await make().list()
    expect(r.sessions).toHaveLength(1)
    expect(r.sessions[0]).toMatchObject({ tab: 't1', folder: 'shop' })
    expect(r.sessions[0].items.map((i: { url: string; up: boolean }) => [i.url, i.up])).toEqual([['http://localhost:5173/a?x=2', true], ['http://localhost:9999', false]])
  })
  it('reads on from where it stopped, a half-written line next time', async () => {
    writeFileSync(file(conv), says('http://localhost:5173/a') + '\n')
    const m = make()
    await m.list()
    const next = says('http://localhost:5173/b')
    appendFileSync(file(conv), next.slice(0, 40))
    expect((await m.list()).sessions[0].items).toHaveLength(1)
    appendFileSync(file(conv), next.slice(40) + '\n')
    expect((await m.list()).sessions[0].items).toHaveLength(2)
  })
  it('★ outlives the session and a restart; hidden ones go and come back; only listed links open', async () => {
    writeFileSync(file(conv), says('http://localhost:5173/a http://localhost:5173/b') + '\n')
    const m = make()
    const [a, b] = (await m.list()).sessions[0].items
    expect(m.mark(a.key, 'pin') && m.mark(b.key, 'hide')).toBe(true)
    expect(await m.go(a.key)).toBe(true)
    expect(await m.go('https://evil.example')).toBe(false)
    expect(m.mark('https://evil.example', 'pin')).toBe(false)
    expect(opened).toEqual([a.url])
    rmSync(file(conv))
    const again = make()
    expect(await again.list()).toMatchObject({ pins: [{ key: a.key, pinned: true }], sessions: [], hidden: 1 })
    again.mark('', 'unhide-all')
    expect(JSON.parse(readFileSync(join(dir, 'made-marks.json'), 'utf8')).hidden).toEqual({})
  })
})

describe('the drawer', () => {
  it('names', () => {
    expect(madeText({ kind: 'local', url: 'http://localhost:5190/#/dot', title: null })).toEqual({ name: ':5190#/dot', where: '' })
    expect(madeText({ kind: 'file', url: 'C:\\a\\b\\cart\\index.html', title: null })).toEqual({ name: 'cart', where: 'b/cart/index.html' })
  })
  it('takes room only where the session keeps enough', () => {
    expect([madeTakes(true, 280, 1440), madeTakes(true, 280, 1000), madeTakes(false, 280, 1440)]).toEqual([280, 0, 0])
  })
})
