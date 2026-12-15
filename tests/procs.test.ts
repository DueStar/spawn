/**
 * 실행 중 패널 (electron/procs.cjs): what runs, grouped under spawn's sessions (each terminal's process tree: dev
 * servers with their ports) and outside spawn (the biggest first); a kill only for a pid of the last list, never the
 * system's own or spawn itself.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { parseWin, parsePs, parseLsof, groupProcs, canKill } = require('../electron/procs.cjs')

const MB = 1 << 20
const P = (pid: number, ppid: number, name: string, mb: number, cmd = name) => ({ pid, ppid, name, cmd, mem: mb * MB })

describe('reading the OS list', () => {
  it('Windows: the CIM rows and the listening ports (one object or a list)', () => {
    const out = JSON.stringify({ p: [{ ProcessId: 10, ParentProcessId: 1, Name: 'node.exe', CommandLine: 'node vite', WorkingSetSize: 5 * MB }], t: { LocalPort: 5173, OwningProcess: 10 } })
    expect(parseWin(out)).toEqual({ procs: [P(10, 1, 'node.exe', 5, 'node vite')], ports: { 10: [5173] } })
    expect(parseWin('not json')).toEqual({ procs: [], ports: {} })
  })
  it('Mac: ps rows (rss in KB) and lsof listening ports', () => {
    expect(parsePs('  10     1  5120 node   node vite --port 5173\n 11 10 1024 /bin/zsh  -zsh\n')).toEqual([P(10, 1, 'node', 5, 'node vite --port 5173'), P(11, 10, 'zsh', 1, '-zsh')])
    expect(parseLsof('p10\nn*:5173\nn127.0.0.1:3334\np11\nn[::1]:8080\n')).toEqual({ 10: [5173, 3334], 11: [8080] })
  })
})

describe('grouping', () => {
  const procs = [
    P(1, 0, 'explorer.exe', 200), P(100, 1, 'spawn.exe', 300), // spawn itself
    P(200, 100, 'pwsh.exe', 20), P(201, 200, 'claude.exe', 400), P(202, 201, 'node.exe', 310, 'node node_modules/vite/bin/vite.js'),
    P(203, 202, 'esbuild.exe', 30),
    P(300, 100, 'claude.exe', 380),
    P(400, 1, 'chrome-headless-shell.exe', 1200), P(401, 400, 'chrome-headless-shell.exe', 100),
    P(500, 1, 'python.exe', 765), P(600, 1, 'tiny.exe', 5), P(4, 0, 'System', 900),
  ]
  const g = groupProcs({ procs, ports: { 202: [5173] } }, [{ id: 't1', sessionId: 's1', pid: 200 }, { id: 't2', sessionId: 's2', pid: 300 }], 100)

  it('each session: its tree\'s memory, and the programs under it (ports named), biggest first', () => {
    expect(g.sessions.map((s: any) => [s.id, Math.round(s.mem / MB)])).toEqual([['t1', 760], ['t2', 380]])
    const kids = g.sessions[0].children
    expect(kids[0]).toMatchObject({ pid: 202, ports: [5173], mem: 340 * MB, killable: true })
    // (the session's own Claude Code is the session: its row closes the session, not here)
    expect(kids.map((k: any) => k.pid)).not.toContain(201)
  })

  it('outside spawn: whole trees by their top, big ones only, biggest first; system and spawn not killable', () => {
    expect(g.outside.map((o: any) => [o.pid, Math.round(o.mem / MB)])).toEqual([[400, 1300], [4, 900], [500, 765], [1, 200]])
    expect(g.outside.find((o: any) => o.pid === 4).killable).toBe(false)
    expect(g.outside.find((o: any) => o.pid === 1).killable).toBe(false)
    expect(g.outside.find((o: any) => o.pid === 400).killable).toBe(true)
    expect(g.outside.map((o: any) => o.pid)).not.toContain(100)
  })

  it('a kill: only a pid of the last list that is killable', () => {
    expect(canKill(g, 202)).toBe(true)
    expect(canKill(g, 400)).toBe(true)
    expect(canKill(g, 4)).toBe(false)
    expect(canKill(g, 100)).toBe(false)
    expect(canKill(g, 201)).toBe(false)
    expect(canKill(g, 999)).toBe(false)
  })
})

describe('the panel and its wiring', () => {
  it('memory text and the high mark at 80 %', async () => {
    const { memText, memUse } = await import('../src/procs')
    expect(memText(420 * MB)).toBe('420MB')
    expect(memText(6.1 * 1024 * MB)).toBe('6.1GB')
    expect(memUse({ total: 100, free: 25 })).toEqual({ used: 75, share: 0.75, high: false })
    expect(memUse({ total: 100, free: 20 })?.high).toBe(true)
    expect(memUse(null)).toBe(null)
  })
  it('main checks the pid against the last list; the top bar opens the panel; outside asks first', () => {
    const { readFileSync } = require('node:fs')
    const { join } = require('node:path')
    const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
    const m = read('electron/main.cjs')
    expect(m).toMatch(/ipcMain\.handle\('procs:kill'[\s\S]{0,200}P\.canKill\(procsLast, pid\)/)
    const w = read('src/Widget.tsx')
    expect(w).toMatch(/className=\{`w-mem\$\{u\.high \? ' high' : ''\}`\} onClick=\{\(\) => setProcsOpen\(true\)\}/)
    const panel = read('src/components/ProcessPanel.tsx')
    expect(panel).toMatch(/outside \? setAsking\(p\.pid\) : void kill\(p\.pid\)/)
  })
  it('the board\'s tile switches its account as the main window does; a row\'s right-click opens the panel on it', () => {
    const { readFileSync } = require('node:fs')
    const { join } = require('node:path')
    const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
    expect(read('src/deck/DeckApp.tsx')).toMatch(/<AccountSwitch accounts=\{fact\.accounts\}[\s\S]{0,200}bridge\?\.terminals\.switchAccount\(term\.id, id\)/)
    expect(read('src/Widget.tsx')).toMatch(/onContextMenu=\{e => \{ if \(!r\.terminal\) return; e\.preventDefault\(\); setRowMenu/)
  })
})
