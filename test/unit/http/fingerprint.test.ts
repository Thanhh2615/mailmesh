import { describe, expect, it } from 'vitest'
import { generateFromPreset, generateHeaders } from '../../../src/http/fingerprint/header-generator'

describe('generateHeaders', () => {
  describe('Chrome Windows preset', () => {
    const headers = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'test-chrome' })

    it('contains sec-ch-ua header', () => {
      expect(headers['sec-ch-ua']).toBeDefined()
      expect(headers['sec-ch-ua']).toContain('Chromium')
      expect(headers['sec-ch-ua']).toContain('Google Chrome')
    })

    it('contains user-agent with Chrome', () => {
      expect(headers['user-agent']).toContain('Chrome/')
      expect(headers['user-agent']).toContain('Windows NT')
    })

    it('contains sec-fetch headers', () => {
      expect(headers['sec-fetch-dest']).toBe('document')
      expect(headers['sec-fetch-mode']).toBe('navigate')
      expect(headers['sec-fetch-site']).toBe('none')
      expect(headers['sec-fetch-user']).toBe('?1')
    })

    it('contains priority header', () => {
      expect(headers.priority).toBe('u=0, i')
    })

    it('contains sec-ch-ua-mobile and sec-ch-ua-platform', () => {
      expect(headers['sec-ch-ua-mobile']).toBe('?0')
      expect(headers['sec-ch-ua-platform']).toBe('"Windows"')
    })
  })

  describe('Firefox Windows preset', () => {
    const headers = generateHeaders({ preset: 'FIREFOX_WINDOWS', seed: 'test-firefox' })

    it('contains user-agent with Firefox', () => {
      expect(headers['user-agent']).toContain('Firefox/')
      expect(headers['user-agent']).toContain('Windows NT')
    })

    it('contains dnt header', () => {
      expect(headers.dnt).toBe('1')
    })

    it('does not contain sec-ch-ua header', () => {
      expect(headers['sec-ch-ua']).toBeUndefined()
    })

    it('contains sec-fetch headers', () => {
      expect(headers['sec-fetch-dest']).toBe('document')
      expect(headers['sec-fetch-mode']).toBe('navigate')
    })
  })

  describe('Safari macOS preset', () => {
    const headers = generateHeaders({ preset: 'SAFARI_MACOS', seed: 'test-safari' })

    it('contains user-agent with Safari', () => {
      expect(headers['user-agent']).toContain('Safari/')
      expect(headers['user-agent']).toContain('Macintosh')
    })

    it('does not contain sec-ch-ua header', () => {
      expect(headers['sec-ch-ua']).toBeUndefined()
    })

    it('does not contain sec-fetch headers', () => {
      expect(headers['sec-fetch-dest']).toBeUndefined()
      expect(headers['sec-fetch-mode']).toBeUndefined()
      expect(headers['sec-fetch-site']).toBeUndefined()
      expect(headers['sec-fetch-user']).toBeUndefined()
    })

    it('does not contain priority header', () => {
      expect(headers.priority).toBeUndefined()
    })
  })

  describe('Edge Windows preset', () => {
    const headers = generateHeaders({ preset: 'EDGE_WINDOWS', seed: 'test-edge' })

    it('contains user-agent with Edg/', () => {
      expect(headers['user-agent']).toContain('Edg/')
    })

    it('contains sec-ch-ua with Microsoft Edge', () => {
      expect(headers['sec-ch-ua']).toBeDefined()
      expect(headers['sec-ch-ua']).toContain('Microsoft Edge')
    })

    it('contains sec-fetch headers', () => {
      expect(headers['sec-fetch-dest']).toBe('document')
      expect(headers['sec-fetch-mode']).toBe('navigate')
    })
  })

  describe('seed consistency', () => {
    it('produces consistent results with the same seed', () => {
      const headers1 = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'consistent-seed-123' })
      const headers2 = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'consistent-seed-123' })

      expect(headers1['user-agent']).toBe(headers2['user-agent'])
      expect(headers1['sec-ch-ua']).toBe(headers2['sec-ch-ua'])
      expect(headers1['accept-language']).toBe(headers2['accept-language'])
    })

    it('produces different results with different seeds', () => {
      const headers1 = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'seed-aaa' })
      const headers2 = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'seed-zzz' })

      const areDifferent
        = headers1['user-agent'] !== headers2['user-agent']
          || headers1['sec-ch-ua-full-version-list'] !== headers2['sec-ch-ua-full-version-list']
      expect(areDifferent).toBe(true)
    })
  })

  describe('custom locales', () => {
    it('uses custom locales in accept-language header', () => {
      const headers = generateHeaders({
        preset: 'CHROME_WINDOWS',
        seed: 'locale-test',
        locales: ['en-GB', 'en-US', 'ja-JP'],
      })

      expect(headers['accept-language']).toContain('en-GB')
      expect(headers['accept-language']).toContain('en-US')
      expect(headers['accept-language']).toContain('ja-JP')
    })

    it('defaults to en-US,en;q=0.9 when no locales provided', () => {
      const headers = generateHeaders({ preset: 'CHROME_WINDOWS', seed: 'no-locale' })
      expect(headers['accept-language']).toBe('en-US,en;q=0.9')
    })
  })
})

describe('generateFromPreset', () => {
  it('is a shorthand for generateHeaders', () => {
    const seed = 'preset-shorthand-test'
    const locales = ['en-US', 'fr-FR']

    const fromPreset = generateFromPreset('CHROME_WINDOWS', seed, locales)
    const fromHeaders = generateHeaders({ preset: 'CHROME_WINDOWS', seed, locales })

    expect(fromPreset).toEqual(fromHeaders)
  })

  it('works without optional parameters', () => {
    const headers = generateFromPreset('FIREFOX_WINDOWS')
    expect(headers['user-agent']).toContain('Firefox/')
  })
})
