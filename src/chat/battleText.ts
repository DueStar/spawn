/**
 * A wild battle scene told in the page's words (src/chat/battle.ts makes the beats, no words): one line per move with
 * its effect on the same line (as the games' text runs), the ball, its shakes, the end. Pure: the page's `t`, the names,
 * the Korean particles and a move's name in the page's language are passed in.
 */
import type { Beat, Effect } from './battle'

export interface SceneWords {
  t(key: string, vars?: Record<string, string | number>): string
  wildName: string
  mineName: string
  ballName: string
  /** the particle that follows the ball's name: 을/를 */
  ballEul: string
  /** the particle that follows the wild one's name: 이/가 and 을/를 (Korean only; other languages ignore them) */
  iga: string
  eul: string
  moveName(id: number): string
}

export interface SceneLine {
  key: string
  text: string
  /** the wild one's HP after this move (your moves only) */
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
  beats.forEach((b, i) => {
    const key = `${i}:${b.t}`
    switch (b.t) {
      case 'appear': out.push({ key, text: `${t('야생의 {name}{iga} 나타났다', { name: w.wildName, iga: w.iga })}!` }); break
      case 'send': out.push({ key, text: t('가랏! {name}!', { name: w.mineName }) }); break
      case 'move': {
        const used = t('{name}의 {move}!', { name: b.by === 'mine' ? w.mineName : w.wildName, move: w.moveName(b.move) })
        const parts = [used]
        if (b.miss) parts.push(t('공격은 빗나갔다!'))
        else {
          if (b.crit) parts.push(t('급소에 맞았다!'))
          const e = effectText(b.eff, t)
          if (e) parts.push(e)
        }
        out.push({ key, text: parts.join(' '), ...(b.hp !== null ? { hp: b.hp } : {}) })
        break
      }
      case 'ball':
        out.push({ key, text: t('{name}{eul} 던졌다!', { name: w.ballName, eul: w.ballEul }) })
        out.push({ key: `${key}:shakes`, text: Array.from({ length: b.shakes }, () => t('딸깍…')).join(' ') })
        break
      case 'caught': out.push({ key, text: t('신난다! {name}{eul} 붙잡았다!', { name: w.wildName, eul: w.eul }) }); break
      case 'broke': out.push({ key, text: t('아앗! 볼에서 나와버렸다!') }); break
      case 'fled': out.push({ key, text: t('{name}{iga} 도망쳤다!', { name: w.wildName, iga: w.iga }) }); break
    }
  })
  return out
}
