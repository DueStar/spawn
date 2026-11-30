/**
 * The portfolio's screen archive, taken by itself: the standard set of main screens (spawn-portfolio/screens/SCREENS.md)
 * shot from the built UI (dist/) with the visual harness's demo sessions, at 2560×1440 (a 1920×1080 desktop at
 * 4/3 pixel ratio), named `YYYY-MM-DD_<화면명>[_<상태>]_v<version>.png`, a line added to screens/INDEX.md, the
 * portfolio site rebuilt. It also writes the commits since the last release as entry candidates into
 * _inbox/<date>-v<version>-candidates.md, so the next session can judge which deserve an insight entry.
 *
 *   node scripts/portfolio-archive.mjs [--version <v>] [--label <state>] [--build] [--dry]
 *
 * scripts/release.mjs runs it after a published release (never fatal there). Without the portfolio folder (another
 * PC, the CI) it says so and does nothing. Nothing of the user's: the harness runs its own server, demo data, no
 * Electron, no live app.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const version = opt('--version') ?? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const label = opt('--label')
const dry = args.includes('--dry')

export const PORTFOLIO = process.env.SPAWN_PORTFOLIO ?? join(homedir(), 'Documents', 'spawn-portfolio')

/** harness surface → [화면명, 상태?]: the standard set (SCREENS.md) */
export const STANDARD = [
  ['session', '세션-터미널'],
  ['session-compact', '세션-터미널', '간략'],
  ['session-work', '세션-터미널', '업무모드'],
  ['chat', '세션-채팅'],
  ['chat-changes', '세션-채팅', '변경사항패널'],
  ['chat-wild', '세션-채팅', '야생포켓몬'],
  ['chat-agents', '세션-채팅', '보조에이전트'],
  ['split', '세션-나란히보기'],
  ['rail', '접힌레일'],
  ['dex', '도감'],
  ['box', '박스'],
  ['log', '기록'],
  ['rank', '랭킹'],
  ['settings', '설정'],
  ['notes', '패치노트'],
  ['widget', '위젯'],
  ['toast', '알림'],
]

/** The day as the archive names it (local time) */
export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `2026-11-30_세션-채팅_변경사항패널_v1.10.20.png` */
export function archiveName(date, screen, state, ver, extra) {
  return `${[date, screen, state, extra].filter(Boolean).join('_')}_v${ver}.png`
}

/** The harness file of a surface: `<id>-<W>x<H>.png` (one per surface at --viewport; fixed-size ones at their own) */
function harnessFile(dir, id) {
  return readdirSync(dir).find((f) => new RegExp(`^${id.replace(/[-]/g, '\\-')}-\\d+x\\d+\\.png$`).test(f)) ?? null
}

/** The commits of this release (since the previous release commit), feat / fix / perf / refactor only, newest first */
export function candidates(cwd = root) {
  // the previous release: the last `release: <x>` commit for another version (the tags may not be fetched here)
  const rel = spawnSync('git', ['log', '--format=%h %s', '--grep=^release: ', '-n', '20'], { cwd, encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
  const prev = rel.find((l) => !l.endsWith(`release: ${version}`))?.split(' ')[0]
  const range = prev ? `${prev}..HEAD` : 'HEAD~30..HEAD'
  const log = spawnSync('git', ['log', '--no-merges', '--format=%ad %h %s', '--date=short', range], { cwd, encoding: 'utf8' }).stdout
  return { range, lines: log.split('\n').filter((l) => /^\S+ \S+ (feat|fix|perf|refactor)/.test(l)) }
}

function main() {
  if (!existsSync(join(PORTFOLIO, 'screens'))) {
    console.log(`portfolio: no ${PORTFOLIO}\\screens on this PC, nothing archived`)
    return 0
  }
  if (args.includes('--build')) {
    const b = spawnSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit', shell: true })
    if (b.status) return b.status
  }
  if (!existsSync(join(root, 'dist', 'index.html'))) { console.error('portfolio: no dist/ (npx vite build first, or --build)'); return 1 }

  const date = today()
  const tmp = join(tmpdir(), `spawn-portfolio-${process.pid}`)
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  const ids = STANDARD.map(([id]) => id)
  console.log(`portfolio: shooting ${ids.length} screens at 2560x1440 (spawn ${version})`)
  const r = spawnSync(process.execPath, [join(root, 'tests', 'visual', 'shots.mjs'), '--out', tmp, '--only', ids.join(','), '--viewport', '1920x1080', '--scale', String(4 / 3)],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const saved = []
  const missing = []
  for (const [id, screen, state] of STANDARD) {
    const f = harnessFile(tmp, id)
    if (!f) { missing.push(id); continue }
    const name = archiveName(date, screen, state, version, label)
    if (!dry) copyFileSync(join(tmp, f), join(PORTFOLIO, 'screens', name))
    saved.push([screen, state])
  }
  rmSync(tmp, { recursive: true, force: true })
  if (missing.length) console.warn(`portfolio: not shot: ${missing.join(', ')}\n${out.split('\n').filter((l) => /^BAD|error|Error/.test(l)).slice(0, 12).join('\n')}`)
  if (!saved.length) return 1

  // screens/INDEX.md: one line, newest first (under its heading)
  const what = saved.map(([s, st]) => (st ? `${s}(${st})` : s)).join(', ')
  const line = `- ${date} · ${what} · v${version}${label ? ` (${label})` : ''} · 릴리스 자동 보관: spawn \`scripts/portfolio-archive.mjs\`, 하네스 데모 데이터, 2560×1440`
  const idx = join(PORTFOLIO, 'screens', 'INDEX.md')
  const text = existsSync(idx) ? readFileSync(idx, 'utf8') : '# spawn 화면 보관 목록\n\n새로운 것이 위.\n'
  const at = text.indexOf('\n- ')
  const next = at < 0 ? `${text.trimEnd()}\n\n${line}\n` : `${text.slice(0, at + 1)}${line}\n${text.slice(at + 1)}`
  if (!dry) writeFileSync(idx, next)

  // what this release changed, for the next session to judge (insight-log's bar)
  const c = candidates()
  if (!dry && c.lines.length) {
    const inbox = join(PORTFOLIO, '_inbox')
    mkdirSync(inbox, { recursive: true })
    writeFileSync(join(inbox, `${date}-v${version}-candidates.md`),
      `# v${version} 기록 후보 (${c.range})\n\n릴리스 때 자동으로 적힌 목록이에요. insight-log 기준(아픔을 이해함 · 숨은 원인 · 진짜 선택지가 있던 결정 · 원칙 · 방향 변화)에 드는 것만 기록으로 쓰고, 다 본 뒤 이 파일을 지워요.\n\n${c.lines.map((l) => `- ${l}`).join('\n')}\n`)
  }

  const site = join(PORTFOLIO, 'site', 'build.mjs')
  if (!dry && existsSync(site)) spawnSync(process.execPath, [site], { cwd: PORTFOLIO, stdio: 'ignore' })
  console.log(`portfolio: ${saved.length} screens → ${join(PORTFOLIO, 'screens')} (${date}, v${version})${c.lines.length ? `; ${c.lines.length} entry candidates in _inbox` : ''}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main())
