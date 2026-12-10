'use strict'

/**
 * remoteDevices.cjs — the phones paired with phone access (설정 › 폰에서 쓰기):
 * one JSON file `{ devices: [{ id, name, hash, addedAt, lastSeen }] }` in userData.
 *
 * A device's token is shown once, at pairing, and only its sha256 is kept; a check
 * hashes what the phone sent and compares the two with timingSafeEqual. A missing or
 * corrupt file is no devices (the phones pair again). Writes go to a tmp file first
 * and are renamed over the real one, so a crash never leaves half a file.
 */

const crypto = require('crypto')
const path = require('path')

const NAME_MAX = 40
const SEEN_EVERY_MS = 60 * 1000

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')

/** A device name as asked for: trimmed, no control characters, at most 40 chars, 'Phone' when empty. */
function cleanName(name) {
  const s = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim() : ''
  return Array.from(s).slice(0, NAME_MAX).join('').trim() || 'Phone'
}

function createDeviceStore({ file, fs = require('fs'), now = Date.now, randomBytes = require('crypto').randomBytes } = {}) {
  if (typeof file !== 'string' || !file) throw new Error('createDeviceStore: a file is needed')

  function load() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      const list = data && Array.isArray(data.devices) ? data.devices : []
      return list.filter(d => d && typeof d.id === 'string' && typeof d.hash === 'string' && /^[0-9a-f]{64}$/.test(d.hash))
    } catch {
      return []
    }
  }

  let devices = load()

  function save() {
    const tmp = `${file}.${process.pid}.tmp`
    try { fs.mkdirSync(path.dirname(file), { recursive: true }) } catch { /* the rename says if it is missing */ }
    fs.writeFileSync(tmp, JSON.stringify({ devices }, null, 2), 'utf8')
    fs.renameSync(tmp, file)
  }

  const pub = (d) => ({ id: d.id, name: d.name, addedAt: d.addedAt, lastSeen: d.lastSeen })

  function add(name) {
    const token = randomBytes(32).toString('base64url')
    let id
    do { id = randomBytes(4).toString('hex') } while (devices.some(d => d.id === id))
    const at = now()
    const device = { id, name: cleanName(name), hash: sha256(token), addedAt: at, lastSeen: at }
    devices.push(device)
    save()
    return { token, device: { id, name: device.name, addedAt: at } }
  }

  /** The device a token belongs to, or null. Every stored hash is compared (no early exit on a match). */
  function check(token) {
    if (typeof token !== 'string' || !token || token.length > 200) return null
    const got = Buffer.from(sha256(token), 'hex')
    let found = null
    for (const d of devices) {
      const want = Buffer.from(d.hash, 'hex')
      if (want.length === got.length && crypto.timingSafeEqual(want, got) && !found) found = d
    }
    if (!found) return null
    const at = now()
    if (!(at - (found.lastSeen || 0) < SEEN_EVERY_MS)) {
      found.lastSeen = at
      try { save() } catch { /* lastSeen is a nicety */ }
    }
    return pub(found)
  }

  function list() {
    return devices.map(pub)
  }

  function remove(id) {
    const i = devices.findIndex(d => d.id === id)
    if (i < 0) return false
    devices.splice(i, 1)
    save()
    return true
  }

  return { add, check, list, remove }
}

module.exports = { createDeviceStore, cleanName }
