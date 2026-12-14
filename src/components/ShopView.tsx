/**
 * 상점 (docs/superpowers/specs/2026-12-11-stardust-shop-design.md, docs/superpowers/plans/2026-12-11-shop-lore.md):
 * what 별의모래 buys. Every kind is its own product, as a shop shelf in the games: each stone and evolution item, each
 * 만남파워 type, each egg. Evolution items work the games' way (server/pokedex.js evoTargets), so the server says
 * who can use one; the legendary meetings come at the next wild meeting, shown here as waiting.
 */
import React, { useMemo, useState } from 'react'
import { t, useLang, josa, nameOf, typeName } from '../i18n'
import { usePokedex, levelOf, ballName, BALLS, type Mon } from '../pokedexStore'
import { POKEMON, pokemonById, iconUrl } from '../theme'
import { bridge, type RemindMove } from '../desktop'
import { EVO_ITEMS, EVO_PRICE, ITEM_NAME, PRICES, formatDust } from '../shop'
import { Dialog, PICKER_PAGE } from './PartyPickers'
import { PokeBall } from './Icons'
import { EggIcon, type EggKind } from './EggIcon'

type BuyKey = keyof typeof PRICES | 'evo'
type Arg = { uid?: string; to?: number; ball?: string; type?: string; anyway?: boolean; dex?: number; item?: string; move?: number }
/** One product on a shelf: what is bought (key + arg), its picture, its words, its price */
interface Product {
  id: string
  key: BuyKey
  arg?: Arg
  name: string
  /** a line under the name (full cards) */
  what?: string
  /** an item picture (server/sprites.js ITEM_ART), a ball, an egg, or a type's word */
  art: { item: string } | { ball: string } | { egg: EggKind; type?: string } | { lure: string }
  price: number
}

const TYPE_LIST = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy']
const MYTHICALS = POKEMON.filter(p => (p as { tier?: string }).tier === 'mythical')
const LEGENDARIES = POKEMON.filter(p => (p as { tier?: string }).tier === 'legendary')
const SHOP_BALLS = BALLS.filter(b => b.weight > 0 && b.id !== 'master-ball' && (b as { catch?: boolean }).catch !== false)
const FAIL: Record<string, string> = {
  short: '별의모래가 모자라요', 'max-level': '이미 최고 레벨이에요', 'cannot-evolve': '이 아이템으로는 진화하지 않아요',
  'unknown-pokemon': '그 포켓몬을 찾을 수 없어요', 'box-full': '박스가 꽉 찼어요', 'not-mythical': '환상의 포켓몬만 고를 수 있어요',
  'not-legendary': '전설의 포켓몬만 고를 수 있어요', 'bad-ball': '고를 수 없는 볼이에요', 'bad-type': '알 수 없는 타입이에요',
  'no-one': '박스에 이 아이템을 쓸 수 있는 포켓몬이 없어요', 'no-move': '떠올릴 기술이 없어요', 'bad-move': '떠올릴 수 없는 기술이에요',
  waiting: '이미 기다리는 만남이 있어요',
}

const evo = (item: string): Product => ({ id: `evo:${item}`, key: 'evo', arg: { item }, name: EVO_ITEMS[item].name, art: { item }, price: EVO_PRICE[EVO_ITEMS[item].kind] })
const EVO_LIST = Object.keys(EVO_ITEMS)

/** The shelves, top to bottom; `mini` ones are rows of small products (the kinds of one thing) */
const SHELVES: { title: string; note?: string; mini?: boolean; items: Product[] }[] = [
  { title: '도움 아이템', items: [
    { id: 'candy', key: 'candy', name: ITEM_NAME.candy, what: '고른 포켓몬의 레벨이 1 올라요', art: { item: 'rare-candy' }, price: PRICES.candy },
    { id: 'sootheBell', key: 'sootheBell', name: ITEM_NAME.sootheBell, what: '고른 포켓몬의 친밀도가 가득 차요', art: { item: 'soothe-bell' }, price: PRICES.sootheBell },
    { id: 'heartScale', key: 'heartScale', name: ITEM_NAME.heartScale, what: '기술 떠올리기: 고른 포켓몬이 배울 수 있는 기술 하나를 떠올려요. 배틀에서도 그 기술을 써요', art: { item: 'heart-scale' }, price: PRICES.heartScale },
    { id: 'ball', key: 'ball', name: ITEM_NAME.ball, what: '다음에 잡는 포켓몬이 고른 볼에 들어가요 (마스터볼 제외)', art: { ball: 'poke-ball' }, price: PRICES.ball },
    { id: 'sparkle', key: 'sparkle', name: ITEM_NAME.sparkle, what: '다음 만남 10번 동안 색이 다른 포켓몬이 3배 잘 나와요', art: { item: 'star-piece' }, price: PRICES.sparkle },
  ] },
  { title: '진화의 돌', note: '그 돌로 진화하는 포켓몬에게만 쓸 수 있어요. 돌로 진화하는 포켓몬은 레벨로는 진화하지 않아요', mini: true,
    items: EVO_LIST.filter(i => EVO_ITEMS[i].kind === 'stone').map(evo) },
  { title: '진화 도구', note: '사과·항아리·갑옷처럼 진화에 쓰는 도구, 대장의징표 같은 특별한 진화의 아이템', mini: true,
    items: EVO_LIST.filter(i => EVO_ITEMS[i].kind !== 'stone').map(evo) },
  { title: '만남파워', note: '다음 만남 10번 동안 그 타입이 3배 잘 나와요', mini: true,
    items: TYPE_LIST.map(ty => ({ id: `lure:${ty}`, key: 'lure' as const, arg: { type: ty }, name: ty, art: { lure: ty }, price: PRICES.lure })) },
  { title: '알', note: '아직 잡지 않은 포켓몬이 먼저 나와요. 세션이 일하면 부화해요', mini: true, items: [
    { id: 'eggRandom', key: 'eggRandom', name: ITEM_NAME.eggRandom, art: { egg: 'eggRandom' }, price: PRICES.eggRandom },
    { id: 'eggCommon', key: 'eggCommon', name: ITEM_NAME.eggCommon, art: { egg: 'eggCommon' }, price: PRICES.eggCommon },
    { id: 'eggRare', key: 'eggRare', name: ITEM_NAME.eggRare, art: { egg: 'eggRare' }, price: PRICES.eggRare },
    ...TYPE_LIST.map(ty => ({ id: `egg:${ty}`, key: 'eggType' as const, arg: { type: ty }, name: ty, art: { egg: 'eggType' as EggKind, type: ty }, price: PRICES.eggType })),
  ] },
  { title: '전설의 만남', note: '사면 다음 야생 만남에 나타나요', items: [
    { id: 'flute', key: 'flute', name: ITEM_NAME.flute, what: '하늘을 날아 환상의 장소로 가요. 다음 야생 만남에 아직 잡지 않은 준전설이 나와요. 놓쳐도 한 번 더 만나요', art: { item: 'eon-flute' }, price: PRICES.flute },
    { id: 'ring', key: 'ring', name: ITEM_NAME.ring, what: '고른 전설의 포켓몬이 굴레의 고리를 지나 다음 야생 만남에 나타나고, 반드시 잡혀요', art: { item: 'prison-bottle' }, price: PRICES.ring },
    { id: 'gift', key: 'gift', name: ITEM_NAME.gift, what: '고른 환상의 포켓몬이 선물로 와요', art: { ball: 'cherish-ball' }, price: PRICES.gift },
  ] },
]

/** A product's words: a type product says its type, the rest their own name */
const nameOfProduct = (p: Product) => p.arg?.type ? typeName(p.arg.type) : t(p.name)
/** What the purchase line calls it */
const boughtName = (p: Product) => p.key === 'lure' ? `${t('만남파워')} · ${typeName(p.arg!.type!)}` : p.key === 'eggType' ? `${t('타입 알')} · ${typeName(p.arg!.type!)}` : t(p.name)

const Art: React.FC<{ p: Product }> = ({ p }) => {
  const a = p.art
  return (
    <span className="shop-icon" aria-hidden="true">
      {'egg' in a ? <EggIcon kind={a.egg} type={a.type} size={22} />
        : 'ball' in a ? <PokeBall ball={a.ball} size={20} />
        : 'lure' in a ? <img src="/sprites/items/honey.png" alt="" draggable={false} />
        : <img src={`/sprites/items/${a.item}.png`} alt="" draggable={false} />}
    </span>
  )
}

const Dust: React.FC<{ n: number }> = ({ n }) => (
  <span className="shop-dust" title={n.toLocaleString()}><img src="/sprites/items/stardust.png" alt="" draggable={false} />{formatDust(n)}</span>
)

/** Box Pokémon to pick from (a search, a page at a time) */
/** `usable`: only these can be picked (an item's picker: the whole box, as the bag does) */
const MonGrid: React.FC<{ mons: Mon[]; onPick: (m: Mon) => void; empty: string; usable?: Set<string> }> = ({ mons, onPick, empty, usable }) => {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PICKER_PAGE)
  const q = query.trim().toLowerCase()
  const list = q ? mons.filter(m => nameOf(pokemonById(m.dex)).toLowerCase().includes(q) || String(m.dex) === q) : mons
  return <>
    <div className="w-swap-section">
      <input value={query} onChange={e => { setQuery(e.target.value); setShown(PICKER_PAGE) }} placeholder={t('이름 검색')} aria-label={t('이름 검색')} autoFocus />
    </div>
    <div className="w-swap-box shop-mons">
      {list.length === 0 && <div className="resume-empty">{q ? t('찾는 포켓몬이 없어요') : t(empty)}</div>}
      {list.slice(0, shown).map(m => {
        const label = `${m.shiny ? '✦ ' : ''}${nameOf(pokemonById(m.dex))} Lv.${levelOf(m)}`
        const off = !!usable && !usable.has(m.uid)
        return <button key={m.uid} className={`w-swap-cell${off ? ' shop-off' : ''}`} disabled={off} onClick={() => onPick(m)} aria-label={label} title={label}><img src={iconUrl(m.dex)} alt="" loading="lazy" /><span>Lv.{levelOf(m)}</span></button>
      })}
      {list.length > shown && <button className="w-swap-more" onClick={() => setShown(n => n + PICKER_PAGE)}>{t('더 보기')}</button>}
    </div>
  </>
}

/** Species to pick from (이상한소포: mythicals, 굴레의항아리: legendaries), the ones not caught yet first */
const SpeciesGrid: React.FC<{ list: typeof POKEMON; caught: (id: number) => boolean; onPick: (id: number) => void }> = ({ list, caught, onPick }) => (
  <div className="w-swap-box shop-forms">
    {[...list].sort((a, b) => Number(caught(a.id)) - Number(caught(b.id)) || a.id - b.id).map(p => {
      const have = caught(p.id)
      const label = `${nameOf(p)}${have ? ` · ${t('잡음')}` : ''}`
      return <button key={p.id} className={`w-swap-cell${have ? ' shop-have' : ''}`} onClick={() => onPick(p.id)} title={label} aria-label={label}><img src={iconUrl(p.id)} alt="" loading="lazy" /><span>{nameOf(p)}</span></button>
    })}
  </div>
)

type Picking = { p: Product; uids?: string[]; uid?: string; options?: number[]; moves?: RemindMove[] }

const ShopView: React.FC = () => {
  useLang()
  const { state } = usePokedex()
  const balance = state?.dust?.balance ?? 0
  const fx = state?.shopFx ?? {}
  const can = state?.shopCan
  const [picking, setPicking] = useState<Picking | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const box = useMemo(() => (state?.box ?? []).map(u => state?.mons[u]).filter((m): m is Mon => !!m), [state])
  // an egg whose pool is all caught: asked before buying (it would hatch a repeat)
  const [again, setAgain] = useState<{ p: Product; arg: Arg } | null>(null)
  const waiting = !!(fx.flute || fx.ring)
  const caught = (id: number) => !!state?.caught[id]?.count

  const buy = async (p: Product, extra: Arg = {}) => {
    if (!bridge || busy) return
    const arg = { ...p.arg, ...extra }
    setBusy(true)
    try {
      const r = await bridge.game.buy(p.key, arg)
      if (r.ok) {
        setPicking(null); setSure(null); setAgain(null)
        const item = boughtName(p)
        setSaid({ ok: true, text: t('{item}{eul} 샀어요', { item, eul: josa(item, '을를') }) })
        return
      }
      // (who the item works on: the whole box shows, those on)
      if (r.reason === 'pick-mon' && r.uids?.length) { setPicking({ p, uids: r.uids }); return }
      if (r.reason === 'no-one' && (p.key === 'evo' || p.key === 'sootheBell')) { setPicking({ p, uids: [] }); return }
      if (r.reason === 'pick' && r.options?.length) { setPicking({ p, uid: arg.uid, options: r.options }); return }
      if (r.reason === 'pick-move' && r.moves?.length) { setPicking({ p, uid: arg.uid, moves: r.moves }); return }
      if (r.reason === 'all-caught' && !arg.anyway) { setPicking(null); setSaid(null); setAgain({ p, arg }); return }
      setSaid({ ok: false, text: t(FAIL[r.reason ?? ''] ?? '사지 못했어요 ({reason})', { reason: r.reason ?? '' }) })
      setPicking(null)
    } finally { setBusy(false) }
  }
  // (the last word stays until the next one: taking it away here would move the rows under the pointer, and the
  // sure button would take that as the pointer leaving)
  const start = (p: Product) => {
    setAgain(null)
    if (p.key === 'sparkle' || p.key === 'flute') { if (sure === p.id) void buy(p); else setSure(p.id); return }
    // asked of the server: who this item works on
    if (p.key === 'evo' || p.key === 'sootheBell') { void buy(p); return }
    if (p.key === 'lure' || p.key.startsWith('egg')) { void buy(p); return }
    setPicking({ p })
  }
  const countOf = (p: Product) => p.key === 'evo' ? can?.evo?.[p.arg!.item!] ?? 0 : p.key === 'sootheBell' ? can?.sootheBell ?? 0 : null

  const fxWords = [
    fx.ring && t('다음 야생 만남 · 굴레의 고리에서 {name}', { name: nameOf(pokemonById(fx.ring.dex)) }),
    fx.flute && t('다음 야생 만남 · 환상의 장소 ({n}번 남음)', { n: fx.flute.tries }),
    fx.lure && t('만남파워 · {type} {n}번 남음', { type: typeName(fx.lure.type), n: fx.lure.left }),
    fx.sparkle && t('반짝파워 · {n}번 남음', { n: fx.sparkle }),
    fx.ball && t('다음 포획 · {ball}', { ball: ballName(fx.ball) }),
  ].filter(Boolean) as string[]

  const card = (p: Product, mini: boolean) => {
    const n = countOf(p)
    const isWaiting = (p.key === 'flute' || p.key === 'ring') && waiting
    const off = balance < p.price || busy || isWaiting
    const title = isWaiting ? t('이미 기다리는 만남이 있어요') : balance < p.price ? t('별의모래가 {n}개 모자라요', { n: formatDust(p.price - balance) }) : undefined
    return (
      <li key={p.id} className={`shop-item${mini ? ' mini' : ''}`}>
        <Art p={p} />
        <div className="shop-text">
          <b className={p.arg?.type ? `type-${p.arg.type}` : undefined}>{nameOfProduct(p)}{n ? <i className="shop-can" title={t('박스에서 {n}마리', { n })}>{n}</i> : null}</b>
          {p.what && <span className="shop-what">{t(p.what)}</span>}
        </div>
        <div className="shop-card-foot">
          <Dust n={p.price} />
          <button type="button" className={`shop-buy${sure === p.id ? ' confirm' : ''}`} disabled={off} onClick={() => start(p)} onMouseLeave={() => sure === p.id && setSure(null)} title={title}>
            {isWaiting ? t('기다리는 중') : sure === p.id ? t('정말 사기') : t('사기')}
          </button>
        </div>
      </li>
    )
  }

  const pickedMon = picking?.uid ? state?.mons[picking.uid] : undefined
  return (
    <div className="shop">
      <div className="shop-head">
        <h2 className="shop-title">{t('상점')}</h2>
        <span className="shop-balance" aria-label={t('가진 별의모래')} title={t('가진 별의모래')}><Dust n={balance} /></span>
      </div>
      {fxWords.length > 0 && <p className="shop-fx" role="status">{t('켜진 효과')}: {fxWords.join(' · ')}</p>}
      {said && <p className={`shop-said${said.ok ? '' : ' warn'}`} role="status">{said.text}</p>}
      {again && (
        <p className="shop-said warn shop-again" role="alert">
          {t('이 알에서 나올 수 있는 포켓몬은 다 잡았어요. 사면 이미 가진 포켓몬이 나와요')}
          <button type="button" className="shop-buy" onClick={() => void buy(again.p, { ...again.arg, anyway: true })}>{t('그래도 사기')}</button>
          <button type="button" className="shop-buy" onClick={() => setAgain(null)}>{t('취소')}</button>
        </p>
      )}
      {(state?.eggs?.length ?? 0) > 0 && (
        <div className="shop-eggs" aria-label={t('부화 중인 알')}>
          {state!.eggs!.map(e => (
            <span key={e.id} className="shop-egg" title={t('{n}걸음 더 걸으면 부화해요', { n: Math.max(0, e.need - e.steps) })}>
              <EggIcon kind={e.item as EggKind} type={e.type} rare={e.tier === 'rare'} size={22} />
              <span>{t(ITEM_NAME[e.item] ?? '알')}{e.type ? ` · ${typeName(e.type)}` : ''}</span>
              <i className="shop-egg-bar"><i style={{ width: `${Math.min(100, (e.steps / e.need) * 100)}%` }} /></i>
              <small>{e.steps}/{e.need}</small>
            </span>
          ))}
        </div>
      )}
      <p className="shop-how">{t('별의모래는 박스에서 포켓몬을 놓아주면 가장 많이 남아요. 걷다가 줍거나, 도망친 포켓몬이 조금 떨어뜨리기도 해요')}</p>
      {SHELVES.map(s => (
        <section key={s.title} className={`shop-shelf${s.mini ? ' mini' : ''}`} aria-label={t(s.title)}>
          <h3>{t(s.title)}{s.note && <small>{t(s.note)}</small>}</h3>
          <ul>{s.items.map(p => card(p, !!s.mini))}</ul>
        </section>
      ))}
      {picking && (
        <Dialog label={boughtName(picking.p)} title={<>{boughtName(picking.p)} · {t('별의모래 {n}개', { n: formatDust(picking.p.price) })}</>} onClose={() => setPicking(null)}>
          {picking.options ? (
            <div className="w-swap-box shop-forms">
              {picking.options.map(id => <button key={id} className="w-swap-cell" onClick={() => void buy(picking.p, { uid: picking.uid, to: id })} title={nameOf(pokemonById(id))} aria-label={nameOf(pokemonById(id))}><img src={iconUrl(id)} alt="" /><span>{nameOf(pokemonById(id))}</span></button>)}
            </div>
          ) : picking.moves ? (
            <div className="shop-moves" role="list" aria-label={t('떠올릴 기술')}>
              {pickedMon && <p className="shop-moves-who">{nameOf(pokemonById(pickedMon.dex))} Lv.{levelOf(pickedMon)}</p>}
              {[...picking.moves].sort((a, b) => (a.lv ?? 999) - (b.lv ?? 999) || a.id - b.id).map(m => (
                <button key={m.id} type="button" role="listitem" className="shop-move" onClick={() => void buy(picking.p, { uid: picking.uid, move: m.id })}>
                  <b>{m.n ? nameOf({ ko: m.n[0], en: m.n[1], ja: m.n[2] }) : `#${m.id}`}</b>
                  {m.t && <span className={`type-${m.t}`}>{typeName(m.t)}</span>}
                  <small>{m.lv !== null ? t('Lv.{n}에 배워요', { n: m.lv }) : ''}</small>
                </button>
              ))}
            </div>
          ) : picking.uids ? (
            <MonGrid mons={box} usable={new Set(picking.uids)} onPick={m => void buy(picking.p, { uid: m.uid })} empty="박스에 포켓몬이 없어요" />
          ) : picking.p.key === 'candy' ? (
            <MonGrid mons={box.filter(m => levelOf(m) < 100)} onPick={m => void buy(picking.p, { uid: m.uid })} empty="레벨을 올릴 포켓몬이 없어요" />
          ) : picking.p.key === 'heartScale' ? (
            <MonGrid mons={box} onPick={m => void buy(picking.p, { uid: m.uid })} empty="박스에 포켓몬이 없어요" />
          ) : picking.p.key === 'gift' ? (
            <SpeciesGrid list={MYTHICALS} caught={caught} onPick={id => void buy(picking.p, { dex: id })} />
          ) : picking.p.key === 'ring' ? (
            <SpeciesGrid list={LEGENDARIES} caught={caught} onPick={id => void buy(picking.p, { dex: id })} />
          ) : (
            <div className="w-swap-box shop-balls">
              {SHOP_BALLS.map(b => <button key={b.id} className="w-swap-cell" onClick={() => void buy(picking.p, { ball: b.id })} title={ballName(b.id)} aria-label={ballName(b.id)}><PokeBall ball={b.id} size={28} /><span>{ballName(b.id)}</span></button>)}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}

export default React.memo(ShopView)
