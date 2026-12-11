/**
 * 상점 (docs/superpowers/specs/2026-12-11-stardust-shop-design.md): what 별의모래 buys, priced in it. 별의모래 comes
 * only from releasing (박스 › 놓아주기). Phase A shows the balance and the shelves; the items open phase by phase
 * (docs/superpowers/plans/2026-12-11-stardust-shop.md), each "곧 열려요" until then.
 */
import React from 'react'
import { t, useLang } from '../i18n'
import { usePokedex } from '../pokedexStore'
import { PRICES } from '../shop'

type Item = { key: keyof typeof PRICES; icon: string; name: string; what: string; from: string; open?: boolean }
const SHELVES: { title: string; note?: string; items: Item[] }[] = [
  { title: '도움 아이템', items: [
    { key: 'candy', icon: '/sprites/items/rare-candy.png', name: '이상한사탕', what: '고른 포켓몬의 레벨이 1 올라요', from: '본가 모든 시리즈' },
    { key: 'stone', icon: '/sprites/items/fire-stone.png', name: '진화의 돌', what: '진화할 수 있는 포켓몬을 지금 진화시켜요', from: '본가 모든 시리즈' },
    { key: 'ball', icon: '/sprites/balls/poke-ball.png', name: '볼 고르기', what: '다음에 잡는 포켓몬이 고른 볼에 들어가요 (마스터볼 제외)', from: '볼 수집' },
    { key: 'lure', icon: '/sprites/items/honey.png', name: '만남파워', what: '다음 만남 10번 동안 고른 타입이 3배 잘 나와요', from: '스칼렛·바이올렛 샌드위치' },
    { key: 'sparkle', icon: '/sprites/items/star-piece.png', name: '반짝파워', what: '다음 만남 10번 동안 색이 다른 포켓몬이 3배 잘 나와요', from: '스칼렛·바이올렛 샌드위치' },
  ] },
  { title: '알', note: '아직 잡지 않은 포켓몬이 먼저 나와요. 세션이 일하면 부화해요', items: [
    { key: 'eggRandom', icon: '/sprites/items/mystery-egg.png', name: '무작위 알', what: '일반 또는 희귀 포켓몬의 알', from: '키우미집' },
    { key: 'eggType', icon: '/sprites/items/mystery-egg.png', name: '타입 알', what: '고른 타입의 일반 또는 희귀 포켓몬의 알', from: '키우미집' },
    { key: 'eggCommon', icon: '/sprites/items/mystery-egg.png', name: '일반 알', what: '일반 등급 포켓몬의 알', from: '키우미집' },
    { key: 'eggRare', icon: '/sprites/items/mystery-egg.png', name: '희귀 알', what: '희귀 등급 포켓몬의 알', from: '키우미집' },
  ] },
  { title: '전설의 만남', items: [
    { key: 'wish', icon: '/sprites/items/wishing-piece.png', name: '소원의조각', what: '다음에 일하는 세션에 맥스레이드가 열려요. 일하는 세션의 포켓몬이 함께 싸우고, 아직 잡지 않은 준전설이 나와요', from: '소드·실드 맥스레이드' },
    { key: 'adventure', icon: '/sprites/items/dynamax-band.png', name: '다이맥스 어드벤처', what: '전설 하나를 골라 도전해요. 레이드 세 번을 지나 마지막에 반드시 잡혀요. 도중에 지면 절반을 돌려받아요', from: '소드·실드 다이맥스 어드벤처' },
    { key: 'gift', icon: '/sprites/balls/cherish-ball.png', name: '이상한소포', what: '고른 환상의 포켓몬이 선물로 와요', from: '이상한소포 배포' },
  ] },
]

const Dust: React.FC<{ n: number }> = ({ n }) => (
  <span className="shop-dust"><img src="/sprites/items/stardust.png" alt="" draggable={false} />{n.toLocaleString()}</span>
)

const ShopView: React.FC = () => {
  useLang()
  const { state } = usePokedex()
  const balance = state?.dust?.balance ?? 0
  return (
    <div className="shop">
      <div className="shop-head">
        <h2 className="shop-title">{t('상점')}</h2>
        <span className="shop-balance" aria-label={t('가진 별의모래')} title={t('가진 별의모래')}><Dust n={balance} /></span>
      </div>
      <p className="shop-how">{t('박스에서 포켓몬을 놓아주면 별의모래를 두고 떠나요. 등급이 높을수록, 색이 다르면 더 많이 남겨요')}</p>
      {SHELVES.map(s => (
        <section key={s.title} className="shop-shelf" aria-label={t(s.title)}>
          <h3>{t(s.title)}{s.note && <small>{t(s.note)}</small>}</h3>
          <ul>
            {s.items.map(it => {
              const price = PRICES[it.key]
              return (
                <li key={it.key} className="shop-item">
                  <img className="shop-icon" src={it.icon} alt="" draggable={false} />
                  <div className="shop-text">
                    <b>{t(it.name)}</b>
                    <span>{t(it.what)}</span>
                    <small>{t(it.from)}</small>
                  </div>
                  <Dust n={price} />
                  <button type="button" className="shop-buy" disabled={!it.open || balance < price}
                    title={!it.open ? t('곧 열려요') : balance < price ? t('별의모래가 {n}개 모자라요', { n: price - balance }) : undefined}>
                    {it.open ? t('사기') : t('곧 열려요')}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default React.memo(ShopView)
