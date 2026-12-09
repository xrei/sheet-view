import {describe, expect, it} from 'vitest'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

// vitest runs from the package root, so cwd is the project directory.
const root = process.cwd()
const dist = join(root, 'dist')

/**
 * A specifier of `pkg` or of a subpath, in any form a shipped file can ask for
 * it: import, re-export, dynamic or inline type import, triple-slash reference.
 */
const importOf = (pkg: string): RegExp =>
  new RegExp(
    String.raw`(\bfrom|\bimport|<reference\s+types\s*=)\s*\(?\s*['"]${pkg}(\/[^'"]*)?['"]`,
  )
const REACT_IMPORT = importOf('react(-dom)?')
const PREACT_IMPORT = importOf('preact')

/**
 * Code of a dist file. Shipped JSDoc is free to name the specifiers it explains
 * never importing. Triple-slash directives stay: they are not comments to tsc.
 */
const code = (file: string): string =>
  readFileSync(join(dist, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/(?!\/\s*<).*$/gm, '')

/** The entry a dist file belongs to: `react.d.ts` → `react`. */
const entryOf = (file: string): string => file.replace(/\.(js|d\.ts)$/, '')

/** Files of one kind that import a framework while not being its entry. */
function strangers(kind: RegExp): string[] {
  const offenders: string[] = []
  for (const file of readdirSync(dist)) {
    if (!kind.test(file)) continue
    const text = code(file)
    if (entryOf(file) !== 'react' && REACT_IMPORT.test(text)) {
      offenders.push(`${file} imports react`)
    }
    if (entryOf(file) !== 'preact' && PREACT_IMPORT.test(text)) {
      offenders.push(`${file} imports preact`)
    }
  }
  return offenders
}

describe('framework-agnostic core', () => {
  it('no core source file imports react, react-dom or preact', () => {
    const coreDir = join(root, 'src', 'core')
    for (const file of readdirSync(coreDir)) {
      if (!file.endsWith('.ts')) continue
      const source = readFileSync(join(coreDir, file), 'utf8')
      expect(REACT_IMPORT.test(source), `src/core/${file} must not import react`).toBe(
        false,
      )
      expect(PREACT_IMPORT.test(source), `src/core/${file} must not import preact`).toBe(
        false,
      )
    }
  })

  it('no core or styles source names a UI framework, not even in a comment', () => {
    // No `solid`: it is also a border style, and a CSS file is full of them.
    const named = /\b(react|preact|vue|svelte|angular|jsx|reconciler)\b/i
    const allowed = /third-party|body-scroll-lock|headless ui/i
    const dirs = [join(root, 'src', 'core'), join(root, 'src', 'styles')]
    const offences: string[] = []
    for (const dir of dirs) {
      for (const file of readdirSync(dir)) {
        readFileSync(join(dir, file), 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (named.test(line) && !allowed.test(line)) {
              offences.push(`${file}:${i + 1} ${line.trim()}`)
            }
          })
      }
    }
    expect(offences).toEqual([])
  })
})

// dist exists only after `pnpm build`; a source-only run has nothing to scan.
describe.skipIf(!existsSync(dist))('each adapter entry alone names its framework', () => {
  it('no built chunk imports react except react.js, nor preact except preact.js', () => {
    expect(strangers(/\.js$/), 'these dist chunks leaked a framework import').toEqual([])
  })

  // compat installs global `options` hooks for the whole host app; jsx-runtime
  // is one more specifier for the host's import map to provide.
  it('no built chunk imports preact/compat or preact/jsx-runtime', () => {
    const banned = importOf(String.raw`preact\/(compat|jsx-runtime|jsx-dev-runtime)`)
    const offenders = readdirSync(dist)
      .filter((file) => file.endsWith('.js'))
      .filter((file) => banned.test(code(file)))
    expect(offenders).toEqual([])
  })

  // A Preact project type-checks without @types/react, a React one without preact.
  it('no typings reference react except react.d.ts, nor preact except preact.d.ts', () => {
    expect(strangers(/\.d\.ts$/), 'these typings leaked a framework import').toEqual([])
  })

  // RSC needs the directive on the React entry, and the build re-asserts it after
  // Rolldown hoists it. On a shared chunk it would make the core a client module.
  it('"use client" heads react.js and no other chunk', () => {
    const marked = readdirSync(dist)
      .filter((file) => file.endsWith('.js'))
      .filter((file) => /['"]use client['"]/.test(code(file)))
    expect(marked).toEqual(['react.js'])
    expect(code('react.js')).toMatch(/^['"]use client['"]/)
  })
})
