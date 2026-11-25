/**
 * The regression set in one command (plan 5a): every shot and every flow of the harness, kept in a folder,
 * and compared with an earlier folder pixel by pixel.
 *
 *   npx vite build
 *   node tests/visual/regress.mjs --out <dir> [--compare <baseDir>] [--skip-flows] [--skip-shots]
 *   node tests/visual/regress.mjs --compare <baseDir> --out <dir> --no-run    # compare only
 *
 * <dir>/shots/*.png   every surface at both sizes (with --check fit,work), then the text steps small / xlarge,
 *                     English and Japanese, and the left panel at 240px for the main surfaces
 * <dir>/flows.json    { "<flow>": "pass" | "fail" } for every flow except the long or self-baselined ones (SKIP)
 * <dir>/checks.json   the shots' own check failures ("<id> <size>": [problems])
 * <dir>/log.txt       the harness output
 *
 * --also <dir>: another run of the base build; a picture equal to either is the same. A shot that still differs
 * is retaken alone up to 4 times on this build and passes if one retake equals a base picture exactly (some
 * screens settle a fraction of a pixel apart from load to load: each such picture is a right one, none is fuzzed).
 * --compare: the shots must match the base's pixel for pixel (diff pictures in <dir>/diff/), and no flow or
 * check that passed in the base may fail now (one that already failed in the base is listed, not counted).
 * Exits 1 on any difference.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diffDirs } from './diff.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SHOTS = join(here, 'shots.mjs')
/** Minutes long, or compared with their own baseline from an old release */
const SKIP = new Set(['chat-soak', 'chat-perf', 'chat-off'])
const MAIN = 'session,dex,box,log,rank,settings,chat'
/** Software raster, no checker-imaging (a scaled sprite was painted coarse or fine at random), no threaded animation:
 *  the same build gives the same picture to the pixel (plan 5a, Task 2) */
const FLAGS = '--disable-gpu --disable-gpu-rasterization --disable-partial-raster --disable-threaded-animation --disable-threaded-scrolling --disable-checker-imaging'
process.env.SHOTS_ARGS ??= FLAGS
/** Retakes of a shot that differs: it passes when one of them equals a base picture exactly */
const RETRIES = 4

const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const out = resolve(opt('--out') ?? join(here, '.regress', 'run'))
const base = opt('--compare') && resolve(opt('--compare'))
/** --also <dir>: more pictures of the base build (another run), each an equally right variant */
const also = args.flatMap((a, i) => (a === '--also' ? [resolve(args[i + 1])] : []))
const run = !args.includes('--no-run')

function harness(extra, log) {
  const r = spawnSync(process.execPath, [SHOTS, ...extra], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  const text = `$ shots.mjs ${extra.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}\n`
  appendFileSync(log, text)
  return text
}

/** "BAD <id> <size>" lines and the indented problems under them */
function badShots(text, into) {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^BAD (?!flow )(\S+) (\d+x\d+)/.exec(lines[i])
    if (!m) continue
    const probs = []
    while (lines[i + 1]?.startsWith('      ')) probs.push(lines[++i].trim())
    into[`${m[1]} ${m[2]}`] = probs
  }
}

/** The harness arguments that take one shot again, from its file name (<id>-<WxH>[-side<px>][-ts-<step>][-<lang>].png) */
export function shotArgs(file) {
  const m = /^(.+?)-(\d+x\d+)(?:-side(\d+))?(?:-ts-(small|large|xlarge))?(?:-(en|ja))?\.png$/.exec(file)
  if (!m) return null
  const [, id, size, side, text, lang] = m
  const a = ['--only', id]
  if (size === '1440x900' || size === '1100x720') a.push('--size', size)
  if (side) a.push('--side', side)
  if (text) a.push('--text', text)
  if (lang) a.push('--lang', lang)
  return a
}

function flowList() {
  const r = spawnSync(process.execPath, [SHOTS, '--flow', '__none__'], { encoding: 'utf8' })
  const m = /Flows: (.*)/.exec(`${r.stdout}${r.stderr}`)
  if (!m) throw new Error('could not read the flow list from shots.mjs')
  return m[1].trim().split(/\s+/)
}

/** Each flow's problem lines, from the harness output (`$ shots.mjs --flow <f>` … `ok  flow <f>` or `BAD flow <f>` and its indented lines) */
export function flowProblems(log) {
  const out = {}
  for (const part of log.split(/^\$ shots\.mjs /m)) {
    const m = /^--flow (\S+)/.exec(part)
    if (!m) continue
    const f = m[1]
    const lines = part.split('\n')
    const at = lines.findIndex((l) => new RegExp(`^(ok +|BAD )flow ${f}$`).test(l))
    if (at < 0) { out[f] = ['(no result: the harness stopped)']; continue }
    const probs = []
    for (let i = at + 1; i < lines.length && lines[i].startsWith('      '); i++) probs.push(lines[i].trim())
    out[f] = lines[at].startsWith('ok') ? [] : probs
  }
  return out
}

/** Flows that fail in a new way: passed in the base and fail now, or fail with a problem line the base did not have, or ran in the base and not now */
export function flowChanges(base, now) {
  const out = []
  for (const f of Object.keys(base)) {
    if (!(f in now)) { if (!base[f].length) out.push({ flow: f, lines: ['(not run)'] }); continue }
    const lines = now[f].filter((l) => !base[f].includes(l))
    if (lines.length) out.push({ flow: f, lines })
  }
  return out
}

const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (direct && run) {
  if (existsSync(out)) rmSync(out, { recursive: true, force: true })
  const shots = join(out, 'shots')
  mkdirSync(shots, { recursive: true })
  const log = join(out, 'log.txt')
  const checks = {}
  if (!args.includes('--skip-shots')) {
    const sets = [
      ['--check', 'fit,work'],
      ['--only', MAIN, '--text', 'small'],
      ['--only', MAIN, '--text', 'xlarge'],
      ['--only', 'session,dex,chat', '--lang', 'en'],
      ['--only', 'session,dex,chat', '--lang', 'ja'],
      ['--only', 'session', '--side', '240'],
    ]
    for (const s of sets) { console.log(`shots ${s.join(' ')}`); badShots(harness(['--out', shots, ...s], log), checks) }
  }
  writeFileSync(join(out, 'checks.json'), JSON.stringify(checks, null, 2))
  const flows = {}
  if (!args.includes('--skip-flows')) {
    for (const f of flowList().filter((f) => !SKIP.has(f))) {
      const text = harness(['--flow', f], log)
      flows[f] = new RegExp(`^ok +flow ${f}$`, 'm').test(text) ? 'pass' : 'fail'
      console.log(`${flows[f] === 'pass' ? 'ok  ' : 'FAIL'} flow ${f}`)
    }
  }
  writeFileSync(join(out, 'flows.json'), JSON.stringify(flows, null, 2))
  writeFileSync(join(out, 'flow-problems.json'), JSON.stringify(flowProblems(readFileSync(log, 'utf8')), null, 2))
}

if (direct && base) {
  const read = (d, f) => (existsSync(join(d, f)) ? JSON.parse(readFileSync(join(d, f), 'utf8')) : {})
  const variants = [join(base, 'shots'), ...also.map((d) => join(d, 'shots'))]
  let px = await diffDirs(variants[0], join(out, 'shots'))
  // A picture that equals any variant of the base is the same
  for (const v of variants.slice(1)) {
    const still = new Set((await diffDirs(v, join(out, 'shots'))).map((d) => d.file))
    px = px.filter((d) => d.size === 'missing' || still.has(d.file))
  }
  // The rest: retaken a few times on this build, alone; one exact match with a variant is enough
  const left = []
  for (const d of px) {
    const shot = d.size === 'missing' ? null : shotArgs(d.file)
    if (!shot) { left.push(d); continue }
    let same = false
    for (let t = 0; t < RETRIES && !same; t++) {
      const tmp = join(out, 'retake')
      rmSync(tmp, { recursive: true, force: true })
      harness(['--out', tmp, ...shot], join(out, 'log.txt'))
      if (!existsSync(join(tmp, d.file))) break
      for (const v of variants) if (existsSync(join(v, d.file)) && !(await diffDirs(v, tmp)).some((x) => x.file === d.file && !x.size)) { same = true; break }
    }
    if (same) console.log(`(${d.file}: matched the base on a retake)`)
    else left.push(d)
  }
  px = left
  if (px.length) await diffDirs(variants[0], join(out, 'shots'), join(out, 'diff'))
  for (const d of px) console.log(`DIFF ${d.file}: ${d.size ? (d.size === 'missing' ? 'on one side only' : 'size changed') : `${d.pixels} px`}`)
  const bf = read(base, 'flows.json'), nf = read(out, 'flows.json')
  // Every flow compared line by line, also those already failing in the base (a new problem inside them counts)
  const bp = existsSync(join(base, 'flow-problems.json')) ? read(base, 'flow-problems.json') : flowProblems(readFileSync(join(base, 'log.txt'), 'utf8'))
  const np = existsSync(join(out, 'flow-problems.json')) ? read(out, 'flow-problems.json') : flowProblems(readFileSync(join(out, 'log.txt'), 'utf8'))
  // A flow that differs is run again alone (up to RETRIES); it is the same when one run's problems equal the base's
  const changed = []
  for (const c of flowChanges(bp, np)) {
    let same = false
    for (let t = 0; t < RETRIES && !same && c.lines[0] !== '(not run)'; t++) {
      const again = flowProblems(harness(['--flow', c.flow], join(out, 'log.txt')))
      same = !flowChanges({ [c.flow]: bp[c.flow] }, again).length
    }
    if (same) console.log(`(flow ${c.flow}: matched the base on a rerun)`)
    else changed.push(c)
  }
  const newFails = changed.map((c) => c.flow)
  const oldFails = Object.keys(nf).filter((f) => nf[f] === 'fail' && bf[f] !== 'pass' && !newFails.includes(f))
  const bc = read(base, 'checks.json'), nc = read(out, 'checks.json')
  const newChecks = Object.keys(nc).filter((k) => !(k in bc) || nc[k].some((p) => !bc[k].includes(p)))
  for (const c of changed) console.log(`FLOW ${c.flow}: ${bf[c.flow] === 'pass' ? 'passed in the base, fails now' : 'a new problem'}: ${c.lines.join(' | ')}`)
  for (const k of newChecks) console.log(`CHECK ${k}: ${nc[k].join(' | ')}`)
  if (oldFails.length) console.log(`(failing the same way as in the base: ${oldFails.join(' ')})`)
  const bad = px.length + newFails.length + newChecks.length
  console.log(bad ? `\n${px.length} shot(s), ${newFails.length} flow(s), ${newChecks.length} check(s) differ from the base` : `\nsame as the base: every shot to the pixel, ${Object.keys(nf).length} flows, the checks`)
  process.exit(bad ? 1 : 0)
}
