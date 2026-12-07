import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// Soft target is ~500 LOC per source file; allow modest overflow so cohesive modules are never artificially split.
const TARGET_SRC_LOC = 500
const MAX_SRC_LOC = 550

const LATIN_DIACRITIC_RE = /[\u00C0-\u024F\u1E00-\u1EFF]/
const PRIVATE_IPV4_RE = /\b(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/
const EMBEDDED_IMAGE_RE = /<svg|<img|!\[[^\]]*\]\(/i
const RELATIVE_MD_LINK_RE = /\[[^\]]+\]\((?!https?:|mailto:|#)([^)#]+)(?:#[^)]+)?\)/g

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return []
  }
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath))
      continue
    }
    results.push(fullPath)
  }
  return results
}

describe('package hygiene invariants', () => {
  const srcFiles = walkFiles(path.join(ROOT, 'src'))
  const testFiles = walkFiles(path.join(ROOT, 'test'))
  const docFiles = [
    ...walkFiles(path.join(ROOT, 'docs')),
    path.join(ROOT, 'README.md'),
    path.join(ROOT, 'CHANGELOG.md'),
    path.join(ROOT, 'CONTRIBUTING.md'),
    path.join(ROOT, 'SECURITY.md'),
  ].filter((file) => existsSync(file))

  it(`keeps every TypeScript file under src/ near the ~${TARGET_SRC_LOC} LOC guideline (hard ceiling ${MAX_SRC_LOC})`, () => {
    const violations: string[] = []
    for (const file of srcFiles) {
      if (!file.endsWith('.ts')) {
        continue
      }
      const lineCount = readFileSync(file, 'utf8').split(/\r?\n/).length
      if (lineCount > MAX_SRC_LOC) {
        violations.push(`${path.relative(ROOT, file)} (${lineCount} lines)`)
      }
    }
    expect(violations).toEqual([])
  })

  it('contains zero Latin diacritics across src/, test/, and documentation', () => {
    const diacriticHits: string[] = []
    for (const file of [...srcFiles, ...testFiles, ...docFiles]) {
      if (!file.endsWith('.ts') && !file.endsWith('.json') && !file.endsWith('.md')) {
        continue
      }
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      lines.forEach((line, index) => {
        if (LATIN_DIACRITIC_RE.test(line)) {
          diacriticHits.push(`${path.relative(ROOT, file)}:${index + 1}`)
        }
      })
    }
    expect(diacriticHits).toEqual([])
  })

  it('contains zero hardcoded private network IPv4 literals across src/, test/, docs/, and package.json', () => {
    const scanTargets = [
      ...srcFiles,
      ...testFiles,
      ...docFiles,
      path.join(ROOT, 'package.json'),
    ].filter((file) => existsSync(file))

    const hits: string[] = []
    for (const file of scanTargets) {
      if (PRIVATE_IPV4_RE.test(readFileSync(file, 'utf8'))) {
        hits.push(path.relative(ROOT, file))
      }
    }
    expect(hits).toEqual([])
  })

  it('keeps documentation free of embedded logo images and broken relative links', () => {
    const imageHits: string[] = []
    const brokenLinks: string[] = []

    for (const file of docFiles) {
      if (!file.endsWith('.md')) {
        continue
      }
      const content = readFileSync(file, 'utf8')
      if (EMBEDDED_IMAGE_RE.test(content)) {
        imageHits.push(path.relative(ROOT, file))
      }

      RELATIVE_MD_LINK_RE.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = RELATIVE_MD_LINK_RE.exec(content)) !== null) {
        const relTarget = match[1]
        if (!relTarget) {
          continue
        }
        const resolved = path.resolve(path.dirname(file), relTarget)
        if (!existsSync(resolved)) {
          brokenLinks.push(`${path.relative(ROOT, file)} -> ${relTarget}`)
        }
      }
    }

    expect(imageHits).toEqual([])
    expect(brokenLinks).toEqual([])
  })

  it('keeps playwright-core out of all non-browser build artifacts when dist/ exists', () => {
    const distFiles = walkFiles(path.join(ROOT, 'dist'))
    const offending: string[] = []
    for (const fullPath of distFiles) {
      const rel = path.relative(ROOT, fullPath).replace(/\\/g, '/')
      if (rel.startsWith('dist/browser/')) {
        continue
      }
      if (!/\.(?:js|cjs|d\.ts|d\.cts)$/.test(rel)) {
        continue
      }
      if (readFileSync(fullPath, 'utf8').includes('playwright-core')) {
        offending.push(rel)
      }
    }
    expect(offending).toEqual([])
  })
})
