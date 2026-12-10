/**
 * What the session waits on the user for (status.asks), as cards with buttons, sending the same payload as the
 * PC's own cards (src/components/chat/AnswerSurface.tsx): a permission allow / always (when offered) / deny; a plan
 * 승인 / 계속 계획하기; one single-select question an option ('option', i) or its own words; several questions or a
 * multi-select one, picks per question and their own words, sent once ('options', picks, other). A card that cannot be
 * answered here (no hold, cut, not open) shows read-only with "PC에서 답해 주세요".
 */

import React, { useEffect, useState } from 'react'
import { t } from '../i18n'
import { answerable } from '../chat/answer'
import type { AnswerChoice, AskCard } from '../chat/types'
import { answer, type AnswerPayload } from './api'
import { reasonText } from './words'

type Send = (choice: AnswerChoice, option?: number, picks?: number[][], other?: (string | null)[]) => void

/** The payload for a card's answer: `other` only when some question has its own words */
export function answerPayload(id: string, card: AskCard, choice: AnswerChoice, option?: number, picks?: number[][], other?: (string | null)[]): AnswerPayload {
  return {
    id, holdId: card.holdId!, choice,
    ...(option !== undefined ? { option } : {}),
    ...(picks ? { picks } : {}),
    ...(other && other.some(w => w !== null) ? { other } : {}),
  }
}

function permissionWhat(card: AskCard): string {
  const i = card.input ?? {}
  return i.command ?? i.file ?? i.url ?? i.path ?? i.pattern ?? i.query ?? card.args ?? ''
}

const Card: React.FC<{ id: string; card: AskCard }> = ({ id, card }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canAnswer = answerable(card)
  // the status moved on (sent, timed out): taps may count again
  useEffect(() => { setBusy(false) }, [card.state])

  const send: Send = (choice, option, picks, other) => {
    if (!canAnswer || busy) return
    setBusy(true)
    setError(null)
    answer(answerPayload(id, card, choice, option, picks, other)).then(r => {
      if (r.ok) return
      // (a `hidden` refusal: the PC did not count this chat as shown that moment; it may be pressed again)
      setBusy(false)
      setError(reasonText(r.reason))
    })
  }

  const who = card.agent ? t('보조 에이전트') : null
  return (
    <div className="ask">
      <div className="ask-kind">
        {card.kind === 'permission' ? t('허락이 필요해요') : card.kind === 'plan' ? t('계획을 확인해 주세요') : t('질문')}
        {who && <> · {who}</>}
      </div>
      {card.kind === 'permission' && <PermissionBody card={card} />}
      {card.kind === 'plan' && card.input?.plan && <pre className="ask-pre">{card.input.plan}</pre>}
      {card.kind === 'question' && !canAnswer && <QuestionList card={card} />}

      {card.state === 'sent' ? <p className="ask-note">{t('답을 보냈어요')}</p>
        : !canAnswer ? <p className="ask-note">{t('PC에서 답해 주세요')}</p>
        : card.kind === 'permission' ? (
          <div className="ask-btns">
            <button type="button" className="btn solid" disabled={busy} onClick={() => send('allow')}>{t('허용')}</button>
            {card.always && <button type="button" className="btn" disabled={busy} onClick={() => send('always')}>{t('항상 허용')}</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => send('deny')}>{t('거부')}</button>
          </div>
        ) : card.kind === 'plan' ? (
          <div className="ask-btns">
            <button type="button" className="btn solid" disabled={busy} onClick={() => send('allow')}>{t('승인')}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => send('deny')}>{t('계속 계획하기')}</button>
          </div>
        ) : <QuestionForm card={card} busy={busy} send={send} />}
      {busy && <p className="ask-note">{t('보내는 중…')}</p>}
      {error && <p className="ask-error">{error}</p>}
    </div>
  )
}

const PermissionBody: React.FC<{ card: AskCard }> = ({ card }) => {
  const what = permissionWhat(card)
  return (
    <>
      <p className="ask-title">{card.tool}</p>
      {card.input?.description && <p className="ask-text">{card.input.description}</p>}
      {what && <pre className="ask-pre">{what}</pre>}
      {card.cwd && <p className="ask-sub">{card.cwd}</p>}
      {card.fetchPrompt && <p className="ask-sub">{card.fetchPrompt}</p>}
      {card.diff && <p className="ask-sub">{t('+{added} −{removed}줄', { added: card.diff.added, removed: card.diff.removed })}</p>}
      {card.always && <p className="ask-sub">{t('항상 허용하면 이 세션에 추가돼요: {rule}', { rule: card.always.rule })}</p>}
    </>
  )
}

type Q = { text: string; header?: string; multiSelect?: true; options: { label: string; description?: string }[] }
const questionsOf = (card: AskCard): Q[] => card.questions ?? (card.question ? [card.question] : [])

const QuestionList: React.FC<{ card: AskCard }> = ({ card }) => (
  <>
    {questionsOf(card).map((q, i) => (
      <div key={i} className="ask-q">
        <p className="ask-title">{q.header ? `${q.header} · ` : ''}{q.text}</p>
        <ol className="ask-list">{q.options.map((o, j) => <li key={j}>{o.label}{o.description ? ` — ${o.description}` : ''}</li>)}</ol>
      </div>
    ))}
  </>
)

const QuestionForm: React.FC<{ card: AskCard; busy: boolean; send: Send }> = ({ card, busy, send }) => {
  const qs = questionsOf(card)
  const several = !!card.questions
  const [picks, setPicks] = useState<number[][]>(() => qs.map(() => []))
  const [words, setWords] = useState<string[]>(() => qs.map(() => ''))
  const own = (qi: number) => (words[qi]?.trim() ? words[qi] : null)
  const ready = qs.length > 0 && qs.every((_, i) => (picks[i]?.length ?? 0) > 0 || own(i) !== null)
  const toggle = (qi: number, oi: number) => {
    setPicks(cur => cur.map((p, i) => (i !== qi ? p : !qs[qi].multiSelect ? [oi] : p.includes(oi) ? p.filter(x => x !== oi) : [...p, oi])))
    if (!qs[qi].multiSelect) setWords(cur => cur.map((w, i) => (i === qi ? '' : w)))
  }
  const setWord = (qi: number, v: string) => {
    setWords(cur => cur.map((w, i) => (i === qi ? v : w)))
    if (v.trim() && !qs[qi].multiSelect) setPicks(cur => cur.map((p, i) => (i === qi ? [] : p)))
  }
  const sendAll = () => { if (ready && !busy) send('options', undefined, several ? picks : [[]], qs.map((_, i) => own(i))) }

  if (!several) {
    const q = qs[0]
    if (!q) return null
    return (
      <div className="ask-q">
        <p className="ask-title">{q.header ? `${q.header} · ` : ''}{q.text}</p>
        <div className="ask-opts">
          {q.options.map((o, i) => (
            <button key={i} type="button" className="btn opt" disabled={busy} onClick={() => send('option', i)}>
              <span className="opt-label">{o.label}</span>
              {o.description && <span className="opt-desc">{o.description}</span>}
            </button>
          ))}
        </div>
        <div className="ask-words">
          <input className="field" value={words[0] ?? ''} disabled={busy} maxLength={2000} placeholder={t('답을 직접 적어 주세요')}
            aria-label={t('직접 입력한 답')} onChange={e => setWord(0, e.target.value)} />
          <button type="button" className="btn solid" disabled={busy || own(0) === null} onClick={sendAll}>{t('보내기')}</button>
        </div>
      </div>
    )
  }

  return (
    <>
      {qs.map((q, qi) => (
        <div key={qi} className="ask-q" role="group" aria-label={q.text}>
          <p className="ask-title">
            {q.header ? `${q.header} · ` : ''}{q.text}
            {q.multiSelect && <span className="ask-sub"> · {t('여러 개 고를 수 있어요')}</span>}
          </p>
          <div className="ask-opts">
            {q.options.map((o, oi) => {
              const on = picks[qi]?.includes(oi) ?? false
              return (
                <button key={oi} type="button" className={`btn opt pick${on ? ' on' : ''}`} aria-pressed={on} disabled={busy} onClick={() => toggle(qi, oi)}>
                  <span className="opt-label">{o.label}</span>
                  {o.description && <span className="opt-desc">{o.description}</span>}
                </button>
              )
            })}
          </div>
          <input className="field" value={words[qi] ?? ''} disabled={busy} maxLength={2000} placeholder={t('답을 직접 적어 주세요')}
            aria-label={t('직접 입력한 답')} onChange={e => setWord(qi, e.target.value)} />
        </div>
      ))}
      <div className="ask-btns">
        <button type="button" className="btn solid" disabled={busy || !ready} onClick={sendAll}>{t('보내기')}</button>
      </div>
    </>
  )
}

export const Asks: React.FC<{ id: string; asks: AskCard[] }> = ({ id, asks }) => (
  <div className="asks">
    {asks.map(card => <Card key={card.key} id={id} card={card} />)}
  </div>
)
