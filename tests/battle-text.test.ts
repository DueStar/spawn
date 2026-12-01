/**
 * src/chat/battleText.ts — a scene's beats told as lines in the page's words: one line per move (its effect on the same
 * line, as the games' text runs), the ball, its shakes, the end. The words are the page's (a `t`, the names, the particles)
 * passed in, so this stays pure; here `t` fills {vars} into the Korean key as the app does for Korean.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Beat } from '../src/chat/battle'
import { sceneLines, type SceneWords } from '../src/chat/battleText'
import DICTS from '../src/locales'

const ROOT = join(__dirname, '..')
const fill = (k: string, v?: Record<string, string | number>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m))
const words: SceneWords = {
  t: fill,
  wildName: '별가사리', mineName: '이상해씨', ballName: '몬스터볼', ballEul: '을',
  iga: '가', eul: '를',
  moveName: (id: number) => ({ 33: '몸통박치기', 55: '물대포', 22: '덩굴채찍' } as Record<number, string>)[id] ?? `기술${id}`,
}
const move = (by: 'mine' | 'wild', id: number, over: Partial<Extract<Beat, { t: 'move' }>> = {}): Beat =>
  ({ t: 'move', by, move: id, eff: 'normal', crit: false, miss: false, hp: by === 'mine' ? 0.8 : null, ...over })

describe('sceneLines', () => {
  it('appear and send out', () => {
    expect(sceneLines([{ t: 'appear' }, { t: 'send' }], words).map(l => l.text)).toEqual(['야생의 별가사리가 나타났다!', '가랏! 이상해씨!'])
  })
  it('a move with its effect on one line, by whose it is', () => {
    const l = sceneLines([move('mine', 33, { eff: 'super' }), move('wild', 55, { eff: 'weak' })], words)
    expect(l.map(x => x.text)).toEqual(['이상해씨의 몸통박치기! 효과는 굉장했다!', '별가사리의 물대포! 효과가 별로인 것 같다…'])
  })
  it('no effect, a critical hit, a miss', () => {
    const l = sceneLines([move('mine', 22, { eff: 'none' }), move('mine', 22, { crit: true, eff: 'super' }), move('wild', 55, { miss: true })], words)
    expect(l.map(x => x.text)).toEqual([
      '이상해씨의 덩굴채찍! 효과가 없는 것 같다…',
      '이상해씨의 덩굴채찍! 급소에 맞았다! 효과는 굉장했다!',
      '별가사리의 물대포! 공격은 빗나갔다!',
    ])
  })
  it('the wild one\'s HP rides on your moves\' lines only (0..1), never on theirs', () => {
    const l = sceneLines([move('mine', 33, { hp: 0.66 }), move('wild', 55)], words)
    expect(l[0].hp).toBe(0.66)
    expect(l[1].hp).toBeUndefined()
  })
  it('the ball thrown, its shakes (one 딸깍 each), and a catch', () => {
    const l = sceneLines([{ t: 'ball', shakes: 3 }, { t: 'caught' }], words).map(x => x.text)
    expect(l).toEqual(['몬스터볼을 던졌다!', '딸깍… 딸깍… 딸깍…', '신난다! 별가사리를 붙잡았다!'])
  })
  it('it breaks out after two shakes, or it runs', () => {
    expect(sceneLines([{ t: 'ball', shakes: 2 }, { t: 'broke' }], words).map(x => x.text)).toEqual(['몬스터볼을 던졌다!', '딸깍… 딸깍…', '아앗! 볼에서 나와버렸다!'])
    expect(sceneLines([{ t: 'fled' }], words).map(x => x.text)).toEqual(['별가사리가 도망쳤다!'])
  })
  it('every line has a stable key (its position and kind)', () => {
    const l = sceneLines([{ t: 'appear' }, move('mine', 33), { t: 'ball', shakes: 1 }, { t: 'broke' }], words)
    expect(new Set(l.map(x => x.key)).size).toBe(l.length)
  })
})

describe('the words exist in en and ja', () => {
  const src = readFileSync(join(ROOT, 'src', 'chat', 'battleText.ts'), 'utf8')
  it('every Korean key the scene uses has an en and a ja', () => {
    const keys = [...src.matchAll(/\bt\(\s*'([^']+)'/g)].map(m => m[1])
    expect(keys.length).toBeGreaterThan(10)
    for (const k of new Set(keys)) {
      expect(DICTS.en[k] ?? null, `en: ${k}`).not.toBeNull()
      expect(DICTS.ja[k] ?? null, `ja: ${k}`).not.toBeNull()
    }
  })
})
