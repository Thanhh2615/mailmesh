import type { Logger } from '../../contracts'
import type { SmartActions, SmartLocator } from '../../contracts/browser'
import { getVisibleLocators } from './input-util'

const MASKED_EMAIL_RE = /([\w.%+-]*\*+[\w.%+-]*)@([a-z0-9.-]+\.[a-z]{2,})/gi

export function normalizeUiText(raw: string): string {
  if (!raw) {
    return ''
  }
  return raw
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchesSingleMaskedToken(tok: string, targetLocal: string, targetDomain: string): boolean {
  const atIndex = tok.lastIndexOf('@')
  if (atIndex <= 0 || tok.slice(atIndex + 1) !== targetDomain) {
    return false
  }
  const maskedLocal = tok.slice(0, atIndex)
  if (!maskedLocal.includes('*')) {
    return maskedLocal === targetLocal
  }
  const parts = maskedLocal.split(/\*+/)
  const firstPart = parts[0] ?? ''
  const lastPart = parts[parts.length - 1] ?? ''
  if (!targetLocal.startsWith(firstPart) || !targetLocal.endsWith(lastPart)) {
    return false
  }
  let cursor = firstPart.length
  const endLimit = targetLocal.length - lastPart.length
  if (cursor > endLimit) {
    return false
  }
  for (let i = 1; i < parts.length - 1; i++) {
    const part = parts[i] ?? ''
    const found = targetLocal.indexOf(part, cursor)
    if (found === -1 || found > endLimit) {
      return false
    }
    cursor = found + part.length
  }
  return true
}

export function matchesMaskedEmail(targetEmail: string, text: string): boolean {
  const normalizedTarget = normalizeUiText(targetEmail).toLowerCase()
  const targetAt = normalizedTarget.lastIndexOf('@')
  if (targetAt <= 0) {
    return false
  }
  const targetLocal = normalizedTarget.slice(0, targetAt)
  const targetDomain = normalizedTarget.slice(targetAt + 1)
  const candidate = normalizeUiText(text).toLowerCase()
  if (!candidate) {
    return false
  }

  const extracted = candidate.match(MASKED_EMAIL_RE) ?? []
  const tokens
    = extracted.length > 0
      ? extracted
      : candidate.includes('@') && !candidate.includes(' ')
        ? [candidate]
        : []

  return tokens.some((tok) => matchesSingleMaskedToken(tok, targetLocal, targetDomain))
}

export function isSubtitleMismatchedForEmail(subtitleText: string, targetEmail: string): boolean {
  const masked = normalizeUiText(subtitleText).match(MASKED_EMAIL_RE) ?? []
  return (
    masked.length > 0 && !masked.some((candidate) => matchesMaskedEmail(targetEmail, candidate))
  )
}

export async function collectVisibleFooterButtons(
  smartActions: SmartActions,
  logger?: Pick<Logger, 'debug'>,
): Promise<Array<{ text: string; locator: SmartLocator }>> {
  const footerSelector
    = '[data-testid="viewFooter"] [role="button"], [data-testid="viewFooter"] button'
  const visibleItems = await getVisibleLocators(smartActions, footerSelector, logger)
  const entries: Array<{ text: string; locator: SmartLocator }> = []

  for (const item of visibleItems) {
    const rawText
      = typeof item.textContent === 'function'
        ? await item.textContent().catch((error) => {
          logger?.debug?.('[FluentProof.collectVisibleFooterButtons] textContent failed', {
            selector: footerSelector,
            message: String(error),
          })
          return ''
        })
        : ''
    const text = normalizeUiText(rawText)
    if (text) {
      entries.push({ text, locator: item })
    }
  }
  return entries
}
