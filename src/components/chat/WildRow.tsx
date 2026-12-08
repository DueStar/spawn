/**
 * A wild Pokémon met in the flow: its small
 * box icon, 야생의 {name}{iga} 나타났다, →, then the ball and 잡았다 · Lv.n (with a hairline 새로 등록 for a first of its
 * species) or 놓쳤다. A shiny one says 색이 다른; a rare-or-above one names its tier in the tier's colour. A screen
 * reader hears it as one sentence (role="note"); the drawn line is hidden from it.
 *
 * A meeting that knows which Pokémon of yours met it can open its battle under the line (src/chat/battle.ts,
 * battleText.ts, BattleLog.tsx: moves each learned by level, the games' type effects, the ball; yours never faints):
 * the wild one's HP card on top, one card per action, the result as the last card. While it is open the line keeps
 * no result (the last card tells it); folded, the line is the old one-line row with its result. Open and playing for
 * a meeting seen live; folded behind "전투 보기" for older ones, playing when opened. Reduced motion: all at once.
 *
 * It comes only from the game's own events (src/chat/wild.ts) and draws nothing in 업무 모드 (ChatView gives it no
 * entries there either). Its one entry animation (chat-game.css) plays once, for a meeting that happened while the
 * view was open (`wildNew`), never for one that was there when it opened or after a reload.
 */

import React, { useEffect, useState } from 'react'
import { josa, nameOf, t, useLang } from '../../i18n'
import { Button } from '@spawn-ui/react'
import type { BattleData } from '../../chat/battle'
import { PlayingLog } from './BattleLog'
import { battleDataNow, loadBattleData } from '../../chat/battleData'
import { iconUrl, pokemonById } from '../../theme'
import { TIER_LABEL, ballName, ballUrl } from '../../pokedexStore'
import type { WildEntry } from '../../chat/wild'
import { useChatContext } from './context'

export const WildRow: React.FC<{ rowKey: string; entry: WildEntry }> = ({ rowKey, entry }) => {
  const { workMode, wildNew, wildPlayed } = useChatContext()
  // decided once, when the row first mounts: a row scrolled out and back does not play again
  const [appear] = useState(() => !workMode && !!wildNew?.(rowKey))
  useEffect(() => { if (appear) wildPlayed?.(rowKey) }, [appear, rowKey, wildPlayed])
  // a scene: open for a meeting seen live; folded for older ones; none when the meeting does not know who met it
  // (an older meeting says who met it but not its level: the wild one's stands in, it is a story)
  const hasScene = entry.partner != null
  const [open, setOpen] = useState(appear)
  // the result is told by the log's last card while it is open; the line says it when folded (as the old one-line row)
  const [failed, setFailed] = useState(false)
  const [playKey, setPlayKey] = useState(0)
  const [data, setData] = useState<BattleData | null>(battleDataNow)
  useEffect(() => {
    if (!hasScene || !open || data) return
    let alive = true
    loadBattleData().then(d => { if (alive) setData(d) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [hasScene, open, data])
  if (workMode) return null

  const name = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  const iga = josa(name, '이가')
  const appeared = t('야생의 {name}{iga} 나타났다', { name, iga })
  const [before, after = ''] = t('야생의 {name}{iga} 나타났다', { iga }).split('{name}')
  const shiny = entry.shiny ? t('색이 다른') : null
  const tier = entry.tier && entry.tier !== 'common' ? TIER_LABEL[entry.tier] : null
  // the line keeps its result until the log is actually drawn (the battle data may still be on its way)
  const told = !(hasScene && open && data && !failed)
  const result = !told ? null : entry.kind === 'catch' ? `${t('잡았다')}${entry.level !== null ? ` · Lv.${entry.level}` : ''}` : t('놓쳤다')
  const fresh = told && entry.kind === 'catch' && entry.newSpecies ? t('새로 등록') : null
  // met by the Pokémon helping a sub-agent: a small 보조 after the name
  const helper = entry.helper ? t('보조') : null
  const sentence = [appeared, entry.helper ? t('보조 에이전트의 포켓몬이 만남') : null, shiny, tier, result, fresh].filter(Boolean).join(', ')

  return (
    <div className={`chat-wild${appear ? ' appear' : ''}`} role="note">
      <span className="chat-sr">{sentence}</span>
      <span className="chat-wild-line" aria-hidden="true">
        {/* the Scarlet/Violet box icon, small (the games have no shiny icon: a shiny one says so in its tag) */}
        <img className="chat-wild-mon" src={iconUrl(entry.dex)} alt="" draggable={false} />
        <span>{before}<b>{name}</b>{after}</span>
        {helper && <span className="chat-wild-tag">{helper}</span>}
        {shiny && <span className="chat-wild-tag">{shiny}</span>}
        {tier && <span className={`chat-wild-tier tier-${entry.tier}`}><i className="tdot" aria-hidden="true" />{tier}</span>}
        {told && <span className="chat-wild-arrow">→</span>}
        {told && <span className="chat-wild-got">
          {told && entry.kind === 'catch' && <img className="chat-wild-ball" src={ballUrl(entry.ball)} alt="" draggable={false} />}
          {result}
        </span>}
        {fresh && <span className="chat-wild-tag">{fresh}</span>}
        {hasScene && <Button variant="link" className="chat-link-btn chat-wild-more" aria-expanded={open} onClick={() => { if (!open) setPlayKey(k => k + 1); setOpen(!open) }}>{open ? t('접기') : t('전투 보기')}</Button>}
      </span>
      {hasScene && open && data && <PlayingLog key={playKey} entry={entry} data={data} play />}
    </div>
  )
}

export default WildRow
