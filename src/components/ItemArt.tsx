/**
 * An item's picture (server/sprites.js ITEM_ART, fetched on first use and kept on this PC). The first
 * visit asks for every item at once and a flaky line can drop some; a picture that failed asks again
 * a few times, a little later each time, instead of staying blank until the page is opened again.
 */
import React, { useEffect, useState } from 'react'
import { itemArt } from '../shop'

const RETRIES = 4
const WAIT_MS = 1500

export const ItemArt: React.FC<{ name: string; className?: string }> = ({ name, className }) => {
  const [tries, setTries] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setTries(0); setFailed(false) }, [name])
  useEffect(() => {
    if (!failed || tries >= RETRIES) return
    const timer = setTimeout(() => { setFailed(false); setTries(n => n + 1) }, WAIT_MS * (tries + 1))
    return () => clearTimeout(timer)
  }, [failed, tries])
  return <img className={className} src={tries ? `${itemArt(name)}&r=${tries}` : itemArt(name)} alt="" draggable={false} onError={() => setFailed(true)} />
}
