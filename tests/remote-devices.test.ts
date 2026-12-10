/**
 * electron/remoteDevices.cjs — the paired phones: sha256 of the token only, atomic writes,
 * a missing or corrupt file is no devices, lastSeen at most once a minute.
 */
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createDeviceStore, cleanName } = require('../electron/remoteDevices.cjs')

const fresh = () => join(mkdtempSync(join(tmpdir(), 'remote-devices-')), 'remote-devices.json')

describe('createDeviceStore', () => {
  it('adds a device: a base64url token, an 8-hex id, only the hash on disk', () => {
    const file = fresh()
    const store = createDeviceStore({ file, now: () => 1000 })
    const { token, device } = store.add('  Pixel 8  ')
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(device).toEqual({ id: expect.stringMatching(/^[0-9a-f]{8}$/), name: 'Pixel 8', addedAt: 1000 })
    const disk = readFileSync(file, 'utf8')
    expect(disk).not.toContain(token)
    const saved = JSON.parse(disk).devices[0]
    expect(saved.hash).toBe(createHash('sha256').update(token).digest('hex'))
    expect(readdirSync(join(file, '..')).filter(n => n.endsWith('.tmp'))).toEqual([])
  })

  it('cleans names: control chars out, 40 chars at most, Phone when empty', () => {
    expect(cleanName('a\u0000b\u001b[31mc\u007f')).toBe('ab[31mc')
    expect(cleanName('x'.repeat(60))).toHaveLength(40)
    expect(cleanName('   ')).toBe('Phone')
    expect(cleanName(undefined)).toBe('Phone')
    expect(cleanName(42)).toBe('Phone')
  })

  it('checks a token, and survives a reload', () => {
    const file = fresh()
    const store = createDeviceStore({ file })
    const { token, device } = store.add('one')
    expect(store.check(token)).toMatchObject({ id: device.id, name: 'one' })
    expect(store.check(token)).not.toHaveProperty('hash')
    expect(store.check(token + 'x')).toBeNull()
    expect(store.check('')).toBeNull()
    expect(store.check(undefined)).toBeNull()
    const again = createDeviceStore({ file })
    expect(again.check(token)).toMatchObject({ id: device.id })
  })

  it('updates lastSeen at most once a minute', () => {
    const file = fresh()
    let t = 0
    const writes: string[] = []
    const spyFs = { ...fs, renameSync: (a: string, b: string) => { writes.push(b); return fs.renameSync(a, b) } }
    const store = createDeviceStore({ file, now: () => t, fs: spyFs })
    const { token } = store.add('p')
    expect(writes).toHaveLength(1)
    t = 30_000
    store.check(token)
    expect(writes).toHaveLength(1)
    t = 61_000
    expect(store.check(token).lastSeen).toBe(61_000)
    expect(writes).toHaveLength(2)
    expect(JSON.parse(readFileSync(file, 'utf8')).devices[0].lastSeen).toBe(61_000)
  })

  it('lists without hashes and removes', () => {
    const file = fresh()
    const store = createDeviceStore({ file })
    const a = store.add('a')
    const b = store.add('b')
    const list = store.list()
    expect(list.map((d: { name: string }) => d.name)).toEqual(['a', 'b'])
    for (const d of list) expect(d).not.toHaveProperty('hash')
    expect(store.remove(a.device.id)).toBe(true)
    expect(store.remove(a.device.id)).toBe(false)
    expect(store.check(a.token)).toBeNull()
    expect(store.check(b.token)).not.toBeNull()
    expect(createDeviceStore({ file }).list()).toHaveLength(1)
  })

  it('a missing or corrupt file is no devices', () => {
    const missing = fresh()
    expect(existsSync(missing)).toBe(false)
    expect(createDeviceStore({ file: missing }).list()).toEqual([])
    const corrupt = fresh()
    writeFileSync(corrupt, '{not json')
    expect(createDeviceStore({ file: corrupt }).list()).toEqual([])
    writeFileSync(corrupt, JSON.stringify({ devices: [{ id: 'x', hash: 'short' }, null] }))
    expect(createDeviceStore({ file: corrupt }).list()).toEqual([])
  })

  it('uses the injected randomBytes', () => {
    const file = fresh()
    let n = 0
    const randomBytes = (len: number) => Buffer.alloc(len, ++n)
    const store = createDeviceStore({ file, randomBytes })
    const { token, device } = store.add('p')
    expect(token).toBe(Buffer.alloc(32, 1).toString('base64url'))
    expect(device.id).toBe('02020202')
  })
})
