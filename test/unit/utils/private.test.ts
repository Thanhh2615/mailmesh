import { describe, expect, it, vi } from 'vitest'
import { regexMatch } from '../../../src/utils/regex'

describe('regexMatch', () => {
  it('returns matched string at default position 0', () => {
    const result = regexMatch('hello world', '(hello) (world)')
    expect(result).toBe('hello world')
  })

  it('returns matched string at specific position', () => {
    const result = regexMatch('hello world', '(hello) (world)', 1)
    expect(result).toBe('hello')
  })

  it('returns captured group at position 2', () => {
    const result = regexMatch('hello world', '(hello) (world)', 2)
    expect(result).toBe('world')
  })

  it('returns empty string for no match', () => {
    const result = regexMatch('hello world', 'xyz')
    expect(result).toBe('')
  })

  it('returns empty string for empty input', () => {
    const result = regexMatch('', '(hello)')
    expect(result).toBe('')
  })

  it('returns empty string for invalid regex (error case) and logs via injected logger', () => {
    const debug = vi.fn()
    const result = regexMatch('hello', '[invalid', 0, {
      debug,
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    })
    expect(result).toBe('')
    expect(debug).toHaveBeenCalledTimes(1)
  })

  it('uses default position 0 when not specified', () => {
    const resultDefault = regexMatch('test123', '(test)(\\d+)')
    const resultExplicit = regexMatch('test123', '(test)(\\d+)', 0)
    expect(resultDefault).toBe(resultExplicit)
  })
})
