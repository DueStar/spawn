/**
 * Which of the messages you sent are drawn folded in the chat: a long paste or a long brief would
 * fill the screen and bury what came before and after it. By lines or by characters; blank lines at the ends don't count.
 */

export const PROMPT_FOLD_LINES = 12
export const PROMPT_FOLD_CHARS = 700

/** The lines of a message, the blank ones at its ends not counted */
export function promptLines(text: string): number {
  return text.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n').length
}

export function isLongPrompt(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length > PROMPT_FOLD_CHARS || promptLines(text) > PROMPT_FOLD_LINES
}
