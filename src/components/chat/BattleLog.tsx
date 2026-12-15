/**
 * The wild battle under the meeting's line (WildRow.tsx draws it, after its 업무 모드 guard): the wild one's card with its
 * HP on top, one card per action under it (src/chat/battleText.ts), the result last; played in one by one
 * (`PlayingLog`), or all at once under reduced motion.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { josa, nameOf, t, useLang } from '../../i18n'
import { battleBeats, battleSeed, type BattleData } from '../../chat/battle'
import { rowDelays, sceneLines, type SceneLine } from '../../chat/battleText'
import { iconUrl, pokemonById } from '../../theme'
import { ballName, ballUrl } from '../../pokedexStore'
import type { WildEntry } from '../../chat/wild'
import { battleEnded, battleStarted } from '../../battleWatch'

/** The log's rows for a meeting (pure: the same meeting, the same rows) */
function battleRows(entry: WildEntry, data: BattleData, idx: number): SceneLine[] {
  const wildName = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  const mineName = nameOf(pokemonById(entry.partner!)) || `No.${entry.partner}`
  const species = (dex: number) => ({ types: pokemonById(dex)?.types ?? [], speed: data.speed[String(dex)] ?? 50 })
  const beats = battleBeats({
    wild: { dex: entry.dex, level: entry.level ?? 10 },
    mine: { dex: entry.partner!, level: entry.partnerLevel ?? entry.level ?? 5, moves: entry.partnerMoves },
    result: entry.kind,
    seed: battleSeed(entry.at, entry.dex),
  }, data, species)
  const ball = ballName(entry.ball ?? 'poke-ball')
  return sceneLines(beats, {
    t,
    wildName, mineName,
    ballName: ball, ballEul: josa(ball, '을를'),
    iga: josa(wildName, '이가'), eul: josa(wildName, '을를'), mineEun: josa(mineName, '은는'),
    moveName: id => data.moves[String(id)]?.n[idx] ?? String(id),
  })
}

/**
 * The battle under the meeting: the wild one's card on top (icon, name, Lv, its HP bar going down as the hits come in),
 * then one card per action, close together; the ball one card whose 딸깍… fill in one by one; the result last, an
 * outlined card ("신난다! …를 붙잡았다!" with "… · Lv.n · 새로 등록", or the getaway with "놓쳤다"). Its first `shown`
 * rows (src/chat/battleText.ts): the meeting's line above already says who appeared, so no opening rows here.
 */
export const BattleLog: React.FC<{ entry: WildEntry; data: BattleData; shown: number }> = ({ entry, data, shown }) => {
  const lang = useLang()
  const all = battleRows(entry, data, lang === 'ko' ? 0 : lang === 'ja' ? 2 : 1)
  const rows = all.slice(0, shown)
  const wildName = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  let hp = 1
  for (const r of rows) if (r.hp !== undefined) hp = r.hp
  const pct = Math.round(hp * 1000) / 10
  // cards: a 딸깍 goes into the ball's card
  const cards: { row: SceneLine; shakes: number }[] = []
  for (const r of rows) {
    if (r.kind === 'shake' && cards.length) cards[cards.length - 1].shakes++
    else cards.push({ row: r, shakes: 0 })
  }
  const lv = entry.level !== null && entry.level !== undefined ? ` · Lv.${entry.level}` : ''
  // a getaway with no ball thrown is the wild one's own card
  const thrown = all.some(r => r.kind === 'ball')
  return (
    <div className="chat-battle" role="log">
      <div className="chat-battle-foe">
        <img className="chat-battle-mon" src={iconUrl(entry.dex)} alt="" draggable={false} />
        <span className="chat-battle-foe-name"><b>{wildName}</b>{entry.level !== null && entry.level !== undefined && <span className="chat-battle-lv">Lv.{entry.level}</span>}</span>
        <span className="chat-battle-hp" aria-hidden="true"><i className={hp < 0.25 ? 'low' : hp < 0.5 ? 'mid' : undefined} style={{ width: `${pct}%` }} /></span>
        <span className="chat-battle-pct">{Math.round(hp * 100)}%</span>
      </div>
      {cards.map(({ row: r, shakes }) => {
        const end = r.kind === 'end'
        const sub = r.kind === 'ball'
          ? (shakes ? Array.from({ length: shakes }, () => t('딸깍…')).join(' ') : ' ')
          : end ? (entry.kind === 'catch' ? `${wildName}${lv}` : t('놓쳤다')) : r.sub
        return (
          <div key={r.key} className={`chat-battle-row side-${r.side} kind-${r.kind}`}>
            {r.kind === 'move' || (end && !thrown)
              ? <img className="chat-battle-mon" src={iconUrl(r.kind === 'move' && r.side === 'mine' ? entry.partner! : entry.dex)} alt="" draggable={false} />
              : <img className="chat-battle-mon chat-battle-ball" src={ballUrl(entry.ball ?? 'poke-ball')} alt="" draggable={false} />}
            <span className="chat-battle-text">
              <span className="chat-battle-line">{r.text}</span>
              {sub && <span className="chat-battle-sub">{sub}{end && entry.kind === 'catch' && entry.newSpecies && <span className="chat-wild-tag">{t('새로 등록')}</span>}</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * How many rows are shown, playing them in one by one from `start` (all at once with reduced motion); `done` once
 * the last is in. `play` false: all of them.
 */
function usePlayback(rows: number, delays: number[], play: boolean): { shown: number; done: boolean } {
  const [shown, setShown] = useState(() => (play && !reducedMotion() ? Math.min(1, rows) : Infinity))
  const timers = useRef<number[]>([])
  useEffect(() => {
    if (!play || reducedMotion() || !rows) { setShown(Infinity); return }
    setShown(1)
    timers.current = delays.slice(1).map((d, i) => window.setTimeout(() => setShown(i + 2), d))
    return () => { timers.current.forEach(clearTimeout); timers.current = [] }
  }, [play, rows, delays])
  return { shown, done: shown >= rows }
}

/** The log, playing (it tells the row when the last row is in) */
export const PlayingLog: React.FC<{ entry: WildEntry; data: BattleData; play: boolean; onDone?(): void }> = ({ entry, data, play, onDone }) => {
  const lang = useLang()
  // from the meeting as it is now: a meeting that learns its partner's level while playing gets the rows it will draw
  const idx = lang === 'ko' ? 0 : lang === 'ja' ? 2 : 1
  const { at, dex, partner, partnerLevel, level, kind, ball } = entry
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const delays = useMemo(() => rowDelays(battleRows(entry, data, idx)), [at, dex, partner, partnerLevel, level, kind, ball, data, idx])
  const { shown, done } = usePlayback(delays.length, delays, play)
  useEffect(() => { if (done) onDone?.() }, [done, onDone])
  // the side panel's 도감 card waits while a scene tells its result (src/battleWatch.ts)
  const playingScene = play && !done
  useEffect(() => {
    if (!playingScene) return
    const e = { at, dex }
    battleStarted(e)
    return () => battleEnded(e)
  }, [playingScene, at, dex])
  return <BattleLog entry={entry} data={data} shown={shown} />
}
