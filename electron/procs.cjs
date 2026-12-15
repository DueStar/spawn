'use strict'

/**
 * procs.cjs — 실행 중 패널: what runs and how much memory it holds, so a slow PC can be tidied by hand ("얘가 어떤
 * 개발서버를 키고 있고 어떤 거에서 이만큼잡아먹고있고"). One OS list per look (Windows: PowerShell CIM + listening
 * ports; Mac/Linux: ps + lsof), grouped two ways:
 *  - each spawn session: its terminal's process tree; the programs under the session's shell / Claude Code (a dev
 *    server, a test run) with their ports and their subtree's memory;
 *  - outside spawn: whole trees by their top (a top that is the system's own stands alone), 150 MB and up.
 * A kill takes only a pid of the last list that is killable: never the system's own, never spawn's tree, never a
 * session's own shell or Claude Code (closing the session does that).
 */

const MB = 1 << 20
const OUTSIDE_MIN = 150 * MB
const OUTSIDE_MAX = 20
/** A session's own processes: its shell and its CLI (what runs under them is listed) */
const CORE = /^(pwsh|powershell|cmd|bash|zsh|sh|fish|conhost|openconsole|claude|codex|winpty-agent)(\.exe)?$/i
/** The system's own (and the antivirus): shown, never killed */
const PROTECTED = /^(system|idle|registry|memory compression|smss|csrss|wininit|winlogon|services|lsass|svchost|dwm|explorer|fontdrvhost|sihost|ctfmon|msmpeng|nissrv|securityhealthservice|searchindexer|spoolsv|audiodg|runtimebroker|taskhostw|launchd|kernel_task|windowserver|loginwindow)(\.exe)?$/i

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const list = (v) => (Array.isArray(v) ? v : v ? [v] : [])

/** Windows: the JSON of { p: Win32_Process rows, t: listening TCP rows } */
function parseWin(out) {
  let o
  try { o = JSON.parse(String(out ?? '')) } catch { return { procs: [], ports: {} } }
  const procs = list(o?.p).map(r => ({ pid: num(r.ProcessId), ppid: num(r.ParentProcessId), name: String(r.Name ?? ''), cmd: String(r.CommandLine ?? r.Name ?? ''), mem: num(r.WorkingSetSize) })).filter(p => p.pid > 0 || p.name)
  const ports = {}
  for (const t of list(o?.t)) {
    const pid = num(t.OwningProcess), port = num(t.LocalPort)
    if (!pid || !port) continue
    ;(ports[pid] ??= []).includes(port) || ports[pid].push(port)
  }
  return { procs, ports }
}

/** Mac/Linux: `ps -axo pid=,ppid=,rss=,comm=,args=` (rss in KB) */
function parsePs(out) {
  return String(out ?? '').split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[4].split('/').pop(), cmd: m[5].trim(), mem: Number(m[3]) * 1024 }))
}

/** `lsof -iTCP -sTCP:LISTEN -nP -F pn` */
function parseLsof(out) {
  const ports = {}
  let pid = 0
  for (const l of String(out ?? '').split('\n')) {
    if (l.startsWith('p')) pid = Number(l.slice(1)) || 0
    else if (l.startsWith('n') && pid) {
      const port = Number(/:(\d+)$/.exec(l)?.[1])
      if (port && !(ports[pid] ??= []).includes(port)) ports[pid].push(port)
    }
  }
  return ports
}

/** The OS list now → { procs, ports }. `run(file, args)` → Promise<stdout> */
async function snapshot({ platform = process.platform, run }) {
  if (platform === 'win32') {
    const ps = '$p=Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,WorkingSetSize;' +
      '$t=Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess;' +
      '@{p=$p;t=$t} | ConvertTo-Json -Compress -Depth 3'
    return parseWin(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]).catch(() => ''))
  }
  const [ps, lsof] = await Promise.all([run('ps', ['-axo', 'pid=,ppid=,rss=,comm=,args=']).catch(() => ''), run('lsof', ['-iTCP', '-sTCP:LISTEN', '-nP', '-F', 'pn']).catch(() => '')])
  return { procs: parsePs(ps), ports: parseLsof(lsof) }
}

/** A short label for a program: the script a node / python runs, else its name */
function labelOf(p) {
  const cmd = p.cmd || p.name
  const script = /(?:node|python|python3|bun|deno|npx|npm|pnpm|yarn)(?:\.exe)?["']?\s+(?:--?\S+\s+)*["']?([^\s"']+)/i.exec(cmd)?.[1]
  if (script) {
    const parts = script.replace(/\\/g, '/').split('/')
    const bin = parts.indexOf('node_modules')
    return bin >= 0 && parts[bin + 1] ? (parts[bin + 1].startsWith('@') ? `${parts[bin + 1]}/${parts[bin + 2]}` : parts[bin + 1]) : parts.slice(-2).join('/')
  }
  return p.name.replace(/\.exe$/i, '')
}

/**
 * The OS list grouped. `sessions`: [{ id, sessionId, pid }] (each terminal's pty pid); `self`: spawn's own pid,
 * `selfName` its program's file name.
 * → { sessions: [{ id, sessionId, mem, children: [row] }], outside: [row], killable: Set<pid> }
 */
function groupProcs({ procs, ports = {} }, sessions, self, selfName = '') {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  const kids = new Map()
  for (const p of procs) { if (p.ppid !== p.pid) (kids.get(p.ppid) ?? kids.set(p.ppid, []).get(p.ppid)).push(p) }
  const tree = (pid, seen = new Set()) => {
    if (seen.has(pid)) return []
    seen.add(pid)
    const p = byPid.get(pid)
    return [...(p ? [p] : []), ...(kids.get(pid) ?? []).flatMap(k => tree(k.pid, seen))]
  }
  const sum = (ps) => ps.reduce((n, p) => n + p.mem, 0)
  const taken = new Set(tree(self).map(p => p.pid))
  const killable = new Set()
  const row = (p, mem, can) => {
    if (can) killable.add(p.pid)
    const own = tree(p.pid).flatMap(x => ports[x.pid] ?? [])
    return { pid: p.pid, name: p.name, label: labelOf(p), cmd: String(p.cmd).slice(0, 300), mem, ports: [...new Set(own)], killable: can }
  }
  const outSessions = sessions.map(s => {
    const all = tree(s.pid)
    for (const p of all) taken.add(p.pid)
    const core = new Set(all.filter(p => p.pid === s.pid || CORE.test(p.name)).map(p => p.pid))
    const children = all.filter(p => !core.has(p.pid) && core.has(p.ppid)).map(p => row(p, sum(tree(p.pid)), true)).sort((a, b) => b.mem - a.mem)
    return { id: s.id, sessionId: s.sessionId, mem: sum(all), children }
  }).sort((a, b) => b.mem - a.mem)
  // outside: a top is a process whose parent is absent, protected or spawn's (its whole tree, minus what is spawn's)
  const outside = []
  for (const p of procs) {
    if (taken.has(p.pid)) continue
    const parent = byPid.get(p.ppid)
    const isTop = PROTECTED.test(p.name) || !parent || parent.pid === p.pid || PROTECTED.test(parent.name) || taken.has(parent.pid)
    if (!isTop) continue
    const mem = PROTECTED.test(p.name) ? p.mem : sum(tree(p.pid).filter(x => !taken.has(x.pid) && (x.pid === p.pid || !PROTECTED.test(x.name))))
    // (another copy of spawn, or the app run from source, is not killed from here either)
    if (mem >= OUTSIDE_MIN) outside.push(row(p, mem, !PROTECTED.test(p.name) && p.pid > 4 && (!selfName || p.name.toLowerCase() !== selfName.toLowerCase())))
  }
  outside.sort((a, b) => b.mem - a.mem)
  return { sessions: outSessions, outside: outside.slice(0, OUTSIDE_MAX), killable }
}

const canKill = (g, pid) => !!g && g.killable.has(pid)

module.exports = { parseWin, parsePs, parseLsof, snapshot, labelOf, groupProcs, canKill, PROTECTED, CORE }
