/**
 * 설정 › 세션 › 서브에이전트 조력자 (electron/settings.cjs `helpers`): which resting box Pokémon
 * works a subagent. order: random | high (level high first) | low; only: all | final (cannot
 * evolve further) | unevolved (can still evolve); noEvolve: a helper levels up but does not
 * evolve while helping. Read from the app's settings file when a helper is picked or grows.
 */
import { readFileSync } from 'node:fs'

export const HELPER_RULES = Object.freeze({ order: 'random', only: 'all', noEvolve: true })
const ORDERS = ['random', 'high', 'low']
const ONLY = ['all', 'final', 'unevolved']

/** The rules in `file` (a settings.json), each one that is missing or wrong at its default */
export function readHelperRules(file) {
  let h = null
  if (file) { try { h = JSON.parse(readFileSync(file, 'utf8'))?.helpers } catch { h = null } }
  return {
    order: ORDERS.includes(h?.order) ? h.order : HELPER_RULES.order,
    only: ONLY.includes(h?.only) ? h.only : HELPER_RULES.only,
    noEvolve: typeof h?.noEvolve === 'boolean' ? h.noEvolve : HELPER_RULES.noEvolve,
  }
}
