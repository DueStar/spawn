/**
 * Who answered, when. A session's Pokémon changes when you send out another one; the chat draws each answer's head with
 * the Pokémon the session had AT THAT TIME, so a swap changes only what is said after it (never the past).
 * `src/castHistory.ts` is the pure part: the steps of a session's cast, and which one a time falls in.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HISTORY_MAX, pushStep, stepAt, type CastStep } from '../src/castHistory'

const ROOT = join(__dirname, '..')
const step = (at: number, dex: number, shiny = false): CastStep => ({ at, dex, shiny })

describe('pushStep', () => {
  it('appends a change, in time order', () => {
    expect(pushStep([step(0, 4)], step(100, 7))).toEqual([step(0, 4), step(100, 7)])
  })
  it('the same Pokémon again is no new step', () => {
    expect(pushStep([step(0, 4)], step(100, 4))).toEqual([step(0, 4)])
    expect(pushStep([step(0, 4)], step(100, 4, true))).toEqual([step(0, 4), step(100, 4, true)])
  })
  it('keeps the newest HISTORY_MAX, and never touches the list it was given', () => {
    let steps: CastStep[] = []
    const first = steps
    for (let i = 0; i < HISTORY_MAX + 10; i++) steps = pushStep(steps, step(i, 1 + (i % 2)))
    expect(steps).toHaveLength(HISTORY_MAX)
    expect(steps.at(-1)!.at).toBe(HISTORY_MAX + 9)
    expect(first).toEqual([])
  })
})

describe('stepAt: the Pokémon a time falls in', () => {
  const steps = [step(0, 4), step(1000, 7), step(2000, 25)]
  it('the step in force at that time: the last one not after it', () => {
    expect(stepAt(steps, 500)?.dex).toBe(4)
    expect(stepAt(steps, 1000)?.dex).toBe(7)
    expect(stepAt(steps, 1999)?.dex).toBe(7)
    expect(stepAt(steps, 99999)?.dex).toBe(25)
  })
  it('before the first step: the first (the earliest known)', () => {
    expect(stepAt([step(500, 9)], 100)?.dex).toBe(9)
  })
  it('no time (a row with none) or no steps: nothing said, the caller uses the current one', () => {
    expect(stepAt(steps, null)).toBeNull()
    expect(stepAt([], 100)).toBeNull()
  })
})

describe('the chat draws it', () => {
  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8')
  it('a turn head takes the Pokémon of its own time (whoAt), the working line the current one', () => {
    const view = read('src', 'components', 'ChatView.tsx')
    expect(view).toMatch(/whoAt\?: \(at: number \| null\) => ChatWho/)
    expect(view).toMatch(/case 'turn-head'[\s\S]*?whoAt\(row\.at\)/)
  })
  it('the cast records its steps when a session\'s Pokémon changes; the widget hands the chat whoAt', () => {
    expect(read('src', 'theme.ts')).toMatch(/pushStep\(/)
    expect(read('src', 'Widget.tsx')).toMatch(/whoAt=\{/)
  })
})
