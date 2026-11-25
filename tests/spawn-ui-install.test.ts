/** Plan 5a, Task 3: spawn-ui comes from the tarballs in vendor/spawn-ui, for the build only (Vite bundles it) */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))

describe('spawn-ui install', () => {
  for (const name of ['@spawn-ui/tokens', '@spawn-ui/react']) {
    it(`${name}: a devDependency from vendor/spawn-ui, never a dependency`, () => {
      expect(pkg.devDependencies?.[name]).toMatch(/^file:vendor\/spawn-ui\/spawn-ui-[a-z]+-\d+\.\d+\.\d+\.tgz$/)
      expect(pkg.dependencies?.[name]).toBeUndefined()
      expect(existsSync(join(root, pkg.devDependencies[name].slice('file:'.length)))).toBe(true)
    })
    it(`${name}: the lock resolves it to the tarball, not the registry`, () => {
      const entry = lock.packages?.[`node_modules/${name}`]
      expect(entry?.resolved).toMatch(/^file:vendor\/spawn-ui\//)
      expect(entry?.dev).toBe(true)
    })
  }
  it('what they bring (Base UI, Floating UI, …) comes in only for the build', () => {
    const theirs = Object.entries<{ dev?: boolean }>(lock.packages).filter(([k]) => /node_modules\/@(base-ui|floating-ui|spawn-ui)\//.test(k))
    expect(theirs.map(([k]) => k)).toContain('node_modules/@spawn-ui/react/node_modules/@base-ui/react')
    for (const [k, v] of theirs) expect(v.dev, k).toBe(true)
  })
})
