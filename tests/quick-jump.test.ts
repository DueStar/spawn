/**
 * The quick jump (src/quickJump.ts): the next session waiting on the user, and the sessions a
 * typed name finds, in the order the list should show them.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { jumpMatches, nextWaiting, type JumpItem } from '../src/quickJump'
import { jumpCombo } from '../src/keys'
import { setPlatformForTest } from '../src/platform'

describe('nextWaiting', () => {
  const order = ['a', 'b', 'c', 'd']
  it('none waiting: null', () => {
    expect(nextWaiting(order, new Set(), 'a')).toBeNull()
  })
  it('from a session that is not waiting: the first waiting one after it, in the list order', () => {
    expect(nextWaiting(order, new Set(['b', 'd']), 'c')).toBe('d')
    expect(nextWaiting(order, new Set(['b', 'd']), 'a')).toBe('b')
  })
  it('wraps around the end', () => {
    expect(nextWaiting(order, new Set(['a', 'c']), 'd')).toBe('a')
  })
  it('from a waiting one: the next waiting one, and itself when it is the only one', () => {
    expect(nextWaiting(order, new Set(['b', 'c']), 'b')).toBe('c')
    expect(nextWaiting(order, new Set(['c']), 'c')).toBe('c')
  })
  it('nothing shown (or a session not in the list): the first waiting one', () => {
    expect(nextWaiting(order, new Set(['c', 'b']), null)).toBe('b')
    expect(nextWaiting(order, new Set(['c']), 'zz')).toBe('c')
  })
  it('a waiting id the list does not hold is never picked', () => {
    expect(nextWaiting(order, new Set(['zz']), 'a')).toBeNull()
  })
})

describe('jumpMatches', () => {
  const it_ = (id: string, label: string, project: string, waiting = false, branch: string | null = null): JumpItem =>
    ({ id, label, project, branch, waiting })
  const items = [
    it_('1', '리자몽', 'spawn'),
    it_('2', 'Landing page', 'marinachain-web', true, 'feat/hero'),
    it_('3', 'Spawn docs', 'spawn-ui'),
    it_('4', '피카츄', 'blog', true),
  ]
  const ids = (q: string) => jumpMatches(items, q).map(i => i.id)

  it('empty query: every session, the waiting ones first, else the list order', () => {
    expect(ids('')).toEqual(['2', '4', '1', '3'])
    expect(ids('   ')).toEqual(['2', '4', '1', '3'])
  })
  it('a name that starts with the query beats one that only holds it, beats a folder or branch match', () => {
    // "spawn": "Spawn docs" starts with it; 리자몽 only by its folder; spawn-ui is also 3's folder
    expect(ids('spawn')).toEqual(['3', '1'])
  })
  it('case and spacing do not matter; every word must be found somewhere', () => {
    expect(ids('LANDING')).toEqual(['2'])
    expect(ids('page marina')).toEqual(['2'])
    expect(ids('page blog')).toEqual([])
  })
  it('the branch is searched too', () => {
    expect(ids('hero')).toEqual(['2'])
  })
  it('Korean names match by their text', () => {
    expect(ids('피카')).toEqual(['4'])
  })
  it('among equal matches the waiting one comes first', () => {
    const two = [it_('x', 'api work', 'p'), it_('y', 'api tests', 'p', true)]
    expect(jumpMatches(two, 'api').map(i => i.id)).toEqual(['y', 'x'])
  })
})

describe('jumpCombo', () => {
  afterEach(() => setPlatformForTest(null))
  it('names the keys appShortcut takes', () => {
    setPlatformForTest('win')
    expect([jumpCombo('open'), jumpCombo('next')]).toEqual(['Ctrl+Shift+K', 'Ctrl+Shift+J'])
    setPlatformForTest('mac')
    expect([jumpCombo('open'), jumpCombo('next')]).toEqual(['⌘K', '⌘J'])
  })
})
