#!/usr/bin/env node
/**
 * build-picture-pack.mjs — the picture pack (server/picturePack.js): every Pokémon's art, shiny art and box
 * icon and the shop's items, already trimmed and fitted (server/sprites.js fitPng), in one zip that the app
 * downloads once. Nintendo / The Pokémon Company's art: the zip goes on its own GitHub release
 * (pictures-<n>), never into the repository.
 *
 *   node tools/build-picture-pack.mjs [--seed <dir>]
 *
 * Work and output in tools/_cache/picture-pack/ (resumable: a picture already there is kept). --seed copies a
 * runtime cache first (default ~/.spawn/sprites: the same processing), so only what is missing is fetched.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ICON_SLUGS, ITEM_ART, ITEM_CACHE, ITEM_SIZE, MAX_ID, fitPng, pictureUrl } from '../server/sprites.js'
import { PACK_KINDS, PACK_VERSION, packName } from '../server/picturePack.js'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const work = join(root, 'tools', '_cache', 'picture-pack')
const dir = join(work, 'files')
const seedAt = process.argv.indexOf('--seed')
const seed = seedAt > 0 ? process.argv[seedAt + 1] : join(homedir(), '.spawn', 'sprites')
const PARALLEL = 4
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// Seed: the runtime cache holds the same fitted files
for (const kind of PACK_KINDS) {
  mkdirSync(join(dir, kind), { recursive: true })
  const from = join(seed, kind)
  if (!existsSync(from)) continue
  for (const f of readdirSync(from)) {
    if (!f.endsWith('.png') || existsSync(join(dir, kind, f))) continue
    if (statSync(join(from, f)).size > 0) copyFileSync(join(from, f), join(dir, kind, f))
  }
}

// Everything the pack should hold
const jobs = []
for (let id = 1; id <= MAX_ID; id++) {
  jobs.push({ kind: 'art', name: `${id}.png`, url: pictureUrl('art', id) })
  jobs.push({ kind: 'art-shiny', name: `${id}.png`, url: pictureUrl('art-shiny', id) })
  if (ICON_SLUGS[id]) jobs.push({ kind: 'icon', name: `${id}.png`, url: pictureUrl('icon', id) })
}
for (const [name, url] of Object.entries(ITEM_ART)) jobs.push({ kind: ITEM_CACHE, name: `${name}.png`, url, size: ITEM_SIZE })
const todo = jobs.filter(j => !existsSync(join(dir, j.kind, j.name)))
console.log(`${jobs.length} pictures, ${jobs.length - todo.length} already here, fetching ${todo.length}`)

const failed = []
let done = 0
async function one(j) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(j.url, { headers: { 'User-Agent': 'spawn' } })
      if (res.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      writeFileSync(join(dir, j.kind, j.name), fitPng(Buffer.from(await res.arrayBuffer()), j.size))
      return
    } catch (err) {
      if (err.final || attempt === 2) { failed.push(`${j.kind}/${j.name}: ${err.message}`); return }
      await sleep(1500 * (attempt + 1))
    }
  }
}
const queue = [...todo]
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let j = queue.shift(); j; j = queue.shift()) {
    await one(j)
    if (++done % 100 === 0) console.log(`  ${done}/${todo.length}`)
  }
}))
if (failed.length) console.log(`${failed.length} could not be had (the app fetches those one by one):\n  ${failed.slice(0, 20).join('\n  ')}`)

// The zip: pack.json says which pack it is (the app checks it before taking the files)
const counts = Object.fromEntries(PACK_KINDS.map(k => [k, readdirSync(join(dir, k)).filter(f => f.endsWith('.png')).length]))
writeFileSync(join(dir, 'pack.json'), JSON.stringify({ version: PACK_VERSION, counts }, null, 2) + '\n')
const zip = join(work, packName())
rmSync(zip, { force: true })
const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar'
const r = spawnSync(tar, ['-a', '-c', '-f', zip, '-C', dir, 'pack.json', ...PACK_KINDS], { stdio: 'inherit' })
if (r.status !== 0) { console.error('zip failed'); process.exit(1) }
console.log(`${zip}  ${(statSync(zip).size / 1048576).toFixed(1)} MB  ${JSON.stringify(counts)}`)
