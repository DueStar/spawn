/**
 * The wild battle log under a meeting's line (WildRow.tsx draws it, after its 업무 모드 guard): the 기록 tab's rows — a
 * side mark and the actor's icon, what it did, how the other took it, the wild one's HP (src/chat/battleText.ts) —
 * played in one by one (`PlayingLog`, the result told last), or all at once with reduced motion.
 */
import React, { useEffect, useRef, useState } from 'react'
import { josa, nameOf, t, useLang } from '../../i18n'
import { battleBeats, battleSeed, type BattleData } from '../../chat/battle'
import { rowDelays, sceneLines, type SceneLine } from '../../chat/battleText'
import { iconUrl, pokemonById } from '../../theme'
import { ballName, ballUrl } from '../../pokedexStore'
import type { WildEntry } from '../../chat/wild'

/** The log's rows for a meeting (pure: the same meeting, the same rows) */
function battleRows(entry: WildEntry, data: BattleData, idx: number): SceneLine[] {
  const wildName = nameOf(pokemonById(entry.dex)) || `No.${entry.dex}`
  const mineName = nameOf(pokemonById(entry.partner!)) || `No.${entry.partner}`
  const species = (dex: number) => ({ types: pokemonById(dex)?.types ?? [], speed: data.speed[String(dex)] ?? 50 })
  const beats = battleBeats({
    wild: { dex: entry.dex, level: entry.level ?? 10 },
    mine: { dex: entry.partner!, level: entry.partnerLevel ?? entry.level ?? 5 },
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

/** The battle log under a meeting: its first `shown` rows */
export const BattleLog: React.FC<{ entry: WildEntry; data: BattleData; shown: number }> = ({ entry, data, shown }) => {
  const lang = useLang()
  const rows = battleRows(entry, data, lang === 'ko' ? 0 : lang === 'ja' ? 2 : 1)
  return (
    <div className="chat-battle" role="log">
      {rows.slice(0, shown).map(r => (
        <div key={r.key} className={`chat-battle-row side-${r.side} kind-${r.kind}`}>
          <i className="chat-battle-side" aria-hidden="true" />
          {r.kind === 'move' || r.kind === 'intro'
            ? <img className="chat-battle-mon" src={iconUrl(r.side === 'mine' ? entry.partner! : entry.dex)} alt="" draggable={false} />
            : r.kind === 'ball' ? <img className="chat-battle-mon chat-battle-ball" src={ballUrl(entry.ball ?? 'poke-ball')} alt="" draggable={false} />
            : <span className="chat-battle-mon" aria-hidden="true" />}
          <span className="chat-battle-text">
            <span className="chat-battle-line">{r.text}</span>
            {r.sub && <span className="chat-battle-sub">{r.sub}</span>}
          </span>
          {r.hp !== undefined && <span className="chat-battle-hp" aria-hidden="true"><i className={r.hp < 0.25 ? 'low' : r.hp < 0.5 ? 'mid' : undefined} style={{ width: `${Math.round(r.hp * 1000) / 10}%` }} /></span>}
        </div>
      ))}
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
export const PlayingLog: React.FC<{ entry: WildEntry; data: BattleData; play: boolean; onDone(): void }> = ({ entry, data, play, onDone }) => {
  const lang = useLang()
  const [delays] = useState(() => rowDelays(battleRows(entry, data, lang === 'ko' ? 0 : lang === 'ja' ? 2 : 1)))
  const { shown, done } = usePlayback(delays.length, delays, play)
  useEffect(() => { if (done) onDone() }, [done, onDone])
  return <BattleLog entry={entry} data={data} shown={shown} />
}
