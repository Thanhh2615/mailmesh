import { describe, expect, it } from 'vitest'
import { isFatalBrowserError } from '../../../src/browser/utils'

describe('isFatalBrowserError', () => {
  it.each([
    'Browser disconnected. Connection lost.',
    'Target page, context or browser has been closed',
    'TargetClosedError: Target page, context or browser has been closed',
    'elementHandle.click: Target page, context or browser has been closed',
    'Error: Protocol error (Runtime.callFunctionOn): Internal server error, session closed.',
    'page.goto: Target page, context or browser has been closed',
  ])('returns true for fatal error: %s', (msg) => {
    expect(isFatalBrowserError(new Error(msg))).toBe(true)
    expect(isFatalBrowserError(msg)).toBe(true)
  })

  it('returns FALSE for transient navigation race (recoverable)', () => {
    expect(
      isFatalBrowserError(
        new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation'),
      ),
    ).toBe(false)
  })

  it.each([
    'Timeout 30000ms exceeded',
    'element is not visible',
    'selector resolved to element',
    '',
  ])('returns false for non-fatal: %s', (msg) => {
    expect(isFatalBrowserError(msg)).toBe(false)
  })

  it('handles null/undefined safely', () => {
    expect(isFatalBrowserError(null)).toBe(false)
    expect(isFatalBrowserError(undefined)).toBe(false)
  })
})
