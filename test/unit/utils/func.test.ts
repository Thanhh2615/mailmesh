import { describe, expect, it } from 'vitest'
import { buildUrl, filterSenderMail, getCodeFromHtml, randomText } from '../../../src/utils/func'

describe('filterSenderMail', () => {
  it('returns 2 Facebook security senders when called with no arguments', () => {
    const result = filterSenderMail()
    expect(result).toEqual(['security@account.meta.com', 'security@facebookmail.com'])
    expect(result).toHaveLength(2)
  })

  it('prepends custom filters before Facebook senders', () => {
    const custom = ['custom@example.com', 'another@test.com']
    const result = filterSenderMail(custom)
    expect(result).toEqual([
      'custom@example.com',
      'another@test.com',
      'security@account.meta.com',
      'security@facebookmail.com',
    ])
    expect(result).toHaveLength(4)
  })

  it('appends Facebook senders even when given an empty array', () => {
    const result = filterSenderMail([])
    expect(result).toEqual(['security@account.meta.com', 'security@facebookmail.com'])
    expect(result).toHaveLength(2)
  })
})

describe('randomText', () => {
  it('returns a string of the specified length', () => {
    expect(randomText(10)).toHaveLength(10)
    expect(randomText(1)).toHaveLength(1)
    expect(randomText(50)).toHaveLength(50)
  })

  it('only contains lowercase alphanumeric characters', () => {
    const result = randomText(100)
    expect(result).toMatch(/^[a-z0-9]+$/)
  })

  it('produces different results on consecutive calls', () => {
    const results = new Set(Array.from({ length: 10 }, () => randomText(20)))
    expect(results.size).toBeGreaterThan(1)
  })
})

describe('buildUrl', () => {
  it('constructs a URL with basic query parameters', () => {
    const result = buildUrl('https://example.com', { foo: 'bar', num: 42 })
    expect(result).toBe('https://example.com?foo=bar&num=42')
  })

  it('filters out undefined, null, and empty string values', () => {
    const params: Record<string, string | number | boolean> = {
      keep: 'yes',
      skipEmpty: '',
      alsoKeep: 'ok',
    }
    const result = buildUrl('https://example.com', params)
    expect(result).toBe('https://example.com?keep=yes&alsoKeep=ok')
  })

  it('encodes special characters in keys and values', () => {
    const result = buildUrl('https://example.com', { 'key with space': 'value&special=chars' })
    expect(result).toBe('https://example.com?key%20with%20space=value%26special%3Dchars')
  })

  it('handles boolean values', () => {
    const result = buildUrl('https://example.com', { active: true, disabled: false })
    expect(result).toBe('https://example.com?active=true&disabled=false')
  })
})

describe('getCodeFromHtml', () => {
  it('extracts code from "Your single-use code is 123456"', () => {
    expect(getCodeFromHtml('Your single-use code is 123456')).toBe('123456')
  })

  it('extracts code from "verification code is: 789012"', () => {
    expect(getCodeFromHtml('verification code is: 789012')).toBe('789012')
  })

  it('extracts code from "code: 654321"', () => {
    expect(getCodeFromHtml('code: 654321')).toBe('654321')
  })

  it('extracts code from colon-prefixed format "pin: 111222" and optional extraPatterns', () => {
    expect(getCodeFromHtml('pin: 111222')).toBe('111222')
    expect(getCodeFromHtml('token=654321', [/\btoken=(\d{6})\b/gi])).toBe('654321')
  })

  it('uses capture group 1 strictly for explicit extraPatterns without concatenating outside digits', () => {
    expect(getCodeFromHtml('code #12: 3456', [/code\s*#12:\s*(\d{4})\b/gi])).toBeUndefined()
    expect(getCodeFromHtml('v2 token=654321', [/\bv2\s+token=(\d{6})\b/gi])).toBe('654321')
    expect(getCodeFromHtml('v2 token=135790', [/\bv2\s+token=(\d{6})\b/i])).toBe('135790')
  })

  it('extracts code from HTML with tags', () => {
    expect(getCodeFromHtml('<p>code is <b>123456</b></p>')).toBe('123456')
  })

  it('extracts code from HTML with entities', () => {
    expect(getCodeFromHtml('&nbsp;code is 123456')).toBe('123456')
  })

  it('extracts standalone 6-digit code', () => {
    expect(getCodeFromHtml('Please use 987654 to verify')).toBe('987654')
  })

  it('returns undefined when no code is present', () => {
    expect(getCodeFromHtml('No code here at all')).toBeUndefined()
  })

  it('returns undefined for less than 6 digits', () => {
    expect(getCodeFromHtml('code is 12345')).toBeUndefined()
  })

  it('returns the first match when multiple codes are present', () => {
    const result = getCodeFromHtml('code is 111111 and also 222222')
    expect(result).toBe('111111')
  })

  it('ignores 6-digit LinkId query params and email digits on non-OTP Microsoft emails', () => {
    const nonOtpMicrosoftEmail = [
      'Hi sprandelvka.475690@fviainboxes.com,',
      '',
      'Your Microsoft account security info was updated.',
      'Privacy Statement: https://go.microsoft.com/fwlink/?LinkId=521839',
      'Microsoft Corporation, One Microsoft Way, Redmond, WA 98052',
    ].join('\r\n')

    expect(getCodeFromHtml(nonOtpMicrosoftEmail)).toBeUndefined()
  })

  it('ignores 6-digit LinkId query params on non-OTP Microsoft emails without email digits', () => {
    const nonOtpEmail = [
      'Hi testuser@fviainboxes.com,',
      '',
      'We noticed a new sign-in to your Microsoft account.',
      'Privacy Statement: https://go.microsoft.com/fwlink/?LinkId=521839',
    ].join('\r\n')

    expect(getCodeFromHtml(nonOtpEmail)).toBeUndefined()
  })

  it('ignores postcode labels, schemeless URLs, 7-digit IDs, and alphanumeric usernames without @', () => {
    expect(getCodeFromHtml('Shipping postcode: 123456\nYour code: 880926')).toBe('880926')
    expect(getCodeFromHtml('Visit www.microsoft.com/fwlink/?LinkId=521839')).toBeUndefined()
    expect(getCodeFromHtml('Hi user475690, ticket 1234567 closed')).toBeUndefined()
  })

  it('extracts code across adjacent HTML table cells without gluing words', () => {
    const html = '<table><tr><td>Your code</td><td>880926</td></tr></table>'
    expect(getCodeFromHtml(html)).toBe('880926')
  })

  it('extracts real Microsoft single-use code from fviainboxes plain-text email', () => {
    const body = [
      'Hi sprandelvka475690@fviainboxes.com,',
      '',
      'We received your request for a single-use code to use with your Microsoft account.',
      '',
      'Your single-use code is: 880926',
      '',
      'Privacy Statement: https://go.microsoft.com/fwlink/?LinkId=521839',
    ].join('\r\n')

    expect(getCodeFromHtml(body)).toBe('880926')
  })
})
