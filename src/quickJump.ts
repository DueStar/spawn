/**
 * The quick jump (Ctrl+Shift+K / ⌘K, the list; Ctrl+Shift+J / ⌘J, the next session waiting on the user).
 * Pure: Widget.tsx hands in the rows as the left panel draws them and opens what comes out.
 */

export interface JumpItem {
  id: string
  /** As the left panel's row names it (the trainer's name for it, else 새 세션) */
  label: string
  /** The folder's name */
  project: string
  branch?: string | null
  /** Waiting on the user (src/sessionOrder.ts bucketOf 0: a question, a dialog, a permission) */
  waiting: boolean
}

/**
 * The session to open for "the next one waiting on me": the first waiting one after `current` in the list's
 * order (`order`, as drawn), wrapping around; the first waiting one when `current` is null or not in the list.
 * null: none waits.
 */
export function nextWaiting(order: readonly string[], waiting: ReadonlySet<string>, current: string | null): string | null {
  const at = current === null ? -1 : order.indexOf(current)
  for (let step = 1; step <= order.length; step++) {
    const id = order[(at + step + order.length) % order.length]
    if (waiting.has(id)) return id
  }
  return null
}

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFC').toLowerCase()

/**
 * The sessions `query` finds, best first. Empty: all, the waiting ones first. Else every word of it must be in
 * the name, the folder or the branch; a name that starts with the whole query comes first, then a name holding
 * every word, then the rest. Equal ones: waiting first, then the list's order.
 */
export function jumpMatches(items: readonly JumpItem[], query: string): JumpItem[] {
  const q = norm(query).trim().replace(/\s+/g, ' ')
  const words = q ? q.split(' ') : []
  const scored: { item: JumpItem; score: number; at: number }[] = []
  items.forEach((item, at) => {
    const label = norm(item.label)
    const all = `${label}\n${norm(item.project)}\n${norm(item.branch)}`
    if (!words.every(w => all.includes(w))) return
    const score = !q ? 0 : label.startsWith(q) ? 0 : words.every(w => label.includes(w)) ? 1 : 2
    scored.push({ item, score, at })
  })
  scored.sort((a, b) => a.score - b.score || Number(b.item.waiting) - Number(a.item.waiting) || a.at - b.at)
  return scored.map(s => s.item)
}
