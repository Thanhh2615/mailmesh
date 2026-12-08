/**
 * Neutral helpers for URL construction, random text, sender filters, and OTP extraction.
 */

import { sample, shuffle, times } from './collection'

export function filterSenderMail(filters: string[] = []): string[] {
  return [...filters, 'security@account.meta.com', 'security@facebookmail.com']
}

export function randomText(textLength: number): string {
  const charSet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const randomChars = times(textLength, () => sample(charSet) ?? 'a')
  return shuffle(randomChars).join('')
}

export function buildUrl(
  base: string,
  params: Record<string, string | number | boolean>,
): string {
  const query = Object.entries(params)
    .filter(([_, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return `${base}?${query}`
}

export function stripOtpNoise(text: string): string {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/\b[\w.-]+\.[a-z]{2,}\/\S+/gi, ' ')
    .replace(/\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchSixDigitCode(
  text: string,
  patterns: readonly RegExp[],
  strictCaptureGroup: boolean,
): string | undefined {
  for (const pattern of patterns) {
    const globalPattern = pattern.global
      ? pattern
      : new RegExp(pattern.source, `${pattern.flags}g`)
    const first = [...text.matchAll(globalPattern)][0]
    if (!first) {
      continue
    }
    const candidate = strictCaptureGroup ? first[1] : first[1] || first[0].replace(/\D/g, '')
    if (candidate && /^\d{6}$/.test(candidate)) {
      return candidate
    }
  }
  return undefined
}

export function getCodeFromHtml(
  html: string,
  extraPatterns: readonly RegExp[] = [],
): string | undefined {
  if (typeof html !== 'string' || !html.trim()) {
    return undefined
  }

  let textOnly = html.replace(/<[^>]+>/g, ' ')
  textOnly = textOnly
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

  const explicitPatterns: RegExp[] = [
    /\b(?:single-use code|verification code|security code|one-time code|sign-in code)(?: is)?(?:\s*[:：]\s*|\s+)(\d{6})\b/gi,
    /(?:\bcode is)(?:\s*[:：]\s*|\s+)(\d{6})\b/gi,
    /(?:\bcode)(?:\s*[:：]\s*|\s+)(\d{6})\b/gi,
    ...extraPatterns,
  ]

  const explicitHit = matchSixDigitCode(textOnly, explicitPatterns, true)
  if (explicitHit) {
    return explicitHit
  }

  const sanitized = stripOtpNoise(textOnly)
  return matchSixDigitCode(sanitized, [/[:：]\s*(\d{6})\b/g, /\b(\d{6})\b/g], false)
}
