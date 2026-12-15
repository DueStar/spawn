/**
 * sprites.js — Pokémon artwork, fetched on first use and kept on this PC.
 *
 * The artwork is Nintendo / The Pokémon Company's, so it is never part of the
 * repository or the app. Since 1.13.7 the whole set comes once as the picture
 * pack (server/picturePack.js, its own GitHub release); until it is in, or for
 * a picture it lacks, the app first needing a picture downloads
 * the Pokémon HOME render from PokeAPI's public sprites, trims it to its
 * opaque pixels, scales it to fit 128x128 (the same as tools/fetch-pokemon-art.py)
 * and saves it under <runtime dir>/sprites. From then on it is a local file.
 *
 *   GET /sprites/pokemon/art/<id>.png        normal colours
 *   GET /sprites/pokemon/art-shiny/<id>.png  shiny
 *   GET /sprites/pokemon/icon/<id>.png       the Scarlet/Violet box icon (small, facing a little
 *                                            left; pokemondb.net, slugs in pokemon-icons.json): a
 *                                            session in the panel and the terminal tabs. There is no
 *                                            shiny icon. Kept at its own size (never scaled up); when
 *                                            it cannot be had, the HOME artwork is sent instead.
 *   GET /sprites/balls/<id>.png              a Poké Ball: the bundled high-quality art when the
 *                                            build has it, else PokeAPI's small item icon
 *
 * A copy already in the UI folder (a developer's local pack) is served as is.
 * When a picture cannot be had (offline, unknown id) the Poké Ball stand-in is
 * sent instead, and nothing is cached, so it is tried again next time.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

export const SPRITE_SIZE = 128
const SOURCE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home'
export const MAX_ID = 1025
const ICON_SOURCE = 'https://img.pokemondb.net/sprites/scarlet-violet/icon'
export const ICON_SLUGS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pokemon-icons.json'), 'utf8')).slugs
const KINDS = new Set(['art', 'art-shiny', 'icon'])
const PARALLEL = 6
const BALL_ID = /^[a-z]+-ball$/
const BALL_SOURCE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items'
/**
 * The shop's items (src/components/ShopView.tsx): the Scarlet/Violet item art (the same games as the Pokémon's box
 * icons, server/sprites.js /icon), smooth stand-ins where those games have none: the PGL Heart Scale, the Dream World
 * Blue Flute for the Eon Flute, the Exp. Candy L for the Meltan Candy, the bag art of the Leader's Crest. Fetched on
 * first use, trimmed and fitted to ITEM_SIZE so every item shows at one size, kept on this PC (in ITEM_CACHE: a new
 * folder when the art changes, so an old picture is never served); never in the repository (Nintendo's art).
 */
const SV_ITEMS = 'https://www.serebii.net/itemdex/sprites/sv'
export const ITEM_CACHE = 'items-sv'
export const ITEM_ART = {
  'rare-candy': `${SV_ITEMS}/rarecandy.png`,
  'honey': `${SV_ITEMS}/honey.png`,
  'star-piece': `${SV_ITEMS}/starpiece.png`,
  'stardust': `${SV_ITEMS}/stardust.png`,
  'fire-stone': `${SV_ITEMS}/firestone.png`,
  'water-stone': `${SV_ITEMS}/waterstone.png`,
  'thunder-stone': `${SV_ITEMS}/thunderstone.png`,
  'leaf-stone': `${SV_ITEMS}/leafstone.png`,
  'moon-stone': `${SV_ITEMS}/moonstone.png`,
  'sun-stone': `${SV_ITEMS}/sunstone.png`,
  'shiny-stone': `${SV_ITEMS}/shinystone.png`,
  'dusk-stone': `${SV_ITEMS}/duskstone.png`,
  'dawn-stone': `${SV_ITEMS}/dawnstone.png`,
  'oval-stone': `${SV_ITEMS}/ovalstone.png`,
  'razor-claw': `${SV_ITEMS}/razorclaw.png`,
  'razor-fang': `${SV_ITEMS}/razorfang.png`,
  'soothe-bell': `${SV_ITEMS}/soothebell.png`,
  'heart-scale': 'https://www.serebii.net/itemdex/sprites/pgl/heartscale.png',
  'ice-stone': `${SV_ITEMS}/icestone.png`,
  'sweet-apple': `${SV_ITEMS}/sweetapple.png`,
  'tart-apple': `${SV_ITEMS}/tartapple.png`,
  'syrupy-apple': `${SV_ITEMS}/syrupyapple.png`,
  'cracked-pot': `${SV_ITEMS}/crackedpot.png`,
  'unremarkable-teacup': `${SV_ITEMS}/unremarkableteacup.png`,
  'black-augurite': `${SV_ITEMS}/blackaugurite.png`,
  'peat-block': `${SV_ITEMS}/peatblock.png`,
  'auspicious-armor': `${SV_ITEMS}/auspiciousarmor.png`,
  'malicious-armor': `${SV_ITEMS}/maliciousarmor.png`,
  'metal-alloy': `${SV_ITEMS}/metalalloy.png`,
  'leaders-crest': `${BALL_SOURCE}/leaders-crest.png`,
  'meltan-candy': `${SV_ITEMS}/exp.candyl.png`,
  'gimmighoul-coin': `${SV_ITEMS}/gimmighoulcoin.png`,
  'scroll-of-darkness': `${SV_ITEMS}/scrollofdarkness.png`,
  'scroll-of-waters': `${SV_ITEMS}/scrollofwaters.png`,
  'eon-flute': `${BALL_SOURCE}/dream-world/blue-flute.png`,
  'prison-bottle': `${SV_ITEMS}/prisonbottle.png`,
}
export const ITEM_SIZE = 96
/** Item pictures fetched at once (the shop asks for all of them on its first visit) */
const ITEM_FETCHES = 4

/** Where a Pokémon picture comes from (also tools/build-picture-pack.mjs): art, art-shiny or icon */
export function pictureUrl(kind, id) {
  return kind === 'icon'
    ? `${ICON_SOURCE}/${ICON_SLUGS[id]}.png`
    : `${SOURCE}/${kind === 'art-shiny' ? 'shiny/' : ''}${id}.png`
}

/** Crop to the opaque pixels, then scale down (area average) to fit size x size. */
export function fitPng(buffer, size = SPRITE_SIZE) {
  const src = PNG.sync.read(buffer)
  const { width: w, height: h, data } = src
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1 }
  const cw = x1 - x0 + 1
  const ch = y1 - y0 + 1
  const scale = Math.min(1, size / Math.max(cw, ch))
  const ow = Math.max(1, Math.round(cw * scale))
  const oh = Math.max(1, Math.round(ch * scale))
  const out = new PNG({ width: ow, height: oh })
  const step = 1 / scale
  for (let oy = 0; oy < oh; oy++) {
    const sy0 = y0 + oy * step
    const sy1 = Math.min(y0 + ch, sy0 + step)
    for (let ox = 0; ox < ow; ox++) {
      const sx0 = x0 + ox * step
      const sx1 = Math.min(x0 + cw, sx0 + step)
      // Alpha-weighted average of the covered source pixels (no dark fringes)
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const i = (sy * w + sx) * 4
          const al = data[i + 3]
          r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al; n++
        }
      }
      const o = (oy * ow + ox) * 4
      if (a > 0) {
        out.data[o] = Math.round(r / a)
        out.data[o + 1] = Math.round(g / a)
        out.data[o + 2] = Math.round(b / a)
      }
      out.data[o + 3] = n ? Math.round(a / n) : 0
    }
  }
  return PNG.sync.write(out)
}

export function mountSprites(app, { runtimeDir, uiDir, fetchImpl = fetch }) {
  const cacheDir = join(runtimeDir, 'sprites')
  const inflight = new Map()
  let running = 0
  const waiting = []
  const slot = () => new Promise((resolve) => {
    if (running < PARALLEL) { running++; resolve() } else waiting.push(resolve)
  })
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else running--
  }

  async function obtain(kind, id) {
    const file = join(cacheDir, kind, `${id}.png`)
    if (existsSync(file)) return file
    const key = `${kind}/${id}`
    if (inflight.has(key)) return inflight.get(key)
    const job = (async () => {
      await slot()
      try {
        const res = await fetchImpl(pictureUrl(kind, id), { headers: { 'User-Agent': 'spawn' } })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const png = fitPng(Buffer.from(await res.arrayBuffer()))
        mkdirSync(join(cacheDir, kind), { recursive: true })
        const tmp = `${file}.${process.pid}.tmp`
        writeFileSync(tmp, png)
        renameSync(tmp, file)
        return file
      } finally {
        release()
        inflight.delete(key)
      }
    })()
    inflight.set(key, job)
    return job
  }

  app.get('/sprites/pokemon/:kind/:file', async (req, res) => {
    const { kind, file } = req.params
    const m = /^(\d{1,4})\.png$/.exec(file)
    const id = m ? Number(m[1]) : 0
    if (!KINDS.has(kind) || id < 1 || id > MAX_ID || (kind === 'icon' && !ICON_SLUGS[id])) return res.status(404).end()
    res.set('Cache-Control', 'public, max-age=31536000, immutable')
    const local = join(uiDir, 'sprites', 'pokemon', kind, `${id}.png`)
    if (existsSync(local)) return res.type('png').send(readFileSync(local))
    try {
      res.type('png').send(readFileSync(await obtain(kind, id)))
    } catch (err) {
      console.warn(`[sprites] ${kind}/${id}: ${err.message}`)
      // No icon: the HOME artwork of the same Pokémon; no artwork: the Poké Ball stand-in
      res.set('Cache-Control', 'no-store').redirect(302, kind === 'icon' ? `/sprites/pokemon/art/${id}.png` : '/sprites/spawn-ball.png')
    }
  })

  async function obtainBall(id) {
    const file = join(cacheDir, 'balls', `${id}.png`)
    if (existsSync(file)) return file
    const res = await fetchImpl(`${BALL_SOURCE}/${id}.png`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const png = Buffer.from(await res.arrayBuffer())
    PNG.sync.read(png)
    mkdirSync(join(cacheDir, 'balls'), { recursive: true })
    writeFileSync(file, png)
    return file
  }

  // The shop's first visit asks for every item at once: a few fetches at a time, each tried once more
  // (a flaky line or a busy site dropped most of them on 1.13.4's first open)
  let itemSlots = ITEM_FETCHES
  const itemWaiting = []
  const itemSlot = () => (itemSlots > 0 ? (itemSlots--, Promise.resolve()) : new Promise(r => itemWaiting.push(r)))
  const itemDone = () => { const next = itemWaiting.shift(); if (next) next(); else itemSlots++ }
  const itemInFlight = new Map()
  async function fetchItem(url) {
    let last
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchImpl(url)
        if (res.ok) return Buffer.from(await res.arrayBuffer())
        last = new Error(`HTTP ${res.status}`)
        if (res.status === 404) break
      } catch (err) { last = err }
    }
    throw last
  }
  function obtainItem(name) {
    const file = join(cacheDir, ITEM_CACHE, `${name}.png`)
    if (existsSync(file)) return Promise.resolve(file)
    if (!itemInFlight.has(name)) {
      const job = itemSlot().then(() => fetchOneItem(name, file)).finally(() => { itemDone(); itemInFlight.delete(name) })
      itemInFlight.set(name, job)
    }
    return itemInFlight.get(name)
  }
  async function fetchOneItem(name, file) {
    if (existsSync(file)) return file
    const png = fitPng(await fetchItem(ITEM_ART[name]), ITEM_SIZE)
    mkdirSync(join(cacheDir, ITEM_CACHE), { recursive: true })
    writeFileSync(file, png)
    return file
  }
  app.get('/sprites/items/:file', async (req, res) => {
    const m = /^([a-z-]{1,30})\.png$/.exec(req.params.file)
    if (!m || !Object.hasOwn(ITEM_ART, m[1])) return res.status(404).end()
    try {
      res.set('Cache-Control', 'public, max-age=86400').type('png').send(readFileSync(await obtainItem(m[1])))
    } catch (err) {
      console.warn(`[sprites] item ${m[1]}: ${err.message}`)
      res.set('Cache-Control', 'no-store').status(404).end()
    }
  })

  app.get('/sprites/balls/:file', async (req, res) => {
    const m = /^([a-z-]{1,30})\.png$/.exec(req.params.file)
    if (!m || !BALL_ID.test(m[1])) return res.status(404).end()
    res.set('Cache-Control', 'public, max-age=86400')
    const bundled = join(uiDir, 'sprites', 'balls', `${m[1]}.png`)
    if (existsSync(bundled)) return res.type('png').send(readFileSync(bundled))
    try {
      res.type('png').send(readFileSync(await obtainBall(m[1])))
    } catch (err) {
      console.warn(`[sprites] ball ${m[1]}: ${err.message}`)
      res.set('Cache-Control', 'no-store').redirect(302, '/sprites/spawn-ball.png')
    }
  })

  return { obtain, obtainBall, obtainItem, cacheDir }
}
