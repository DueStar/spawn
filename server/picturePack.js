/**
 * picturePack.js — every Pokémon picture kept on this PC, downloaded once.
 *
 * Fetching a picture when it is first shown, then decoding and scaling it with pngjs inside the server, stalled
 * the whole app on a dex page full of new pictures (owner, 2026-12-15: "네트워크통해가져오니까 렉이 너무심해").
 * The pack (tools/build-picture-pack.mjs) holds them all already fitted. At start the server downloads it in the
 * background when <runtime>/sprites/.pack does not name this version, unpacks it with the system's tar (Windows
 * 10+ and macOS read zip), moves the files into the same cache folders server/sprites.js serves from, and writes
 * the marker last. Nothing waits for it: until it is in, pictures still come one by one. A failure is tried
 * again at the next start. The pack is Nintendo / The Pokémon Company's art: on its own GitHub release, never in
 * the repository.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** A new pack (new Pokémon, new art) gets a new number: a new release tag and a new marker */
export const PACK_VERSION = 1
export const PACK_KINDS = ['art', 'art-shiny', 'icon', 'items-sv']
export const packName = (v = PACK_VERSION) => `spawn-pictures-${v}.zip`
export const packUrl = (v = PACK_VERSION) => `https://github.com/DueStar/spawn/releases/download/pictures-${v}/${packName(v)}`
const MAX_BYTES = 200 * 1024 * 1024

/** The system's tar: Windows ships bsdtar, which reads zip; so does macOS's */
export function systemUnzip(zip, dest) {
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar'
  return new Promise((resolve, reject) => {
    const t = spawn(tar, ['-xf', zip, '-C', dest], { windowsHide: true, stdio: 'ignore' })
    t.on('error', reject)
    t.on('exit', code => (code === 0 ? resolve() : reject(new Error(`tar exited ${code}`))))
  })
}

/** Does this cache already hold the pack? */
export const hasPack = (cacheDir, version = PACK_VERSION) => {
  try { return readFileSync(join(cacheDir, '.pack'), 'utf8').trim() === String(version) } catch { return false }
}

/**
 * Download and unpack the pack into cacheDir unless it is there. Resolves 'have', 'done' or 'failed' (never
 * throws). fetchImpl and unzip are for tests.
 */
export async function ensurePicturePack({ cacheDir, version = PACK_VERSION, url = packUrl(version), fetchImpl = fetch, unzip = systemUnzip, log = console.log }) {
  if (hasPack(cacheDir, version)) return 'have'
  const tmp = join(cacheDir, '.pack-tmp')
  try {
    rmSync(tmp, { recursive: true, force: true })
    mkdirSync(join(tmp, 'files'), { recursive: true })
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'spawn' } })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    if (Number(res.headers?.get?.('content-length')) > MAX_BYTES) throw new Error('too large')
    const zip = join(tmp, 'pack.zip')
    let got = 0
    const body = Readable.fromWeb(res.body)
    body.on('data', c => { got += c.length; if (got > MAX_BYTES) body.destroy(new Error('too large')) })
    await pipeline(body, createWriteStream(zip))
    await unzip(zip, join(tmp, 'files'))
    const info = JSON.parse(readFileSync(join(tmp, 'files', 'pack.json'), 'utf8'))
    if (info?.version !== version) throw new Error(`pack.json says ${info?.version}`)
    let moved = 0
    for (const kind of PACK_KINDS) {
      const from = join(tmp, 'files', kind)
      if (!existsSync(from)) continue
      mkdirSync(join(cacheDir, kind), { recursive: true })
      for (const f of readdirSync(from)) {
        if (!/^[a-z0-9-]{1,40}\.png$/.test(f)) continue
        // a file being served right now may refuse to be replaced on Windows: the one there is the same picture
        try { renameSync(join(from, f), join(cacheDir, kind, f)); moved++ } catch {}
      }
    }
    writeFileSync(join(cacheDir, '.pack'), `${version}\n`)
    log(`[pictures] pack ${version}: ${moved} pictures`)
    return 'done'
  } catch (err) {
    log(`[pictures] pack ${version} not taken: ${err.message}`)
    return 'failed'
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
