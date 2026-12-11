import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error plain JS server module
import { knownMoves, remindable } from '../server/moves.js'
import { learnedMoves, type BattleData } from '../src/chat/battle'
import { wildEntries } from '../src/chat/wild'

const data = JSON.parse(readFileSync(join(__dirname, '../server/battle-data.json'), 'utf8')) as BattleData

describe('the moves a Pokémon knows', () => {
  it('server and battle scene agree, with and without remembered moves', () => {
    for (const dex of [1, 25, 133, 193, 211, 1011]) for (const level of [1, 15, 33, 60]) {
      expect(knownMoves(dex, level, data)).toEqual(learnedMoves(dex, level, data))
      expect(knownMoves(dex, level, data, [246])).toEqual(learnedMoves(dex, level, data, [246]))
    }
  })
  it('a remembered move is among the four, newest last', () => {
    const four = knownMoves(133, 60, data, [608])
    expect(four).toHaveLength(4)
    expect(four.at(-1)).toBe(608)
  })
  it('remindable lists level-up moves and a move an evolution needs (드래곤옐 for 과미르)', () => {
    expect(remindable(211, data, [839])).toContain(839)
    expect(remindable(1011, data, [913])).toContain(913)
    expect(remindable(1011, data, [913]).filter((m: number) => m === 913)).toHaveLength(1)
  })
  it('a catch carries the partner\'s remembered moves to the scene', () => {
    const [e] = wildEntries([{ kind: 'catch', id: 16, at: 1, sessionId: 's', level: 5, partner: 25, partnerLevel: 20, partnerMoves: [85, 246] }] as never, 's', { from: 0, to: 9 })
    expect(e.partnerMoves).toEqual([85, 246])
  })
})
