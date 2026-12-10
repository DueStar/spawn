/**
 * Claude's text, simply: paragraphs, fenced code blocks, lists and headings. Inline marks
 * (**bold**, `code`, [links](url)) become their plain words. React text nodes only: nothing
 * from the conversation is ever set as HTML, and no link is made clickable.
 */

import React from 'react'

export type MdBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }

/** Inline marks to plain words */
export function plainInline(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\(([^)\s]*)\)/g, (_m, label: string, url: string) => (label && label !== url ? `${label} (${url})` : url || label))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
}

export function parseBlocks(src: string): MdBlock[] {
  const out: MdBlock[] = []
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  let para: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (para.length) { out.push({ kind: 'p', text: plainInline(para.join('\n')) }); para = [] }
    if (list) { out.push({ kind: 'list', ...list }); list = null }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) code.push(lines[i++])
      out.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    if (!line.trim()) { flush(); continue }
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line)
    if (h) { flush(); out.push({ kind: 'h', text: plainInline(h[1]) }); continue }
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line)
    if (li) {
      const ordered = !li[1]
      if (para.length) { out.push({ kind: 'p', text: plainInline(para.join('\n')) }); para = [] }
      if (list && list.ordered !== ordered) { out.push({ kind: 'list', ...list }); list = null }
      if (!list) list = { ordered, items: [] }
      list.items.push(plainInline(li[3]))
      continue
    }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += ' ' + plainInline(line.trim()); continue }
    if (list) { out.push({ kind: 'list', ...list }); list = null }
    para.push(line)
  }
  flush()
  return out
}

export const Markdown: React.FC<{ text: string }> = ({ text }) => (
  <div className="md">
    {parseBlocks(text).map((b, i) => {
      if (b.kind === 'code') return <pre key={i} className="md-code"><code>{b.text}</code></pre>
      if (b.kind === 'h') return <p key={i} className="md-h">{b.text}</p>
      if (b.kind === 'list') {
        const items = b.items.map((it, j) => <li key={j}>{it}</li>)
        return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
      }
      return <p key={i}>{b.text}</p>
    })}
  </div>
)
