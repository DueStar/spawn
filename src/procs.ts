/**
 * 실행 중 패널 (electron/procs.cjs): the list's shape and the page's small decisions about it.
 */

export interface ProcRow { pid: number; name: string; label: string; cmd: string; mem: number; ports: number[]; killable: boolean }
export interface ProcSession { id: string; sessionId: string | null; mem: number; children: ProcRow[] }
export interface ProcsList { total: number; free: number; sessions: ProcSession[]; outside: ProcRow[]; at: number }

/** Memory in a short form: 6.1GB, 420MB */
export function memText(bytes: number): string {
  const mb = bytes / (1 << 20)
  return mb >= 1000 ? `${(mb / 1024).toFixed(1)}GB` : `${Math.max(1, Math.round(mb))}MB`
}

/** The used share (0–1) and whether it is high (80% and up: the bar's figure turns amber) */
export function memUse(m: { total: number; free: number } | null): { used: number; share: number; high: boolean } | null {
  if (!m || !(m.total > 0)) return null
  const used = Math.max(0, m.total - m.free)
  const share = used / m.total
  return { used, share, high: share >= 0.8 }
}
