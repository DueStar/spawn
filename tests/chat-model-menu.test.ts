import { describe, expect, it } from 'vitest'
import { MODELS, modelOn } from '../src/components/chat/ControlRow'

describe('the model menu', () => {
  it('offers the newest Opus and Sonnet by their full names, for sessions whose Claude Code is older', () => {
    expect(MODELS.map(m => m.alias)).toEqual(expect.arrayContaining(['claude-opus-5-6', 'claude-sonnet-5-6', 'opus', 'sonnet']))
  })
  it('marks one entry: the full name when it is offered, else the family', () => {
    expect(modelOn('Opus 5.6')).toBe('claude-opus-5-6')
    expect(modelOn('claude-sonnet-5-6')).toBe('claude-sonnet-5-6')
    expect(modelOn('Opus 5.6 (1M context)')).toBe('claude-opus-5-6')
    expect(modelOn('claude-opus-5-6[1m]')).toBe('claude-opus-5-6')
    expect(modelOn('Opus 5.5')).toBe('opus')
    expect(modelOn('Fable 5.2')).toBe('fable')
    expect(modelOn('something else')).toBeNull()
    expect(modelOn(null)).toBeNull()
  })
})
