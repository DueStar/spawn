/**
 * A wild Pokémon met in the flow: its small
 * box icon, 야생의 {name}{iga} 나타났다, →, then the ball and 잡았다 · Lv.n (with a hairline 새로 등록 for a first of its
 * species) or 놓쳤다. A shiny one says 색이 다른; a rare-or-above one names its tier in the tier's colour. A screen
 * reader hears it as one sentence (role="note"); the drawn line is hidden from it.
 *
 * A meeting that knows which Pokémon of yours met it can be opened as a battle scene under the line (src/chat/battle.ts,
 * battleText.ts: the moves each learned by level, the games' type effects, the ball; your Pokémon never faints): open for a
 * meeting seen live, folded behind "전투 보기" for older ones.
 *
 * It comes only from the game's own events (src/chat/wild.ts) and draws nothing in 업무 모드 (ChatView gives it no
 * entries there either). Its one entry animation (chat-game.css) plays once, for a meeting that happened while the
 * view was open (`wildNew`), never for one that was there when it opened or after a reload.
 */

import React, { useEffect, useState } from 'react'
import { josa, nameOf, t, useLang } from '../../i18n'
import { Button } from '@spawn-ui/react'
import { battleBeats, battleSeed, type BattleData } from '../../chat/battle'
import { battleDataNow, loadBattleData } from '../../chat/battleData'
import { sceneLines } from '../../chat/battleText'
import { iconUrl, pokemonById } from '../../theme'
import { TIER_LABEL, ballName, ballUrl } from '../../pokedexStore'
import type { WildEntry } from '../../chat/wild'
import { useChatContext } from './context'

/** The battle scene's lines under a meeting (the data is loaded the first time one is open) */
const BattleScene: React.FC<{ entry: WildEntry; data: BattleData }> = ({ entry, data }) => {
  const lang = useLang()
  const idx = lang === 'ko' ? 0 : lang === 'ja' ? 2 : 1
  const wildName = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  const mineName = nameOf(pokemonById(entry.partner!)) || `No.${entry.partner}`
  const species = (dex: number) => ({ types: pokemonById(dex)?.types ?? [], speed: data.speed[String(dex)] ?? 50 })
  const beats = battleBeats({
    wild: { dex: entry.dex, level: entry.level ?? 10 },
    mine: { dex: entry.partner!, level: entry.partnerLevel ?? entry.level ?? 5 },
    result: entry.kind,
    seed: battleSeed(entry.at, entry.dex),
  }, data, species)
  const lines = sceneLines(beats, {
    t,
    wildName, mineName,
    ballName: ballName(entry.ball ?? 'poke-ball'),
    ballEul: josa(ballName(entry.ball ?? 'poke-ball'), '을를'),
    iga: josa(wildName, '이가'), eul: josa(wildName, '을를'),
    moveName: id => data.moves[String(id)]?.n[idx] ?? String(id),
  })
  return (
    <div className="chat-battle">
      {lines.map(l => (
        <p key={l.key} className="chat-battle-line">
          <span>{l.text}</span>
          {l.hp !== undefined && <span className="chat-battle-hp" aria-hidden="true"><i style={{ width: `${Math.round(l.hp * 1000) / 10}%` }} /></span>}
        </p>
      ))}
    </div>
  )
}

export const WildRow: React.FC<{ rowKey: string; entry: WildEntry }> = ({ rowKey, entry }) => {
  const { workMode, wildNew, wildPlayed } = useChatContext()
  // decided once, when the row first mounts: a row scrolled out and back does not play again
  const [appear] = useState(() => !workMode && !!wildNew?.(rowKey))
  useEffect(() => { if (appear) wildPlayed?.(rowKey) }, [appear, rowKey, wildPlayed])
  // a scene: open for a meeting seen live; folded for older ones; none when the meeting does not know who met it
  // (an older meeting says who met it but not its level: the wild one's stands in, it is a story)
  const hasScene = entry.partner != null
  const [open, setOpen] = useState(appear)
  const [data, setData] = useState<BattleData | null>(battleDataNow)
  useEffect(() => {
    if (!hasScene || !open || data) return
    let alive = true
    loadBattleData().then(d => { if (alive) setData(d) }).catch(() => {})
    return () => { alive = false }
  }, [hasScene, open, data])
  if (workMode) return null

  const name = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  const iga = josa(name, '이가')
  const appeared = t('야생의 {name}{iga} 나타났다', { name, iga })
  const [before, after = ''] = t('야생의 {name}{iga} 나타났다', { iga }).split('{name}')
  const shiny = entry.shiny ? t('색이 다른') : null
  const tier = entry.tier && entry.tier !== 'common' ? TIER_LABEL[entry.tier] : null
  const result = entry.kind === 'catch' ? `${t('잡았다')}${entry.level !== null ? ` · Lv.${entry.level}` : ''}` : t('놓쳤다')
  const fresh = entry.kind === 'catch' && entry.newSpecies ? t('새로 등록') : null
  const sentence = [appeared, shiny, tier, result, fresh].filter(Boolean).join(', ')

  return (
    <div className={`chat-wild${appear ? ' appear' : ''}`} role="note">
      <span className="chat-sr">{sentence}</span>
      <span className="chat-wild-line" aria-hidden="true">
        {/* the Scarlet/Violet box icon, small (the games have no shiny icon: a shiny one says so in its tag) */}
        <img className="chat-wild-mon" src={iconUrl(entry.dex)} alt="" draggable={false} />
        <span>{before}<b>{name}</b>{after}</span>
        {shiny && <span className="chat-wild-tag">{shiny}</span>}
        {tier && <span className={`chat-wild-tier tier-${entry.tier}`}><i className="tdot" aria-hidden="true" />{tier}</span>}
        <span className="chat-wild-arrow">→</span>
        <span className="chat-wild-got">
          {entry.kind === 'catch' && <img className="chat-wild-ball" src={ballUrl(entry.ball)} alt="" draggable={false} />}
          {result}
        </span>
        {fresh && <span className="chat-wild-tag">{fresh}</span>}
        {hasScene && <Button variant="link" className="chat-link-btn chat-wild-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('접기') : t('전투 보기')}</Button>}
      </span>
      {hasScene && open && data && <BattleScene entry={entry} data={data} />}
    </div>
  )
}

export default WildRow
