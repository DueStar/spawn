/**
 * A very long message you sent is folded in the chat: the start and a fade, "전체 보기 · 줄 수" under it,
 * "접기" once open. Short ones are drawn as they were. Folding is by looks only: the text is all there.
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isLongPrompt, PROMPT_FOLD_CHARS, PROMPT_FOLD_LINES, promptLines } from '../src/chat/promptFold'
import { UserMessage } from '../src/components/chat/UserMessage'
import DICTS from '../src/locales'

const ROOT = join(__dirname, '..')
const item = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'u1', order: 1, at: null, kind: 'user', text, images: 0, ...extra }) as any
const html = (text: string, extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(UserMessage, { item: item(text, extra), time: null }))

describe('which messages are long', () => {
  it('by lines or by characters; a short one is not', () => {
    expect(isLongPrompt('안녕')).toBe(false)
    expect(isLongPrompt(Array(PROMPT_FOLD_LINES).fill('줄').join('\n'))).toBe(false)
    expect(isLongPrompt(Array(PROMPT_FOLD_LINES + 1).fill('줄').join('\n'))).toBe(true)
    expect(isLongPrompt('가'.repeat(PROMPT_FOLD_CHARS))).toBe(false)
    expect(isLongPrompt('가'.repeat(PROMPT_FOLD_CHARS + 1))).toBe(true)
  })
  it('blank lines at the ends do not count', () => {
    expect(isLongPrompt('\n\n\n' + Array(PROMPT_FOLD_LINES).fill('줄').join('\n') + '\n\n\n')).toBe(false)
    expect(promptLines('a\n\nb\n')).toBe(3)
  })
})

describe('the bubble', () => {
  it('a short message: no fold, no button', () => {
    const out = html('고쳐 줘')
    expect(out).not.toContain('folded')
    expect(out).not.toContain('chat-bubble-more')
  })
  it('a long one: folded, with the whole text still in it, and a button that says how many lines', () => {
    const text = Array.from({ length: 40 }, (_, i) => `${i + 1}번째 줄`).join('\n')
    const out = html(text)
    expect(out).toContain('chat-bubble folded')
    expect(out).toContain('40번째 줄')
    expect(out).toMatch(/<button[^>]*chat-link-btn[^>]*chat-bubble-more[^>]*aria-expanded="false"/)
    expect(out).toContain('전체 보기 · 40줄')
  })
  it('a message cut by the record (truncated) keeps its own note', () => {
    expect(html(Array(40).fill('줄').join('\n'), { truncated: true })).toContain('글이 길어서 앞부분만 보여요')
  })
})

describe('sources', () => {
  it('the fold is a clamp with a fade, no animation; the toggle is a Button link', () => {
    const css = readFileSync(join(ROOT, 'src', 'styles', 'chat.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = /\.chat-bubble\.folded\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/max-height:/)
    expect(rule).toMatch(/overflow:\s*hidden/)
    expect(rule).toMatch(/mask-image/)
    expect(rule).not.toMatch(/animation|transition/)
    expect(readFileSync(join(ROOT, 'src', 'components', 'chat', 'UserMessage.tsx'), 'utf8')).toMatch(/<Button variant="link" className="chat-link-btn chat-bubble-more"/)
  })
  it('every new string in en and ja', () => {
    for (const k of ['전체 보기 · {n}줄', '접기']) {
      expect(DICTS.en[k] ?? null, `en: ${k}`).not.toBeNull()
      expect(DICTS.ja[k] ?? null, `ja: ${k}`).not.toBeNull()
    }
  })
})
