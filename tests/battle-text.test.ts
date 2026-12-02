/**
 * src/chat/battleText.ts — a scene's beats told as lines in the page's words: one line per move (its effect on the same
 * line, as the games' text runs), the ball, its shakes, the end. The words are the page's (a `t`, the names, the particles)
 * passed in, so this stays pure; here `t` fills {vars} into the Korean key as the app does for Korean.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Beat } from '../src/chat/battle'
import { rowDelays, sceneLines, type SceneWords } from '../src/chat/battleText'
import DICTS from '../src/locales'

const ROOT = join(__dirname, '..')
const fill = (k: string, v?: Record<string, string | number>) => k.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m))
const words: SceneWords = {
  t: fill,
  wildName: '별가사리', mineName: '이상해씨', ballName: '몬스터볼', ballEul: '을',
  iga: '가', eul: '를', mineEun: '는',
  moveName: (id: number) => ({ 33: '몸통박치기', 55: '물대포', 22: '덩굴채찍' } as Record<number, string>)[id] ?? `기술${id}`,
}
const move = (by: 'mine' | 'wild', id: number, over: Partial<Extract<Beat, { t: 'move' }>> = {}): Beat =>
  ({ t: 'move', by, move: id, eff: 'normal', crit: false, miss: false, hp: by === 'mine' ? 0.8 : null, ...over })

describe('sceneLines: log rows', () => {
  const text = (l: ReturnType<typeof sceneLines>) => l.map(x => x.sub ? `${x.text} | ${x.sub}` : x.text)
  it('appear and send out, nobody\'s side', () => {
    const l = sceneLines([{ t: 'appear' }, { t: 'send' }], words)
    expect(text(l)).toEqual(['야생의 별가사리가 나타났다!', '가랏! 이상해씨!'])
    expect(l.map(x => x.side)).toEqual(['wild', 'mine'])
  })
  it('your move: who used what, then how the wild one took it (the HP it lost, the effect)', () => {
    const l = sceneLines([move('mine', 33, { eff: 'super', hp: 0.62 })], words)
    expect(text(l)).toEqual(['이상해씨의 몸통박치기! | 별가사리에게 38% 피해 · 효과는 굉장했다!'])
    expect(l[0].side).toBe('mine')
    expect(l[0].hp).toBe(0.62)
  })
  it('damage counts from the HP before: a second hit says only its own share', () => {
    const l = sceneLines([move('mine', 33, { hp: 0.7 }), move('mine', 22, { hp: 0.5 })], words)
    expect(l[1].sub).toBe('별가사리에게 20% 피해')
  })
  it('their move: how yours took it (no HP of yours, it never loses)', () => {
    const l = sceneLines([move('wild', 55, { eff: 'weak' }), move('wild', 55)], words)
    expect(text(l)).toEqual(['별가사리의 물대포! | 효과가 별로인 것 같다…', '별가사리의 물대포! | 이상해씨는 꿋꿋이 버텼다'])
    expect(l[0].side).toBe('wild')
  })
  it('no effect, a critical hit, a miss', () => {
    const l = sceneLines([move('mine', 33, { eff: 'none', hp: 1 }), move('mine', 33, { crit: true, hp: 0.5 }), move('wild', 55, { miss: true })], words)
    expect(l.map(x => x.sub)).toEqual(['효과가 없는 것 같다…', '급소에 맞았다! · 별가사리에게 50% 피해', '공격은 빗나갔다!'])
  })
  it('the wild one\'s HP on every move row after the first hit (their rows keep its last value)', () => {
    const l = sceneLines([move('mine', 33, { hp: 0.66 }), move('wild', 55)], words)
    expect(l.map(x => x.hp)).toEqual([0.66, 0.66])
  })
  it('the ball, each 딸깍 its own row, then a catch', () => {
    const l = sceneLines([{ t: 'ball', shakes: 3 }, { t: 'caught' }], words)
    expect(text(l)).toEqual(['몬스터볼을 던졌다!', '딸깍…', '딸깍…', '딸깍…', '신난다! 별가사리를 붙잡았다!'])
    expect(l.map(x => x.kind)).toEqual(['ball', 'shake', 'shake', 'shake', 'end'])
  })
  it('it breaks out after two shakes, or it runs', () => {
    expect(text(sceneLines([{ t: 'ball', shakes: 2 }, { t: 'broke' }], words))).toEqual(['몬스터볼을 던졌다!', '딸깍…', '딸깍…', '아앗! 볼에서 나와버렸다!'])
    expect(text(sceneLines([{ t: 'fled' }], words))).toEqual(['별가사리가 도망쳤다!'])
  })
  it('every row has a stable key', () => {
    const l = sceneLines([{ t: 'appear' }, { t: 'send' }, move('mine', 33), { t: 'ball', shakes: 3 }, { t: 'caught' }], words)
    expect(new Set(l.map(x => x.key)).size).toBe(l.length)
  })
  it('playback: a row each ~0.9 s, a 딸깍 faster, the first at once', () => {
    const l = sceneLines([{ t: 'appear' }, move('mine', 33), { t: 'ball', shakes: 2 }, { t: 'caught' }], words)
    const d = rowDelays(l)
    expect(d[0]).toBe(0)
    expect(d[1]).toBe(900)
    expect(d[3] - d[2]).toBe(700)
    expect(d.every((x, i) => i === 0 || x > d[i - 1])).toBe(true)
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
