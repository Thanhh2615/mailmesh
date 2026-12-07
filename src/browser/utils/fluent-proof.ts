import type { Logger } from '../../contracts'
import type { SmartActions, SmartLocator } from '../../contracts/browser'
import { delay } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import {
  collectVisibleFooterButtons,
  isSubtitleMismatchedForEmail,
  matchesMaskedEmail,
} from './fluent-proof-helpers'
import {
  clickSubmitWithFallback,
  findVisibleSelectorText,
  getVisibleLocators,
  pollUntil,
  resolveEffectiveEmailValue,
  snapshotPreSendFviainboxesIds,
  waitForProofSubmissionSettle,
} from './input-util'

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

export async function findMatchingFooterProofButton(
  smartActions: SmartActions,
  targetEmail: string,
  logger?: Pick<Logger, 'debug'>,
): Promise<{ text: string; locator: SmartLocator } | undefined> {
  const buttons = await collectVisibleFooterButtons(smartActions, logger)
  return buttons.find((button) => matchesMaskedEmail(targetEmail, button.text))
}

async function hasDisabledPrimaryButton(
  smartActions: SmartActions,
  logger?: Pick<Logger, 'debug'>,
): Promise<boolean> {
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
      return true
    }
  }
  return false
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

    return !(await hasDisabledPrimaryButton(smartActions, logger))
  }, maxWaitMs)
}

async function navigateViaAlreadyReceivedCode(
  smartActions: SmartActions,
  alreadyReceivedBtn: { text: string; locator: SmartLocator },
  alreadyReceivedRe: RegExp,
  targetEmail: string,
  activeSubtitle: string,
  logger?: Pick<Logger, 'debug' | 'warn'>,
): Promise<{ text: string; locator: SmartLocator } | undefined> {
  logger?.debug?.(
    '[FluentProof.switchFluentProofIfMismatched] Switching mismatched proof via code view',
    { email: targetEmail, activeSubtitle },
  )
  await alreadyReceivedBtn.locator.click().catch((error) => {
    logger?.debug?.('[FluentProof.switchFluentProofIfMismatched] Code view click failed', {
      message: String(error),
    })
  })
  let mountedTarget: { text: string; locator: SmartLocator } | undefined
  const footerMounted = await pollUntil(async () => {
    const nextButtons = await collectVisibleFooterButtons(smartActions, logger)
    if (nextButtons.some((button) => alreadyReceivedRe.test(button.text))) {
      return false
    }
    mountedTarget = nextButtons.find((button) => matchesMaskedEmail(targetEmail, button.text))
    return Boolean(mountedTarget)
  }, 5000)

  if (!footerMounted || !mountedTarget) {
    logger?.warn?.(
      '[FluentProof.switchFluentProofIfMismatched] Code view footer target link did not mount',
      { email: targetEmail },
    )
    return undefined
  }
  return mountedTarget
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
    activeTargetBtn = await navigateViaAlreadyReceivedCode(
      smartActions,
      alreadyReceivedBtn,
      alreadyReceivedRe,
      targetEmail,
      subtitle.text,
      ctx.logger,
    )
    if (!activeTargetBtn) {
      return false
    }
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
