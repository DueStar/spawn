/**
 * A path with spaces in a message's `@` token: `@"…"`, as Claude Code reads it. The composer's file badges (a
 * PDF dropped in, a file picked) are sent as these tokens, and the sent bubble reads them back as pills.
 */
import { describe, expect, it } from 'vitest'
import { leadingRefs, mentionRef, mentionsIn, splitMentions, withRefs } from '../src/chat/mentions'

const WIN = 'C:\\Users\\x\\My Docs\\a b.pdf'
const KO = 'C:\\Users\\x\\문서\\계획서 최종.pdf'
const MAC = '/Users/me/My Files/report v2.pdf'

describe('mentionRef: quoted when it must be', () => {
  it('a bare path stays bare', () => {
    expect(mentionRef('src/a.ts')).toBe('@src/a.ts')
    expect(mentionRef('C:\\Users\\x\\a.pdf')).toBe('@C:\\Users\\x\\a.pdf')
  })
  it('whitespace or an @ in the path: quoted', () => {
    expect(mentionRef(WIN)).toBe('@"C:\\Users\\x\\My Docs\\a b.pdf"')
    expect(mentionRef('a@b/c.pdf')).toBe('@"a@b/c.pdf"')
  })
})

describe('reading a quoted mention', () => {
  it('one mention, at the start, after words, and between others', () => {
    expect(mentionsIn('@"My Docs\\a b.pdf" 읽어 줘').map(m => m.path)).toEqual(['My Docs\\a b.pdf'])
    expect(mentionsIn('이거 @"a b.pdf" 랑 @c.ts 비교').map(m => m.path)).toEqual(['a b.pdf', 'c.ts'])
  })
  it('the bubble splits around it', () => {
    expect(splitMentions('이거 @"a b.pdf"를 봐')).toEqual([
      { kind: 'text', text: '이거 ' }, { kind: 'file', path: 'a b.pdf' }, { kind: 'text', text: '를 봐' },
    ])
  })
  it('a quote that never closes is not a quoted mention', () => {
    expect(mentionsIn('@"a b.pdf 닫지 않음').map(m => m.path)).not.toContain('a b.pdf')
  })
})

describe('withRefs then leadingRefs: the same files and words back', () => {
  it('for paths with spaces, Korean names, and bare ones, in any order', () => {
    for (const set of [[WIN], [KO, MAC], [WIN, 'src/a.ts'], ['src/a.ts', KO]]) {
      expect(leadingRefs(withRefs(set, '이거 봐줘'))).toEqual({ refs: set, body: '이거 봐줘' })
    }
  })
  it('the sent text is what Claude Code reads', () => {
    expect(withRefs(['src/a.ts'], '봐')).toBe('@src/a.ts 봐')
    expect(withRefs([WIN], '')).toBe('@"C:\\Users\\x\\My Docs\\a b.pdf"')
    expect(withRefs([WIN, 'b.ts'], '봐')).toBe('@"C:\\Users\\x\\My Docs\\a b.pdf" @b.ts 봐')
  })
})
