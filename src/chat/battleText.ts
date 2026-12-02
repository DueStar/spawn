/**
 * A wild battle scene told as log rows in the page's words (src/chat/battle.ts makes the beats, no words), the 기록 tab's
 * look: who acted (`side`: the row's mark and icon), a bold line of what it did, a quiet second line of how the other
 * took it ("꼬렛에게 38% 피해 · 효과는 굉장했다!", "이브이는 꿋꿋이 버텼다"). The wild one's HP rides on every move row
 * from the first hit; yours is never shown (it never loses). The ball, each 딸깍 its own row, then the end.
 * `rowDelays` is when each row comes in when the scene plays (the result is told last: that is the fun).
 * Pure: the page's `t`, the names, the Korean particles and a move's name in the page's language are passed in.
 */
import type { Beat, Effect } from './battle'

export interface SceneWords {
  t(key: string, vars?: Record<string, string | number>): string
  wildName: string
  mineName: string
  ballName: string
  /** the particle that follows the ball's name: 을/를 */
  ballEul: string
  /** the particles that follow the wild one's name: 이/가 and 을/를; yours: 은/는 (Korean only; others ignore them) */
  iga: string
  eul: string
  mineEun: string
  moveName(id: number): string
}

export type RowKind = 'intro' | 'move' | 'ball' | 'shake' | 'end'

export interface SceneLine {
  key: string
  kind: RowKind
  /** whose row it is: its mark and its icon (the ball and the end are yours: you threw it) */
  side: 'mine' | 'wild'
  text: string
  /** how it was taken, quiet under the line */
  sub?: string
  /** the wild one's HP after this row (0..1), on move rows from the first hit */
  hp?: number
}

function effectText(eff: Effect, t: SceneWords['t']): string | null {
  if (eff === 'super') return t('효과는 굉장했다!')
  if (eff === 'weak') return t('효과가 별로인 것 같다…')
  if (eff === 'none') return t('효과가 없는 것 같다…')
  return null
}

export function sceneLines(beats: Beat[], w: SceneWords): SceneLine[] {
  const { t } = w
  const out: SceneLine[] = []
  let hp: number | undefined
  beats.forEach((b, i) => {
    const key = `${i}:${b.t}`
    switch (b.t) {
      case 'appear': out.push({ key, kind: 'intro', side: 'wild', text: `${t('야생의 {name}{iga} 나타났다', { name: w.wildName, iga: w.iga })}!` }); break
      case 'send': out.push({ key, kind: 'intro', side: 'mine', text: t('가랏! {name}!', { name: w.mineName }) }); break
      case 'move': {
        const text = t('{name}의 {move}!', { name: b.by === 'mine' ? w.mineName : w.wildName, move: w.moveName(b.move) })
        const took: string[] = []
        if (b.miss) took.push(t('공격은 빗나갔다!'))
        else {
          if (b.crit) took.push(t('급소에 맞았다!'))
          if (b.by === 'mine' && b.hp !== null) {
            const lost = Math.round(((hp ?? 1) - b.hp) * 100)
            if (lost > 0) took.push(t('{name}에게 {n}% 피해', { name: w.wildName, n: lost }))
          }
          const e = effectText(b.eff, t)
          if (e) took.push(e)
          if (b.by === 'wild' && !took.length) took.push(t('{name}{eun} 꿋꿋이 버텼다', { name: w.mineName, eun: w.mineEun }))
        }
        if (b.by === 'mine' && b.hp !== null) hp = b.hp
        out.push({ key, kind: 'move', side: b.by, text, ...(took.length ? { sub: took.join(' · ') } : {}), ...(hp !== undefined ? { hp } : {}) })
        break
      }
      case 'ball':
        out.push({ key, kind: 'ball', side: 'mine', text: t('{name}{eul} 던졌다!', { name: w.ballName, eul: w.ballEul }) })
        for (let s = 0; s < b.shakes; s++) out.push({ key: `${key}:${s}`, kind: 'shake', side: 'mine', text: t('딸깍…') })
        break
      case 'caught': out.push({ key, kind: 'end', side: 'mine', text: t('신난다! {name}{eul} 붙잡았다!', { name: w.wildName, eul: w.eul }) }); break
      case 'broke': out.push({ key, kind: 'end', side: 'wild', text: t('아앗! 볼에서 나와버렸다!') }); break
      case 'fled': out.push({ key, kind: 'end', side: 'wild', text: t('{name}{iga} 도망쳤다!', { name: w.wildName, iga: w.iga }) }); break
    }
  })
  return out
}

/** A row's wait before the next one when the scene plays: a 딸깍 comes quicker, the rest at reading pace */
const ROW_MS = 900
const SHAKE_MS = 700

/** When each row comes in (ms from the start), the first at once */
export function rowDelays(lines: SceneLine[]): number[] {
  let at = 0
  return lines.map((l, i) => {
    if (i > 0) at += l.kind === 'shake' ? SHAKE_MS : ROW_MS
    return at
  })
}
