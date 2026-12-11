/**
 * 상점 (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): what 별의모래 buys, priced in it. 별의모래 comes
 * only from releasing (박스 › 놓아주기). Phase A shows the balance and the shelves; the items open phase by phase
 * (docs/superpowers/plans/2026-12-11-stardust-shop.md), each "곧 열려요" until then.
 */
import React, { useMemo, useState } from 'react'
import { t, useLang, josa, nameOf, typeName } from '../i18n'
import { usePokedex, levelOf, ballName, BALLS, type Mon } from '../pokedexStore'
import { POKEMON, pokemonById, iconUrl } from '../theme'
import { bridge } from '../desktop'
import { ITEM_NAME, PRICES } from '../shop'
import { Dialog, PICKER_PAGE } from './PartyPickers'
import { PokeBall } from './Icons'
import { EggIcon, type EggKind } from './EggIcon'

/** An item's picture, all at one size: the games' item art (server/sprites.js ITEM_ART), a ball, or a drawn egg */
const ItemIcon: React.FC<{ item: Item }> = ({ item }) => (
  <span className="shop-icon" aria-hidden="true">
    {item.key.startsWith('egg') ? <EggIcon kind={item.key as EggKind} size={22} />
      : item.key === 'ball' ? <PokeBall ball="poke-ball" size={20} />
      : item.key === 'gift' ? <PokeBall ball="cherish-ball" size={20} />
      : item.key === 'wormholeNear' ? <PokeBall ball="ultra-ball" size={20} />
      : item.key === 'wormholeFar' ? <PokeBall ball="beast-ball" size={20} />
      : <img src={`/sprites/items/${item.icon}.png`} alt="" draggable={false} />}
  </span>
)

/** Species another evolves from: what 진화의 돌 can work on */
const EVOLVES = new Set(POKEMON.map(p => p.evolvesFrom).filter((x): x is number => !!x))
const TYPE_LIST = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy']
/** 이상한소포: every mythical, the ones not caught yet first */
const MYTHICALS = POKEMON.filter(p => (p as { tier?: string }).tier === 'mythical')
const SHOP_BALLS = BALLS.filter(b => b.weight > 0 && b.id !== 'master-ball' && (b as { catch?: boolean }).catch !== false)
const FAIL: Record<string, string> = {
  short: '별의모래가 모자라요', 'max-level': '이미 최고 레벨이에요', 'cannot-evolve': '더 진화하지 않는 포켓몬이에요',
  'unknown-pokemon': '그 포켓몬을 찾을 수 없어요', 'box-full': '박스가 꽉 찼어요', 'not-mythical': '환상의 포켓몬만 고를 수 있어요', 'bad-ball': '고를 수 없는 볼이에요', 'bad-type': '알 수 없는 타입이에요',
}

/** Box Pokémon to pick from (a search, a page at a time); `only` narrows them */
const MonGrid: React.FC<{ mons: Mon[]; onPick: (m: Mon) => void; empty: string }> = ({ mons, onPick, empty }) => {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PICKER_PAGE)
  const q = query.trim().toLowerCase()
  const list = q ? mons.filter(m => nameOf(pokemonById(m.dex)).toLowerCase().includes(q) || String(m.dex) === q) : mons
  return <>
    <div className="w-swap-section">
      <input value={query} onChange={e => { setQuery(e.target.value); setShown(PICKER_PAGE) }} placeholder={t('이름 검색')} aria-label={t('이름 검색')} autoFocus />
    </div>
    <div className="w-swap-box">
      {list.length === 0 && <div className="resume-empty">{q ? t('찾는 포켓몬이 없어요') : t(empty)}</div>}
      {list.slice(0, shown).map(m => {
        const label = `${m.shiny ? '✦ ' : ''}${nameOf(pokemonById(m.dex))} Lv.${levelOf(m)}`
        return <button key={m.uid} className="w-swap-cell" onClick={() => onPick(m)} aria-label={label} title={label}><img src={iconUrl(m.dex)} alt="" loading="lazy" /><span>Lv.{levelOf(m)}</span></button>
      })}
      {list.length > shown && <button className="w-swap-more" onClick={() => setShown(n => n + PICKER_PAGE)}>{t('더 보기')}</button>}
    </div>
  </>
}

type Item = { key: keyof typeof PRICES; icon: string; name: string; what: string; open?: boolean }
const SHELVES: { title: string; note?: string; items: Item[] }[] = [
  { title: '도움 아이템', items: [
    { open: true, key: 'candy', icon: 'rare-candy', name: '이상한사탕', what: '고른 포켓몬의 레벨이 1 올라요', },
    { open: true, key: 'stone', icon: 'fire-stone', name: '진화의 돌', what: '진화할 수 있는 포켓몬을 지금 진화시켜요', },
    { open: true, key: 'ball', icon: '', name: '볼 고르기', what: '다음에 잡는 포켓몬이 고른 볼에 들어가요 (마스터볼 제외)', },
    { open: true, key: 'lure', icon: 'honey', name: '만남파워', what: '다음 만남 10번 동안 고른 타입이 3배 잘 나와요', },
    { open: true, key: 'sparkle', icon: 'star-piece', name: '반짝파워', what: '다음 만남 10번 동안 색이 다른 포켓몬이 3배 잘 나와요', },
  ] },
  { title: '알', note: '아직 잡지 않은 포켓몬이 먼저 나와요. 세션이 일하면 부화해요', items: [
    { open: true, key: 'eggRandom', icon: '', name: '무작위 알', what: '일반 또는 희귀 포켓몬의 알', },
    { open: true, key: 'eggType', icon: '', name: '타입 알', what: '고른 타입의 일반 또는 희귀 포켓몬의 알', },
    { open: true, key: 'eggCommon', icon: '', name: '일반 알', what: '일반 등급 포켓몬의 알', },
    { open: true, key: 'eggRare', icon: '', name: '희귀 알', what: '희귀 등급 포켓몬의 알', },
  ] },
  { title: '전설의 만남', items: [
    { key: 'wormholeNear', icon: '', name: '울트라워프라이드 · 가까운 웜홀', what: '다음에 일하는 세션에 울트라홀이 열려요. 아직 잡지 않은 준전설이 나오고, 일하는 세션의 포켓몬이 함께 싸워요. 놓쳐도 한 번 더 도전할 수 있어요' },
    { key: 'wormholeFar', icon: '', name: '울트라워프라이드 · 먼 웜홀', what: '전설 하나를 골라 먼 웜홀로 떠나요. 세 구간을 지나 마지막에 그 전설을 반드시 잡아요. 도중에 지면 절반을 돌려받아요' },
    { open: true, key: 'gift', icon: '', name: '이상한소포', what: '고른 환상의 포켓몬이 선물로 와요', },
  ] },
]

const Dust: React.FC<{ n: number }> = ({ n }) => (
  <span className="shop-dust"><img src="/sprites/items/stardust.png" alt="" draggable={false} />{n.toLocaleString()}</span>
)

const ShopView: React.FC = () => {
  useLang()
  const { state } = usePokedex()
  const balance = state?.dust?.balance ?? 0
  const fx = state?.shopFx ?? {}
  // the open picker: an item waiting for its Pokémon, ball, type or form; the sure step of a plain one; the last word
  const [picking, setPicking] = useState<{ key: Item['key']; uid?: string; options?: number[] } | null>(null)
  const [sure, setSure] = useState<Item['key'] | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const box = useMemo(() => (state?.box ?? []).map(u => state?.mons[u]).filter((m): m is Mon => !!m), [state])
  // an egg whose pool is all caught: asked before buying (it would hatch a repeat)
  const [again, setAgain] = useState<{ key: Item['key']; arg: { type?: string } } | null>(null)
  const buy = async (key: Item['key'], arg: { uid?: string; to?: number; ball?: string; type?: string; anyway?: boolean; dex?: number } = {}) => {
    if (!bridge || busy) return
    setBusy(true)
    try {
      const r = await bridge.game.buy(key, arg)
      if (r.ok) { setPicking(null); setSure(null); setAgain(null); const item = t(ITEM_NAME[key]); setSaid({ ok: true, text: t('{item}{eul} 샀어요', { item, eul: josa(item, '을를') }) }); return }
      if (r.reason === 'pick' && r.options?.length) { setPicking({ key, uid: arg.uid, options: r.options }); return }
      if (r.reason === 'all-caught' && !arg.anyway) { setPicking(null); setSaid(null); setAgain({ key, arg: { type: arg.type } }); return }
      setSaid({ ok: false, text: t(FAIL[r.reason ?? ''] ?? '사지 못했어요 ({reason})', { reason: r.reason ?? '' }) })
      setPicking(null)
    } finally { setBusy(false) }
  }
  // (the last word stays until the next one: taking it away here would move the rows under the pointer, and the
  // sure button would take that as the pointer leaving)
  const start = (key: Item['key']) => {
    setAgain(null)
    if (key === 'sparkle') { if (sure === key) void buy(key); else setSure(key); return }
    if (key === 'eggRandom' || key === 'eggCommon' || key === 'eggRare') { void buy(key); return }
    setPicking({ key })
  }
  const fxWords = [
    fx.lure && t('만남파워 · {type} {n}번 남음', { type: typeName(fx.lure.type), n: fx.lure.left }),
    fx.sparkle && t('반짝파워 · {n}번 남음', { n: fx.sparkle }),
    fx.ball && t('다음 포획 · {ball}', { ball: ballName(fx.ball) }),
  ].filter(Boolean) as string[]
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
          <button type="button" className="shop-buy" onClick={() => void buy(again.key, { ...again.arg, anyway: true })}>{t('그래도 사기')}</button>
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
      <p className="shop-how">{t('박스에서 포켓몬을 놓아주면 별의모래를 두고 떠나요. 등급이 높을수록, 색이 다르면 더 많이 남겨요')}</p>
      {SHELVES.map(s => (
        <section key={s.title} className="shop-shelf" aria-label={t(s.title)}>
          <h3>{t(s.title)}{s.note && <small>{t(s.note)}</small>}</h3>
          <ul>
            {s.items.map(it => {
              const price = PRICES[it.key]
              return (
                <li key={it.key} className={`shop-item${it.open ? '' : ' soon'}`}>
                  <ItemIcon item={it} />
                  <div className="shop-text">
                    <b>{t(it.name)}</b>
                    <span className="shop-what">{t(it.what)}</span>
                  </div>
                  <div className="shop-card-foot">
                  <Dust n={price} />
                  <button type="button" className={`shop-buy${sure === it.key ? ' confirm' : ''}`} disabled={!it.open || balance < price || busy} onClick={() => start(it.key)} onMouseLeave={() => sure === it.key && setSure(null)}
                    title={!it.open ? t('곧 열려요') : balance < price ? t('별의모래가 {n}개 모자라요', { n: price - balance }) : undefined}>
                    {!it.open ? t('곧 열려요') : sure === it.key ? t('정말 사기') : t('사기')}
                  </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {picking && (
        <Dialog label={t(ITEM_NAME[picking.key])} title={<>{t(ITEM_NAME[picking.key])} · {t('별의모래 {n}개', { n: PRICES[picking.key] })}</>} onClose={() => setPicking(null)}>
          {picking.options ? (
            <div className="w-swap-box shop-forms">
              {picking.options.map(id => <button key={id} className="w-swap-cell" onClick={() => void buy(picking.key, { uid: picking.uid, to: id })} title={nameOf(pokemonById(id))} aria-label={nameOf(pokemonById(id))}><img src={iconUrl(id)} alt="" /><span>{nameOf(pokemonById(id))}</span></button>)}
            </div>
          ) : picking.key === 'candy' ? (
            <MonGrid mons={box.filter(m => levelOf(m) < 100)} onPick={m => void buy('candy', { uid: m.uid })} empty="레벨을 올릴 포켓몬이 없어요" />
          ) : picking.key === 'stone' ? (
            <MonGrid mons={box.filter(m => EVOLVES.has(m.dex))} onPick={m => void buy('stone', { uid: m.uid })} empty="진화할 수 있는 포켓몬이 없어요" />
          ) : picking.key === 'gift' ? (
            <div className="w-swap-box shop-forms">
              {[...MYTHICALS].sort((a, b) => Number(!!state?.caught[a.id]?.count) - Number(!!state?.caught[b.id]?.count) || a.id - b.id).map(p => {
                const have = !!state?.caught[p.id]?.count
                const label = `${nameOf(p)}${have ? ` · ${t('잡음')}` : ''}`
                return <button key={p.id} className={`w-swap-cell${have ? ' shop-have' : ''}`} onClick={() => void buy('gift', { dex: p.id })} title={label} aria-label={label}><img src={iconUrl(p.id)} alt="" loading="lazy" /><span>{nameOf(p)}</span></button>
              })}
            </div>
          ) : picking.key === 'ball' ? (
            <div className="w-swap-box shop-balls">
              {SHOP_BALLS.map(b => <button key={b.id} className="w-swap-cell" onClick={() => void buy('ball', { ball: b.id })} title={ballName(b.id)} aria-label={ballName(b.id)}><PokeBall ball={b.id} size={28} /><span>{ballName(b.id)}</span></button>)}
            </div>
          ) : (
            <div className="shop-types">
              {TYPE_LIST.map(ty => <button key={ty} type="button" className={`shop-type type-${ty}`} onClick={() => void buy(picking.key, { type: ty })}>{typeName(ty)}</button>)}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}

export default React.memo(ShopView)
