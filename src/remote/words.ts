/**
 * The phone page's words for what the PC answered: every refusal reason as a sentence (Korean keys, src/i18n.ts),
 * and a short default name for this device.
 */

import { t } from '../i18n'

const REASONS: Record<string, string> = {
  network: 'PC에 닿지 않아요. 연결을 확인해 주세요',
  unauthorized: '연결이 끊겼어요. 다시 연결해 주세요',
  page: 'PC 화면이 답하지 않아요. 잠시 뒤에 다시 해 주세요',
  off: '폰에서 쓰기가 꺼져 있어요',
  'no-session': '이 세션을 찾지 못했어요',
  'not-claude': 'Claude Code 세션이 아니에요',
  unarmed: '이 세션은 채팅 보기를 쓸 수 없어요',
  duplicate: '방금 같은 글을 보냈어요',
  sending: '앞의 글을 아직 보내는 중이에요',
  waiting: '세션이 답을 기다리는 중이라 보낼 수 없어요',
  screen: 'PC의 입력 칸을 읽지 못했어요',
  'prompt-busy': 'PC의 입력 칸에 다른 글이 있어요',
  deck: 'PC의 세션 보드에 떠 있는 세션이에요. 보드에서 보내 주세요',
  'prompt-unknown': 'PC의 입력 칸을 읽지 못했어요',
  empty: '보낼 글이 없어요',
  'too-long': '글이 너무 길어요 (20,000자까지)',
  images: '그림은 보낼 수 없어요',
  gone: '이미 끝난 질문이에요',
  hidden: '보내지 못했어요 · 다시 눌러 주세요',
  'not-answerable': '여기서는 답할 수 없어요. PC에서 답해 주세요',
  'not-working': '지금은 멈출 일이 없어요',
  debounced: '방금 멈췄어요',
  code: '코드가 맞지 않아요',
  expired: '코드 시간이 지났어요. PC에서 새 코드를 받아 주세요',
  'too-many': '너무 많이 틀렸어요. 잠시 뒤에 다시 해 주세요',
  busy: '너무 많이 틀렸어요. 잠시 뒤에 다시 해 주세요',
  auth: '연결이 끊겼어요. 다시 연결해 주세요',
  'not-watching': '이 세션을 다시 열어 주세요',
  refused: 'PC가 이 세션을 열어 주지 않았어요',
}

/** The words for a refusal; one not known shows with its code */
export function reasonText(reason: string): string {
  const k = REASONS[reason]
  return k ? t(k) : t('하지 못했어요 ({reason})', { reason })
}

const STATES: Record<string, string> = {
  working: '일하는 중', waiting: '답 기다림', idle: '쉬는 중', starting: '준비 중', ended: '끝남',
  running: '실행 중', exited: '종료됨',
}
export const stateText = (state: string) => (STATES[state] ? t(STATES[state]) : state)

/** "Android · Chrome", "iPhone · Safari" …: the name the PC lists this device under, until changed */
export function shortDeviceName(ua: string): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ''
  return [os, browser].filter(Boolean).join(' · ') || 'Phone'
}
