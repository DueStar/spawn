/**
 * src/chat/battle.ts — the wild battle scene: the beats of a meeting (appear, send out, moves with their effect, the ball),
 * made from the game's own moves, level-up learnsets and type chart. Pure and seeded: the same meeting is the same scene
 * every time it is opened. The result (caught / got away) is the server's; the scene only tells it. Your Pokémon never faints.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { battleBeats, battleSeed, effectiveness, learnedMoves, type BattleData, type Beat } from '../src/chat/battle'

const ROOT = join(__dirname, '..')
const data = JSON.parse(readFileSync(join(ROOT, 'server', 'battle-data.json'), 'utf8')) as BattleData
const rows = JSON.parse(readFileSync(join(ROOT, 'server', 'pokemon-data.json'), 'utf8')) as { id: number; types: string[]; speed: number }[]
const species = (dex: number) => rows.find(r => r.id === dex)!
const SQUIRTLE = 7, CHARMANDER = 4, BULBASAUR = 1, STARYU = 120, METAPOD = 11, PIKACHU = 25

const base = { wild: { dex: STARYU, level: 12 }, mine: { dex: BULBASAUR, level: 14 }, result: 'catch' as const, seed: 7 }
const run = (over: Partial<typeof base> & { result?: 'catch' | 'flee' } = {}) => battleBeats({ ...base, ...over }, data, species)
const moveBeats = (b: Beat[]) => b.filter((x): x is Extract<Beat, { t: 'move' }> => x.t === 'move')

describe('effectiveness: the chart, for one or two defending types', () => {
  const t = (id: string) => data.types.findIndex(x => x.id === id)
  it('super, weak, none, normal', () => {
    expect(effectiveness(t('water'), ['fire'], data)).toBe('super')
    expect(effectiveness(t('fire'), ['water'], data)).toBe('weak')
    expect(effectiveness(t('ground'), ['flying'], data)).toBe('none')
    expect(effectiveness(t('normal'), ['normal'], data)).toBe('normal')
  })
  it('two types multiply: grass vs water/ground is 4× (super); fire vs water/rock is 0.25× (weak); a none wins', () => {
    expect(effectiveness(t('grass'), ['water', 'ground'], data)).toBe('super')
    expect(effectiveness(t('fire'), ['water', 'rock'], data)).toBe('weak')
    expect(effectiveness(t('electric'), ['water', 'ground'], data)).toBe('none')
    expect(effectiveness(t('fire'), ['water', 'grass'], data)).toBe('normal') // ½ × 2
  })
})

describe('learnedMoves: what a Pokémon of a level knows (the newest four it learned by then)', () => {
  it('only moves of its level or lower, at most four, newest last', () => {
    const list = learnedMoves(BULBASAUR, 14, data)
    expect(list.length).toBeGreaterThan(0)
    expect(list.length).toBeLessThanOrEqual(4)
    for (const id of list) {
      const learnedAt = data.learn[String(BULBASAUR)].filter(([m]) => m === id).map(([, lv]) => lv)
      expect(Math.min(...learnedAt)).toBeLessThanOrEqual(14)
    }
  })
  it('a level-3 Charmander has Scratch (10) and Ember (52, from level 4) is not yet known', () => {
    const list = learnedMoves(CHARMANDER, 3, data)
    expect(list).toContain(10)
    expect(list).not.toContain(52)
  })
  it('a Pokémon with no damaging level-up move still gets one move to use (Tackle)', () => {
    const list = learnedMoves(METAPOD, 10, data)
    expect(list.some(id => data.moves[String(id)].p > 0)).toBe(true)
  })
})

describe('a scene', () => {
  it('the same meeting is the same scene; another seed is another', () => {
    expect(run()).toEqual(run())
    const seeds = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(run({ seed: i }))))
    expect(seeds.size).toBeGreaterThan(5)
  })
  it('it begins with the wild one appearing and your Pokémon sent out', () => {
    const b = run()
    expect(b[0]).toEqual({ t: 'appear' })
    expect(b[1]).toEqual({ t: 'send' })
  })
  it('two or three rounds: each round is yours then theirs (or theirs then yours when they are faster)', () => {
    for (let seed = 0; seed < 40; seed++) {
      const moves = moveBeats(run({ seed }))
      expect(moves.length % 2).toBe(0)
      expect(moves.length / 2).toBeGreaterThanOrEqual(2)
      expect(moves.length / 2).toBeLessThanOrEqual(3)
      const firstBy = moves[0].by
      moves.forEach((m, i) => expect(m.by).toBe(i % 2 === 0 ? firstBy : firstBy === 'mine' ? 'wild' : 'mine'))
    }
  })
  it('the faster one moves first (yours when equal)', () => {
    // Pikachu (90) over Metapod (35); Metapod over nothing slower: Bulbasaur (45) is slower than Staryu (115)
    expect(moveBeats(run({ mine: { dex: PIKACHU, level: 20 }, wild: { dex: METAPOD, level: 10 } }))[0].by).toBe('mine')
    expect(moveBeats(run({ mine: { dex: BULBASAUR, level: 20 }, wild: { dex: STARYU, level: 20 } }))[0].by).toBe('wild')
  })
  it('every move is one the side knows at its level; its effect is what the chart says', () => {
    for (let seed = 0; seed < 40; seed++) {
      for (const m of moveBeats(run({ seed }))) {
        const side = m.by === 'mine' ? base.mine : base.wild
        const foe = m.by === 'mine' ? base.wild : base.mine
        expect(learnedMoves(side.dex, side.level, data), `seed ${seed}`).toContain(m.move)
        const mv = data.moves[String(m.move)]
        expect(m.eff).toBe(effectiveness(mv.t, species(foe.dex).types, data))
      }
    }
  })
  it('a miss or a no-effect move does no damage; a hit of yours lowers the wild one\'s HP, never to zero', () => {
    for (let seed = 0; seed < 80; seed++) {
      let hp = 1
      for (const m of moveBeats(run({ seed }))) {
        if (m.by === 'wild') { expect(m.hp, 'their move shows no bar').toBeNull(); continue }
        expect(m.hp).not.toBeNull()
        expect(m.hp!).toBeLessThanOrEqual(hp)
        expect(m.hp!).toBeGreaterThanOrEqual(0.1)
        if (m.miss || m.eff === 'none') expect(m.hp).toBe(hp)
        hp = m.hp!
      }
    }
  })
  it('your Pokémon never faints: no beat says so, and a scene has no beat but these', () => {
    const KNOWN = new Set(['appear', 'send', 'move', 'ball', 'caught', 'broke', 'fled'])
    for (let seed = 0; seed < 60; seed++) for (const b of run({ seed })) expect(KNOWN.has(b.t)).toBe(true)
  })
})

describe('how it ends follows the result', () => {
  it('caught: the ball is thrown, it shakes three times, caught — last', () => {
    for (let seed = 0; seed < 40; seed++) {
      const b = run({ seed, result: 'catch' })
      expect(b.at(-1)).toEqual({ t: 'caught' })
      expect(b.at(-2)).toEqual({ t: 'ball', shakes: 3 })
    }
  })
  it('got away: either it breaks out of the ball after one or two shakes, or it runs before the throw — last', () => {
    const ends = new Set<string>()
    for (let seed = 0; seed < 80; seed++) {
      const b = run({ seed, result: 'flee' })
      const last = b.at(-1)!
      expect(['broke', 'fled']).toContain(last.t)
      ends.add(last.t)
      if (last.t === 'broke') { const ball = b.at(-2) as Extract<Beat, { t: 'ball' }>; expect(ball.t).toBe('ball'); expect([1, 2]).toContain(ball.shakes) }
      else expect(b.some(x => x.t === 'ball')).toBe(false)
      expect(b.some(x => x.t === 'caught')).toBe(false)
    }
    expect(ends.size).toBe(2)
  })
})

describe('without a partner, and the seed', () => {
  it('no Pokémon of yours (no partner known): no scene, the caller keeps the one-line row', () => {
    expect(battleBeats({ ...base, mine: null }, data, species)).toEqual([])
  })
  it('the seed comes from the meeting (its time and species), the same for the same meeting', () => {
    expect(battleSeed(1_700_000_000_000, 120)).toBe(battleSeed(1_700_000_000_000, 120))
    expect(battleSeed(1_700_000_000_000, 120)).not.toBe(battleSeed(1_700_000_000_001, 120))
    expect(Number.isInteger(battleSeed(1_700_000_000_000, 120))).toBe(true)
  })
  it('a Pokémon with no damaging move at all (Metapod) still has a scene', () => {
    const b = run({ mine: { dex: METAPOD, level: 10 }, wild: { dex: SQUIRTLE, level: 10 } })
    expect(moveBeats(b).length).toBeGreaterThanOrEqual(4)
  })
})
