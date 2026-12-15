/** 별의모래 by hand for a test account: <runtime>/dust-grant.json, paid once per id at start */
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { createPokedex } from '../server/pokedex.js'
import { dustBalance } from '../server/shop.js'

const S = (id: number, ko: string, evolvesFrom: number | null) => ({ id, ko, types: ['normal'], tier: 'common', captureRate: 255, evolvesFrom })
const species = [S(1, '이상해씨', null), S(4, '파이리', null), S(7, '꼬부기', null), S(10, '캐터피', null), S(16, '구구', null)]

describe('grantDust', () => {
  it('pays once per id; a bad id or amount pays nothing', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'grant-')), 'p.json')
    const dex = createPokedex({ file, species, broadcast: () => {} })
    expect(dex.grantDust('test-1', 1_000_000)).toBe(1_000_000)
    expect(dex.grantDust('test-1', 1_000_000)).toBe(0)
    expect(dex.grantDust('../x', 5)).toBe(0)
    expect(dex.grantDust('test-2', -5)).toBe(0)
    expect(dustBalance(dex._state().dust)).toBe(1_000_000)
    // saved
    dex.flush()
    expect(dustBalance(JSON.parse(readFileSync(file, 'utf8')).dust)).toBe(1_000_000)
  })
  it('the server reads the file at start and renames it .done', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(src).toMatch(/join\(RUNTIME_DIR, 'dust-grant\.json'\)[\s\S]{0,300}pokedex\.grantDust\([\s\S]{0,120}renameSync\(grantFile, `\$\{grantFile\}\.done`\)/)
  })
})
