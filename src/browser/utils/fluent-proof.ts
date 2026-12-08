import type { Logger } from '../../contracts'
import type { SmartActions, SmartLocator } from '../../contracts/browser'
import { delay } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import {
  clickSubmitWithFallback,
  findVisibleSelectorText,
  getVisibleLocators,
  pollUntil,
  resolveEffectiveEmailValue,
  snapshotPreSendFviainboxesIds,
  waitForProofSubmissionSettle,
} from './input-util'

const MASKED_EMAIL_RE = /([\w.%+-]*\*+[\w.%+-]*)@([a-z0-9.-]+\.[a-z]{2,})/gi

const DEFAULT_PROOF_SUBMIT_SELECTORS = [
  '#iSelectProofAction',
  'input[id="iSelectProofAction"]',
  'button[id="iSelectProofAction"]',
  'input[value="Send code"]',
  '#idSIButton9',
  'button[data-testid="primaryButton"]',
  'button[type="submit"]',
  'input[type="submit"]',
  '#iNext',
  '#proof-confirmation-btn',
]

function normalizeUiText(raw: string): string {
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

function matchesMaskedEmail(targetEmail: string, text: string): boolean {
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

function isSubtitleMismatchedForEmail(subtitleText: string, targetEmail: string): boolean {
  const masked = normalizeUiText(subtitleText).match(MASKED_EMAIL_RE) ?? []
  return (
    masked.length > 0 && !masked.some((candidate) => matchesMaskedEmail(targetEmail, candidate))
  )
}

async function collectVisibleFooterButtons(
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

export async function findMatchingFooterProofButton(
  smartActions: SmartActions,
  targetEmail: string,
  logger?: Pick<Logger, 'debug'>,
): Promise<{ text: string; locator: SmartLocator } | undefined> {
  const buttons = await collectVisibleFooterButtons(smartActions, logger)
  return buttons.find((button) => matchesMaskedEmail(targetEmail, button.text))
}

export async function waitForProofFormReady(
  smartActions: SmartActions,
  inputSelectors: readonly string[],
  targetEmail: string,
  maxWaitMs: number = 5000,
  logger?: Pick<Logger, 'debug'>,
): Promise<boolean> {
  return pollUntil(async () => {
    if (!(await findVisibleSelectorText(smartActions, inputSelectors, { logger }))) {
      return false
    }
    if (await findVisibleSelectorText(smartActions, ['[aria-label="Loading..."]'], { logger })) {
      return false
    }

    const subtitle = await findVisibleSelectorText(smartActions, ['[data-testid="subtitle"]'], {
      requireNonEmptyText: true,
      logger,
    })
    if (subtitle && isSubtitleMismatchedForEmail(subtitle.text, targetEmail)) {
      return false
    }

    const visiblePrimaryBtns = await getVisibleLocators(
      smartActions,
      'button[data-testid="primaryButton"]',
      logger,
    )
    for (const btn of visiblePrimaryBtns) {
      if (typeof btn.isDisabled !== 'function') {
        continue
      }
      const disabled = await btn.isDisabled().catch((error) => {
        logger?.debug?.('[FluentProof.waitForProofFormReady] isDisabled failed', {
          message: String(error),
        })
        return false
      })
      if (disabled) {
        return false
      }
    }
    return true
  }, maxWaitMs)
}

/**
 * Switch Microsoft Fluent v2 recovery proof cleanly when subtitle targets another proof email.
 * Navigates via "Already received a code?" first so Fluent v2 does not freeze on the Loading overlay.
 */
export async function switchFluentProofIfMismatched(
  ctx: BrowserUtilActionContext,
  inputSelector: string,
  targetEmail: string,
): Promise<boolean> {
  const smartActions = ctx.browserDriver?.getPage?.()?.smartActions
  if (!smartActions?.smartLocator) {
    return true
  }

  const subtitle = await findVisibleSelectorText(smartActions, ['[data-testid="subtitle"]'], {
    requireNonEmptyText: true,
    logger: ctx.logger,
  })
  if (!subtitle || !isSubtitleMismatchedForEmail(subtitle.text, targetEmail)) {
    return waitForProofFormReady(smartActions, [inputSelector], targetEmail, 3000, ctx.logger)
  }

  const alreadyReceivedRe = /already received a code|have a code/i
  const footerButtons = await collectVisibleFooterButtons(smartActions, ctx.logger)
  let activeTargetBtn = footerButtons.find((button) => matchesMaskedEmail(targetEmail, button.text))
  const alreadyReceivedBtn = footerButtons.find((button) => alreadyReceivedRe.test(button.text))

  if (activeTargetBtn && alreadyReceivedBtn) {
    ctx.logger?.debug?.(
      '[FluentProof.switchFluentProofIfMismatched] Switching mismatched proof via code view',
      { email: targetEmail, activeSubtitle: subtitle.text },
    )
    await alreadyReceivedBtn.locator.click().catch((error) => {
      ctx.logger?.debug?.('[FluentProof.switchFluentProofIfMismatched] Code view click failed', {
        message: String(error),
      })
    })
    let mountedTarget: { text: string; locator: SmartLocator } | undefined
    const footerMounted = await pollUntil(async () => {
      const nextButtons = await collectVisibleFooterButtons(smartActions, ctx.logger)
      if (nextButtons.some((button) => alreadyReceivedRe.test(button.text))) {
        return false
      }
      mountedTarget = nextButtons.find((button) => matchesMaskedEmail(targetEmail, button.text))
      return Boolean(mountedTarget)
    }, 5000)

    if (!footerMounted || !mountedTarget) {
      ctx.logger?.warn?.(
        '[FluentProof.switchFluentProofIfMismatched] Code view footer target link did not mount',
        { email: targetEmail },
      )
      return false
    }
    activeTargetBtn = mountedTarget
  }

  if (activeTargetBtn) {
    await activeTargetBtn.locator.click().catch((error) => {
      ctx.logger?.debug?.(
        '[FluentProof.switchFluentProofIfMismatched] Footer target click failed',
        { message: String(error) },
      )
    })
    const readyToFill = await waitForProofFormReady(
      smartActions,
      [inputSelector],
      targetEmail,
      6000,
      ctx.logger,
    )
    if (!readyToFill) {
      ctx.logger?.warn?.(
        '[FluentProof.switchFluentProofIfMismatched] Switched proof form did not become ready',
        { email: targetEmail },
      )
    }
    return readyToFill
  }

  const otherWaysBtn = footerButtons.find((button) =>
    /other ways|another way|another verification/i.test(button.text),
  )
  if (otherWaysBtn) {
    await otherWaysBtn.locator.click().catch((error) => {
      ctx.logger?.debug?.('[FluentProof.switchFluentProofIfMismatched] Other ways click failed', {
        message: String(error),
      })
    })
    await delay(1500)
    return false
  }

  ctx.logger?.warn?.(
    '[FluentProof.switchFluentProofIfMismatched] Subtitle proof does not match target email and no switch button available',
    { email: targetEmail, activeSubtitle: subtitle.text },
  )
  return false
}

/**
 * Shared 6-step submission flow for Microsoft recovery proof email forms.
 */
export async function submitProofEmail(
  ctx: BrowserUtilActionContext,
  inputSelector: string,
  email: string,
  submitSelectors: string[] = DEFAULT_PROOF_SUBMIT_SELECTORS,
): Promise<boolean> {
  const normalizedLower = email.trim().toLowerCase()
  if (!(await switchFluentProofIfMismatched(ctx, inputSelector, normalizedLower))) {
    return false
  }

  const valueToFill = await resolveEffectiveEmailValue(
    ctx.browserDriver,
    inputSelector,
    normalizedLower,
  )
  const locator = ctx.browserDriver.getPage().smartActions.smartLocator(inputSelector)

  await locator.click().catch((error) => {
    ctx.logger?.debug?.('[FluentProof.submitProofEmail] Proof input click skipped', {
      inputSelector,
      message: String(error),
    })
  })
  await locator.clear().catch((error) => {
    ctx.logger?.debug?.('[FluentProof.submitProofEmail] Proof input clear skipped', {
      inputSelector,
      message: String(error),
    })
  })
  await locator.fill(valueToFill)
  await delay(500)

  await snapshotPreSendFviainboxesIds(ctx, normalizedLower)
  await clickSubmitWithFallback(ctx.browserDriver, inputSelector, submitSelectors)
  await waitForProofSubmissionSettle(ctx.browserDriver, inputSelector, 12000, ctx.logger)
  return true
}
