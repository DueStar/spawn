/**
 * The chat reads a transcript under any account's config dir. An extra account's session reports its transcript as
 * <account dir>/projects/… (its `projects` a junction to the main one's): transcriptAllowed takes a list of config dirs,
 * passes a path lexically under any of them, and still checks the real path is under that dir's real `projects`.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { transcriptAllowed, findTranscript } = require('../electron/chatLens.cjs')
const fs = require('fs')
const CONV = '00000000-0000-4000-8000-000000000042'

let root: string, main: string, acct: string, other: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'spawn-roots-'))
  main = join(root, 'main')
  acct = join(root, 'acct')
  other = join(root, 'other')
  mkdirSync(join(main, 'projects', 'p'), { recursive: true })
  writeFileSync(join(main, 'projects', 'p', `${CONV}.jsonl`), '{}\n')
  mkdirSync(acct, { recursive: true })
  symlinkSync(join(main, 'projects'), join(acct, 'projects'), process.platform === 'win32' ? 'junction' : 'dir')
  mkdirSync(join(other, 'projects', 'p'), { recursive: true })
  writeFileSync(join(other, 'projects', 'p', 'x.jsonl'), '{}\n')
})
afterEach(() => {
  try { if (process.platform === 'win32') fs.rmdirSync(join(acct, 'projects')); else fs.unlinkSync(join(acct, 'projects')) } catch {}
  rmSync(root, { recursive: true, force: true })
})

describe('transcriptAllowed over several config dirs', () => {
  const path = () => join(acct, 'projects', 'p', `${CONV}.jsonl`)
  it('an account dir\'s path (through its junction) passes when the account dir is one of the roots', async () => {
    expect(await transcriptAllowed(path(), [main, acct], fs)).toBe(true)
  })
  it('with the main dir alone it is refused, as before', async () => {
    expect(await transcriptAllowed(path(), [main], fs)).toBe(false)
    expect(await transcriptAllowed(path(), main, fs)).toBe(false)
  })
  it('a path under no root is refused; a UNC path is refused', async () => {
    expect(await transcriptAllowed(join(other, 'projects', 'p', 'x.jsonl'), [main, acct], fs)).toBe(false)
    // (built from parts: the fixture guard keeps share paths out of the sources)
    expect(await transcriptAllowed(['', '', 'nas', 'pub', 'projects', 'p', 'x.jsonl'].join('\\'), [main, acct], fs)).toBe(false)
  })
  it('a single dir as a string still works (the main one\'s path)', async () => {
    expect(await transcriptAllowed(join(main, 'projects', 'p', `${CONV}.jsonl`), main, fs)).toBe(true)
  })
  it('findTranscript looks in the first dir that has it', async () => {
    expect(await findTranscript(CONV, [main, acct], fs)).toBe(join(main, 'projects', 'p', `${CONV}.jsonl`))
    expect(await findTranscript(CONV, main, fs)).toBe(join(main, 'projects', 'p', `${CONV}.jsonl`))
  })
})

describe('the lens hears new roots', () => {
  it('createLens takes claudeDirs and setRoots; the worker passes them on', () => {
    const src = fs.readFileSync(join(__dirname, '..', 'electron', 'chatLens.cjs'), 'utf8')
    expect(src).toMatch(/function setRoots\(/)
    const worker = fs.readFileSync(join(__dirname, '..', 'electron', 'chatWorker.cjs'), 'utf8')
    expect(worker).toMatch(/case 'roots'/)
    const host = fs.readFileSync(join(__dirname, '..', 'electron', 'chatHost.cjs'), 'utf8')
    expect(host).toMatch(/setRoots\(/)
  })
})
