/**
 * Pixel diff of two shot folders (plan 5a): every PNG compared RGBA for RGBA, no threshold.
 *
 *   node tests/visual/diff.mjs <before> <after> [--out <dir>]
 *
 * Prints one line per file that differs (pixels, or a size change, or a file on one side only),
 * writes a diff picture per differing file into --out (the after picture greyed, changed pixels red),
 * exits 1 when anything differs.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const pngs = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png')) : [])

/** @returns {Promise<{ file: string, pixels: number, size?: 'mismatch' | 'missing' }[]>} */
export async function diffDirs(before, after, out) {
  const a = new Set(pngs(before)), b = new Set(pngs(after))
  const names = [...new Set([...a, ...b])].sort()
  const result = []
  for (const file of names) {
    if (!a.has(file) || !b.has(file)) { result.push({ file, pixels: 0, size: 'missing' }); continue }
    const pa = PNG.sync.read(readFileSync(join(before, file)))
    const pb = PNG.sync.read(readFileSync(join(after, file)))
    if (pa.width !== pb.width || pa.height !== pb.height) { result.push({ file, pixels: 0, size: 'mismatch' }); continue }
    let pixels = 0
    const pic = out ? new PNG({ width: pb.width, height: pb.height }) : null
    for (let i = 0; i < pa.data.length; i += 4) {
      const same = pa.data[i] === pb.data[i] && pa.data[i + 1] === pb.data[i + 1] && pa.data[i + 2] === pb.data[i + 2] && pa.data[i + 3] === pb.data[i + 3]
      if (!same) pixels++
      if (pic) {
        if (same) { const g = Math.round((pb.data[i] + pb.data[i + 1] + pb.data[i + 2]) / 3 * 0.3 + 160); pic.data[i] = pic.data[i + 1] = pic.data[i + 2] = g }
        else { pic.data[i] = 255; pic.data[i + 1] = 0; pic.data[i + 2] = 0 }
        pic.data[i + 3] = 255
      }
    }
    if (pixels) {
      result.push({ file, pixels })
      if (pic) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, file), PNG.sync.write(pic)) }
    }
  }
  return result
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const o = args.indexOf('--out')
  const out = o >= 0 ? args.splice(o, 2)[1] : undefined
  const [before, after] = args
  if (!before || !after) { console.error('usage: node tests/visual/diff.mjs <before> <after> [--out <dir>]'); process.exit(2) }
  const r = await diffDirs(before, after, out)
  for (const d of r) console.log(d.size ? `${d.file}: ${d.size === 'missing' ? 'on one side only' : 'size changed'}` : `${d.file}: ${d.pixels} px`)
  console.log(r.length ? `${r.length} file(s) differ` : `same: ${pngs(before).length} file(s)`)
  process.exit(r.length ? 1 : 0)
}
