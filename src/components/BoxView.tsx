/**
 * BoxView — the PC: every caught Pokémon in one box. Pick a Pokémon to see
 * its traits and catch story; drag it to arrange the box, or release one that
 * is not working. The grid fills the width; it shows the SV box icons by default
 * (small, many to a screen) or the HOME pictures; the detail card is always
 * the HOME picture, the one that shows a shiny's colours.
 * (30 to a box, 6 × 5 like the games, was tried in 1.3.13–1.3.14 and rolled back.)
 */

import React, { useMemo, useRef, useState } from 'react'
import { trackPointerDrag } from '../pointerDrag'
import { pokemonById, spriteUrl, iconUrl, POKEMON } from '../theme'
import { bridge } from '../desktop'
import { t, locale, nameOf, statName, useLang, josa } from '../i18n'
import { usePokedex, TIER_LABEL, NATURE_BY_ID, genderMark, sourceText, placeText, ballName, levelOf, minutesToNext, BALL_BY_ID, BALL_TIER_LABEL, type Mon, type Tier } from '../pokedexStore'
import { PokeBall, SearchIcon } from './Icons'
import { EggIcon } from './EggIcon'
import { DUP_KEEP_MAX, dustRange, dustRangeOf, formatDust, isPrecious, pickDuplicates, readDupOptions, stageOf, type DupOptions, type DupSkip } from '../shop'
import { Checkbox, SegmentedControl, Switch } from '@spawn-ui/react'
import { MinusIcon, PlusIcon } from './chat/ChatIcons'
import { ItemArt } from './ItemArt'

type Sort = 'mine' | 'recent' | 'dex' | 'tier' | 'steps'
/** The sort is remembered: an arranged box opens in its own order */
const SORT_KEY = 'spawn-box-sort'
const SORTS: Sort[] = ['mine', 'recent', 'dex', 'tier', 'steps']
function savedSort(): Sort {
  try { const v = localStorage.getItem(SORT_KEY) as Sort | null; return v && SORTS.includes(v) ? v : 'recent' } catch { return 'recent' }
}
type Look = 'icon' | 'art'
const LOOK_KEY = 'spawn.boxLook'
function readLook(): Look {
  try { return localStorage.getItem(LOOK_KEY) === 'art' ? 'art' : 'icon' } catch { return 'icon' }
}
/** 겹친 포켓몬 고르기's options, remembered */
const DUP_KEY = 'spawn-box-dup'
function savedDup(): DupOptions {
  try { return readDupOptions(localStorage.getItem(DUP_KEY)) } catch { return readDupOptions(null) }
}
const DUP_SKIPS: DupSkip[] = ['sub', 'legendary', 'mythical', 'shiny']
const TIER_RANK: Record<Tier, number> = { mythical: 0, legendary: 1, sub: 2, rare: 3, common: 4 }
const HOW: Record<string, string> = { starter: '스타팅', gift: '여행의 시작', attendance: '출석 조우', pity: '야생', wild: '야생', egg: '알', mystery: '이상한소포', flute: '환상의 장소', ring: '굴레의 고리' }

const nameById = (dex: number) => nameOf(pokemonById(dex))

/** A species' evolution stage for the 별의모래 a release leaves (src/shop.ts stageOf, the server's own) */
const HAS_NEXT = new Set(POKEMON.filter(p => p.evolvesFrom).map(p => p.evolvesFrom as number))
const stageLook = (id: number) => { const p = POKEMON.find(q => q.id === id); return p ? { from: p.evolvesFrom ?? null, next: HAS_NEXT.has(id) } : undefined }
const stageFor = (dex: number) => stageOf(dex, stageLook)

function tierOf(dex: number): Tier {
  return ((pokemonById(dex) as { tier?: Tier } | undefined)?.tier ?? 'common') as Tier
}

/**
 * The detail card's buttons, for one that is not working: a new session with it (`onStart`; the window opens it,
 * Widget.tsx spawn:start-with), and release (asked twice). A working one has none
 */
const rangeText = ([a, b]: [number, number]) => (a === b ? formatDust(a) : `${formatDust(a)}–${formatDust(b)}`)
export const BoxActions: React.FC<{ working: boolean; releasing: boolean; onRelease: () => void; onCancel: () => void; onStart?: () => void; dust?: [number, number] }> = ({ working, releasing, onRelease, onCancel, onStart, dust }) =>
  working ? null : (
    <div className="box-actions">
      {onStart && <button className="box-act primary" onClick={onStart}>{t('이 포켓몬과 새 세션')}</button>}
      <button className={`box-act danger${releasing ? ' confirm' : ''}`} onClick={onRelease} onMouseLeave={onCancel}>
        {releasing ? t('정말 놓아주기') : t('놓아주기')}
        {dust && <small className="box-act-dust"> · {t('별의모래 {n}개', { n: rangeText(dust) })}</small>}
      </button>
    </div>
  )

const BoxView: React.FC = () => {
  useLang() // memoized: re-render when the language changes (설정 opens over this view)
  const { state } = usePokedex()
  const [sort, setSortState] = useState<Sort>(savedSort)
  const setSort = (s: Sort) => { setSortState(s); try { localStorage.setItem(SORT_KEY, s) } catch {} }
  const [look, setLookState] = useState<Look>(readLook)
  const setLook = (l: Look) => { setLookState(l); try { localStorage.setItem(LOOK_KEY, l) } catch { /* this time only */ } }
  const [shinyOnly, setShinyOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const [releasing, setReleasing] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  // 여러 마리 놓아주기: the picked set (null: not picking), the second click's state, and what the last release left
  const [many, setMany] = useState<Set<string> | null>(null)
  const [manySure, setManySure] = useState(false)
  const [dupOpen, setDupOpen] = useState(false) // 겹친 포켓몬 고르기's options, above the bar
  const [dup, setDup] = useState<DupOptions>(savedDup)
  const [left, setLeft] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null) // a box Pokémon being dragged
  const [insert, setInsert] = useState<{ uid: string; after: boolean } | null>(null) // the gap in the box it would go into

  const mons = state?.mons ?? {}
  // `assign` holds only the sessions that are live now: these Pokémon are working
  // (and the box ones out helping a session's subagents)
  const working = useMemo(() => new Set([...Object.values(state?.assign ?? {}), ...Object.values(state?.helpers ?? {}).flat()]), [state])

  const box = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = (state?.box ?? []).map(uid => mons[uid]).filter((m): m is Mon => !!m)
    if (shinyOnly) list = list.filter(m => m.shiny)
    if (q) list = list.filter(m => nameById(m.dex).toLowerCase().includes(q) || (pokemonById(m.dex)?.ko ?? '').includes(q) || String(m.dex) === q)
    if (sort === 'mine') return list // the box's own order, as the trainer arranged it
    const by: Record<Exclude<Sort, 'mine'>, (a: Mon, b: Mon) => number> = {
      recent: (a, b) => b.at - a.at,
      dex: (a, b) => a.dex - b.dex || b.at - a.at,
      tier: (a, b) => TIER_RANK[tierOf(a.dex)] - TIER_RANK[tierOf(b.dex)] || a.dex - b.dex,
      steps: (a, b) => b.steps - a.steps,
    }
    return list.sort(by[sort])
  }, [state, mons, sort, shinyOnly, query])

  const picked = pick ? mons[pick] : undefined
  const isWorking = picked ? working.has(picked.uid) : false
  const p = picked ? pokemonById(picked.dex) : undefined
  const n = picked?.nature ? NATURE_BY_ID.get(picked.nature) : undefined

  // A second click on the picked one closes the panel
  const select = (uid: string) => { setPick(pick === uid ? null : uid); setReleasing(false); setNote(null) }
  const release = async () => {
    if (!picked || !bridge) return
    if (!releasing) { setReleasing(true); return }
    const name = nameById(picked.dex)
    const r = await bridge.game.release(picked.uid)
    setReleasing(false)
    if (r.ok) { setPick(null); setLeft(r.dust ? t('{name}{iga} 별의모래 {n}개를 두고 떠났어요', { name, iga: josa(name, '이가'), n: formatDust(r.dust) }) : null) }
    else setNote(t('놓아주지 못했어요 ({reason})', { reason: r.reason ?? t('알 수 없음') }))
  }

  const toggleMany = (uid: string) => {
    if (working.has(uid)) return
    setManySure(false)
    setMany(cur => { const next = new Set(cur ?? []); if (next.has(uid)) next.delete(uid); else next.add(uid); return next })
  }
  const asDup = (m: Mon) => ({ uid: m.uid, dex: m.dex, shiny: !!m.shiny, tier: tierOf(m.dex), level: levelOf(m), stage: stageFor(m.dex), steps: m.steps })
  // the options pick at once, over whatever was picked by hand
  const pickDups = (o: DupOptions) => {
    setMany(new Set(pickDuplicates((state?.box ?? []).map(u => mons[u]).filter((m): m is Mon => !!m).map(asDup), working, o)))
    setManySure(false)
  }
  const changeDup = (o: DupOptions) => { setDup(o); pickDups(o); try { localStorage.setItem(DUP_KEY, JSON.stringify(o)) } catch { /* this time only */ } }
  const toggleDup = () => { if (!dupOpen) pickDups(dup); setDupOpen(!dupOpen) }
  const endMany = () => { setMany(null); setManySure(false); setDupOpen(false) }
  const manyList = many ? [...many].map(u => mons[u]).filter((m): m is Mon => !!m).map(asDup) : []
  const manyRange = dustRangeOf(manyList)
  const manyAsk = manyList.filter(isPrecious).length
  const releaseMany = async () => {
    if (!many || !many.size || !bridge) return
    if (!manySure) { setManySure(true); return }
    const r = await bridge.game.releaseMany([...many], true)
    setManySure(false)
    if (!r.ok) { setNote(t('놓아주지 못했어요 ({reason})', { reason: r.reason ?? t('알 수 없음') })); return }
    const gone = r.released?.length ?? 0
    const stayed = r.kept?.length ?? 0
    endMany()
    setLeft(t('{n}마리가 별의모래 {dust}개를 두고 떠났어요', { n: gone, dust: formatDust(r.dust ?? 0) }) + (stayed ? ` · ${t('일하는 중이라 {n}마리는 남았어요', { n: stayed })}` : ''))
  }

  // A drag goes in between: the gap on the near side of the Pokémon under the pointer
  // (the others shift along, nobody trades places). Only the whole box can be
  // arranged (not a search or the shiny filter); the order seen becomes the trainer's own
  const filtered = shinyOnly || query.trim() !== ''
  const arrange = (from: string, onto: string, after: boolean) => {
    if (!bridge) return
    const ids = box.map(m => m.uid).filter(u => u !== from)
    const at = ids.indexOf(onto)
    if (at === -1) return
    ids.splice(after ? at + 1 : at, 0, from)
    if (ids.join() === box.map(m => m.uid).join()) return // back into its own gap
    setSort('mine')
    void bridge.game.arrange(ids).then(r => { if (!r.ok) setNote(t('옮기지 못했어요 ({reason})', { reason: r.reason ?? t('알 수 없음') })) })
  }
  // The drag, by the pointer (src/pointerDrag.ts: no system drag cursor, a press that barely moves is a click):
  // the gap is taken from the cell under the pointer; between cells the last gap stays; off the grid there is none
  const gridRef = useRef<HTMLDivElement>(null)
  const dragNow = useRef({ insert, filtered, arrange })
  dragNow.current = { insert, filtered, arrange }
  const gapNow = useRef<{ uid: string; after: boolean } | null>(null)
  const boxDrag = (e: React.PointerEvent, uid: string) => {
    const end = () => { setDragging(null); setInsert(null) }
    const inGrid = (x: number, y: number) => { const b = gridRef.current?.getBoundingClientRect(); return !!b && x >= b.left && x < b.right && y >= b.top && y < b.bottom }
    trackPointerDrag(e, {
      onStart: () => setDragging(uid),
      onMove: ({ x, y }) => {
        if (dragNow.current.filtered) return
        // (the gap, kept here too: a quick release may come before it is drawn)
        const show = (next: { uid: string; after: boolean } | null) => { gapNow.current = next; setInsert(cur => (cur?.uid === next?.uid && cur?.after === next?.after ? cur : next)) }
        if (!inGrid(x, y)) { show(null); return }
        const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.box-cell[data-uid]')
        const on = el?.dataset.uid
        // over its own cell: no gap (let go there, it stays); between cells the last gap stays
        if (on === uid) { show(null); return }
        if (!el || !on) return
        const r = el.getBoundingClientRect()
        show({ uid: on, after: x > r.left + r.width / 2 })
      },
      onDrop: ({ x, y }) => {
        const { filtered: f, arrange: put } = dragNow.current
        const gap = gapNow.current
        gapNow.current = null
        end()
        if (gap && !f && inGrid(x, y)) put(uid, gap.uid, gap.after)
      },
      onCancel: () => { gapNow.current = null; end() },
    })
  }
  // A plain function, not a component: a new component type every render would remount the cell mid-drag
  const cell = (m: Mon) => (
    <button
      key={m.uid}
      className={`box-cell tier-${tierOf(m.dex)}${pick === m.uid && !many ? ' picked' : ''}${many?.has(m.uid) ? ' chosen' : ''}${working.has(m.uid) ? ' working' : ''}${dragging === m.uid ? ' dragging' : ''}${insert?.uid === m.uid ? (insert.after ? ' ins-after' : ' ins-before') : ''}`}
      onClick={() => (many ? toggleMany(m.uid) : select(m.uid))}
      aria-pressed={many ? many.has(m.uid) : undefined}
      title={`${nameById(m.dex)}${genderMark(m.gender)} · ${t('끌어서 박스 안에서 옮기기')}`}
      data-uid={m.uid}
      onPointerDown={e => { if (!many) boxDrag(e, m.uid) }}
    >
      <img src={look === 'icon' ? iconUrl(m.dex) : spriteUrl(m.dex, m.shiny)} alt="" loading="lazy" draggable={false} />
      {m.shiny && <span className="box-shiny">✦</span>}
      {working.has(m.uid) && <span className="box-working" />}
    </button>
  )

  return (
    <div className={`box look-${look}`}>
      <div className="box-main">
        <div className="box-left">
          <div className="box-toolbar">
            <div className="box-title">{t('박스')} <span className={(state?.box.length ?? 0) >= (state?.boxLimit ?? 1200) ? 'full' : ''}>{state?.box.length ?? 0} / {state?.boxLimit ?? 1200}</span>
              <span className="box-dust" title={`${t('가진 별의모래')} ${(state?.dust?.balance ?? 0).toLocaleString()}`} aria-label={t('가진 별의모래')}><ItemArt name={'stardust'} />{formatDust(state?.dust?.balance ?? 0)}</span>
              {(state?.eggs?.length ?? 0) > 0 && <span className="box-dust box-eggs" title={t('부화 중인 알 {n}개 · 다음 부화까지 {s}걸음', { n: state!.eggs!.length, s: Math.min(...state!.eggs!.map(e => Math.max(0, e.need - e.steps))) })}><EggIcon kind="eggCommon" size={18} />{state!.eggs!.length}</span>}</div>
            <button type="button" className={`box-many-btn${many ? ' on' : ''}`} aria-pressed={!!many} onClick={() => { endMany(); if (!many) setMany(new Set()); setPick(null) }}>{t('여러 마리 놓아주기')}</button>
            <div className="box-tools">
              <label className="box-search">
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('이름 혹은 번호로 검색')} aria-label={t('이름 혹은 번호로 검색')} />
                <SearchIcon size={13} />
              </label>
              <div className="dex-fgroup">
                <span className="dex-flabel">{t('정렬')}</span>
                <SegmentedControl<Sort> className="dex-seg" label={t('정렬')} value={sort} onChange={setSort}
                  options={([['mine', '내 순서'], ['recent', '최근'], ['dex', '번호'], ['tier', '등급'], ['steps', '걸음']] as [Sort, string][]).map(([k, label]) => ({ value: k, label: t(label) }))} />
              </div>
              <div className="dex-seg">
                <button className={shinyOnly ? 'on' : ''} onClick={() => setShinyOnly(v => !v)} title={t('색이 다른 포켓몬만 보기')}>✦ {t('색이 다른 포켓몬')}</button>
              </div>
              <SegmentedControl<Look> className="dex-seg" label={t('보기')} value={look} onChange={setLook}
                options={[{ value: 'icon', label: t('아이콘'), title: t('작은 아이콘으로 많이 보기') }, { value: 'art', label: t('그림'), title: t('큰 그림으로 보기') }]} />
            </div>
          </div>
          {/* A drop in the gap between cells goes where the bar shows */}
          <div
            className="box-grid"
        ref={gridRef}
          >
            {box.length ? box.map(cell) : <div className="dex-empty">{state?.box.length ? t('조건에 맞는 포켓몬이 없어요') : t('박스가 비어 있어요. 일하다 보면 야생 포켓몬을 만나요')}</div>}
          </div>
          {many && dupOpen && (
            <div className="box-dup" id="box-dup" role="group" aria-label={t('겹친 포켓몬 고르기')}>
              <div className="box-dup-row">
                <span className="dex-flabel">{t('종마다 남길 수')}</span>
                <div className="box-dup-step" role="group" aria-label={t('종마다 남길 수')}>
                  <button type="button" disabled={dup.keep <= 1} onClick={() => changeDup({ ...dup, keep: dup.keep - 1 })} aria-label={t('한 마리 적게')} title={t('한 마리 적게')}><MinusIcon size={12} /></button>
                  <output>{t('{n}마리', { n: dup.keep })}</output>
                  <button type="button" disabled={dup.keep >= DUP_KEEP_MAX} onClick={() => changeDup({ ...dup, keep: dup.keep + 1 })} aria-label={t('한 마리 많게')} title={t('한 마리 많게')}><PlusIcon size={12} /></button>
                </div>
              </div>
              <div className="box-dup-row">
                <span className="dex-flabel">{t('먼저 놓아줄 쪽')}</span>
                <SegmentedControl<DupOptions['first']> className="dex-seg" label={t('먼저 놓아줄 쪽')} value={dup.first} onChange={first => changeDup({ ...dup, first })}
                  options={[{ value: 'low', label: t('낮은 레벨') }, { value: 'high', label: t('높은 레벨') }]} />
              </div>
              <div className="box-dup-row">
                <span className="dex-flabel">{t('고르지 않기')}</span>
                <div className="box-dup-skips">
                  {DUP_SKIPS.map(k => (
                    <Checkbox key={k} label={k === 'shiny' ? t('색이 다른 포켓몬') : TIER_LABEL[k]} checked={dup.skip[k]} onCheckedChange={v => changeDup({ ...dup, skip: { ...dup.skip, [k]: v } })} />
                  ))}
                </div>
              </div>
            </div>
          )}
          {many && (
            <div className="box-many-bar" role="region" aria-label={t('여러 마리 놓아주기')}>
              <button type="button" className={`box-act${dupOpen ? ' on' : ''}`} aria-expanded={dupOpen} aria-controls="box-dup" onClick={toggleDup} title={t('같은 종이 여럿이면 정한 수만 남기고 골라요 (일하는 포켓몬은 빼요)')}>{t('겹친 포켓몬 고르기')}</button>
              <span className="box-many-sum">{t('{n}마리 골랐어요', { n: many.size })}{many.size > 0 && <> · {t('별의모래 {n}개', { n: rangeText(manyRange) })}</>}{manyAsk > 0 && <b> · {t('색이 다르거나 준전설·전설·환상 {n}마리 포함', { n: manyAsk })}</b>}</span>
              <button type="button" className="box-act" onClick={endMany}>{t('취소')}</button>
              <button type="button" className={`box-act danger${manySure ? ' confirm' : ''}`} disabled={many.size === 0} onClick={() => void releaseMany()} onMouseLeave={() => setManySure(false)}>{manySure ? t('정말 놓아주기') : t('놓아주기')}</button>
            </div>
          )}
          {left && !many && <p className="box-left-note" role="status">{left}</p>}
        </div>

        {picked && p && !many && (
        <aside className="dex-detail">
            <div className="dex-card">
              <button className="box-close" onClick={() => setPick(null)} aria-label={t('닫기')} title={t('닫기')}>×</button>
              <div className={`dex-card-art tier-${tierOf(picked.dex)}`}><img src={spriteUrl(picked.dex, picked.shiny)} alt="" /></div>
              <div className="dex-card-name">
                <img className="dex-card-icon" src={iconUrl(picked.dex)} alt="" />
                <b>{picked.shiny ? '✦ ' : ''}{nameOf(p)}{genderMark(picked.gender)}</b>
                <span className={`w-toast-tier tier-${tierOf(picked.dex)}`}><i className="tdot" aria-hidden="true" />{TIER_LABEL[tierOf(picked.dex)]}</span>
              </div>
              <div className="dex-facts">
                <div><span>{t('레벨')}</span><b>Lv.{levelOf(picked)}{levelOf(picked) > (picked.metLevel ?? 5) ? <small> · {t('함께 +{n}', { n: levelOf(picked) - (picked.metLevel ?? 5) })}</small> : null}</b></div>
                <div><span>{t('다음 레벨까지')}</span><b>{minutesToNext(picked) !== null ? t('{n}분', { n: minutesToNext(picked)! }) : '—'}</b></div>
                <div><span>{t('위치')}</span><b>{t('박스')}{isWorking ? ` · ${t('일하는 중')}` : ''}</b></div>
                <div><span>{t('성별')}</span><b>{picked.gender === 'male' ? t('수컷') : picked.gender === 'female' ? t('암컷') : picked.gender === 'none' ? t('무성') : '—'}</b></div>
                <div><span>{t('성격')}</span><b>{n ? nameOf(n) : '—'}{n ? <small>{n.up ? ` ${statName(n.up)}↑ ${statName(n.down ?? '')}↓` : ` ${t('보정 없음')}`}</small> : null}</b></div>
                <div><span>{t('걸음')}</span><b>{t('{n}걸음', { n: picked.steps })}{picked.evos ? <small> · {t('{n}번 진화', { n: picked.evos })}</small> : null}</b></div>
                <div className="wide"><span>{t('볼')}</span><b className="box-ball-dd"><PokeBall ball={picked.ball} size={16} />{ballName(picked.ball)}<small> · {BALL_TIER_LABEL[BALL_BY_ID.get(picked.ball ?? 'poke-ball')?.tier ?? 'basic']}</small></b></div>
                <div className="wide"><span>{t('만난 곳')}</span><b>{placeText(picked.place) || '—'} · {HOW[picked.how] ? t(HOW[picked.how]) : picked.how}</b></div>
                {picked.via && <div className="wide"><span>{t('포획 경위')}</span><b>{sourceText(picked.via)}</b></div>}
                <div className="wide"><span>{t('잡은 날')}</span><b>{new Date(picked.at).toLocaleDateString(locale())}</b></div>
              </div>

              {HAS_NEXT.has(picked.dex) && (
                <label className="box-noevo">
                  <span className="box-noevo-text"><b>{t('진화하지 않기')}</b><small>{t('레벨은 오르지만 진화하지 않아요. 끄면 다음 레벨업 때 진화해요')}</small></span>
                  <Switch label={t('진화하지 않기')} checked={!!picked.noEvolve} onCheckedChange={v => { void bridge?.game.noEvolve?.(picked.uid, v) }} />
                </label>
              )}
              <BoxActions working={isWorking} releasing={releasing} onRelease={release} dust={dustRange(tierOf(picked.dex), !!picked.shiny, levelOf(picked), stageFor(picked.dex))} onCancel={() => setReleasing(false)}
                onStart={() => window.dispatchEvent(new CustomEvent('spawn:start-with', { detail: picked.uid }))} />
              {note && <p className="dex-fine">{note}</p>}
            </div>
        </aside>
        )}
      </div>
    </div>
  )
}

// Memoized: the widget re-renders on every server message, and this view reads its own stores
export default React.memo(BoxView)
