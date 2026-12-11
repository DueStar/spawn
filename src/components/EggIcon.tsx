/**
 * The shop's eggs, drawn here (not the games' art): the games' cream egg with spots, told apart by what hatches.
 *   일반 알 — cream, green spots (the egg as the games draw it)
 *   희귀 알 — pale blue, deep blue spots, a gold star
 *   무작위 알 — cream, green and blue spots (either tier)
 *   타입 알 — tinted by its type, spots in the type's colour (no type yet: three types' spots)
 * An egg that will hatch rare (a random or type egg that rolled rare) carries the gold star too.
 */
import React from 'react'

/** The types' colours (the games' palette, softened a little for the dark theme) */
export const TYPE_COLOR: Record<string, string> = {
  normal: '#a8a77a', fire: '#ee8130', water: '#6390f0', grass: '#7ac74c', electric: '#f7d02c', ice: '#96d9d6',
  fighting: '#c22e28', poison: '#a33ea1', ground: '#e2bf65', flying: '#a98ff3', psychic: '#f95587', bug: '#a6b91a',
  rock: '#b6a136', ghost: '#735797', dragon: '#6f35fc', dark: '#705746', steel: '#b7b7ce', fairy: '#d685ad',
}

export type EggKind = 'eggCommon' | 'eggRare' | 'eggRandom' | 'eggType'

const CREAM = '#f6eed8'
const LINE = '#6d5f45'
const GREEN = '#6fb85d'
const BLUE = '#4f7fd6'

/** Mix a colour toward white (0 → the colour, 1 → white) */
function tint(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * k))
  return `rgb(${c.join(',')})`
}

// spots: centre x, y, rx, ry (on a 32 × 32 egg)
const SPOTS: [number, number, number, number][] = [[12, 11, 3.2, 2.6], [20.5, 16, 3.6, 3], [11, 21, 3, 2.6], [19, 25, 2.6, 2]]

export const EggIcon: React.FC<{ kind: EggKind; type?: string; rare?: boolean; size?: number; className?: string }> = ({ kind, type, rare, size = 32, className }) => {
  let shell = CREAM
  let spots: string[] = [GREEN, GREEN, GREEN, GREEN]
  if (kind === 'eggRare') { shell = '#e3ecfb'; spots = [BLUE, BLUE, BLUE, BLUE] }
  else if (kind === 'eggRandom') spots = [GREEN, BLUE, BLUE, GREEN]
  else if (kind === 'eggType') {
    if (type && TYPE_COLOR[type]) { shell = tint(TYPE_COLOR[type], 0.78); spots = Array(4).fill(TYPE_COLOR[type]) }
    else spots = [TYPE_COLOR.fire, TYPE_COLOR.water, TYPE_COLOR.grass, TYPE_COLOR.electric]
  }
  const star = kind === 'eggRare' || rare
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <clipPath id="egg-clip"><path d="M16 2.5C9.6 2.5 5.5 12.4 5.5 19.2 5.5 25.6 10.2 29.5 16 29.5S26.5 25.6 26.5 19.2C26.5 12.4 22.4 2.5 16 2.5Z" /></clipPath>
      </defs>
      <path d="M16 2.5C9.6 2.5 5.5 12.4 5.5 19.2 5.5 25.6 10.2 29.5 16 29.5S26.5 25.6 26.5 19.2C26.5 12.4 22.4 2.5 16 2.5Z" fill={shell} />
      <g clipPath="url(#egg-clip)">
        {SPOTS.map(([x, y, rx, ry], i) => <ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} fill={spots[i]} />)}
        {/* the shade on the right, the shine on the left */}
        <path d="M22 6c4 4 5.5 10 5.5 13.5 0 6-4 10-9.5 10.5 4-2 7-6 6.5-12-.3-4-1.2-8.6-2.5-12Z" fill="#000" opacity="0.12" />
        <ellipse cx="11.5" cy="8.5" rx="1.8" ry="3" fill="#fff" opacity="0.55" transform="rotate(25 11.5 8.5)" />
      </g>
      <path d="M16 2.5C9.6 2.5 5.5 12.4 5.5 19.2 5.5 25.6 10.2 29.5 16 29.5S26.5 25.6 26.5 19.2C26.5 12.4 22.4 2.5 16 2.5Z" fill="none" stroke={LINE} strokeWidth="1.2" />
      {star && <path d="M25.5 3.5l1.1 2.3 2.5.4-1.8 1.8.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.8 2.5-.4Z" fill="#f3c33c" stroke="#9a7413" strokeWidth="0.6" />}
    </svg>
  )
}

export default EggIcon
