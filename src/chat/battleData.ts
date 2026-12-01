/**
 * The wild battle scene's data (server/battle-data.json, from tools/fetch-pokemon-moves.py): about 190 KB of moves, level-up
 * learnsets and the type chart. Loaded the first time a scene is opened (a dynamic import: not in the first bundle) and
 * kept. `setBattleData` is for tests, which hand it in.
 */
import type { BattleData } from './battle'

let data: BattleData | null = null
let loading: Promise<BattleData> | null = null

export function battleDataNow(): BattleData | null { return data }

export function setBattleData(d: BattleData | null): void { data = d }

export function loadBattleData(): Promise<BattleData> {
  if (data) return Promise.resolve(data)
  loading ??= import('../../server/battle-data.json').then(m => { data = ((m as unknown as { default?: BattleData }).default ?? m) as unknown as BattleData; return data })
  return loading
}
