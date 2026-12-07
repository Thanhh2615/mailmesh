import type { SmartActions } from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { findMatchingFooterProofButton, waitForProofFormReady } from '../fluent-proof'
import { findVisibleSelectorText, pollUntil } from '../input-util'

export { fillMultiDigitOtp } from './multi-digit-otp'

export async function trySwitchFromWrongCodeView(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  selector: string,
  mailKey: string,
  switchedWrongProofForMail: Set<string>,
): Promise<boolean> {
  if (
    (!selector.includes('codeEntry') && selector !== '#otc-confirmation-input')
    || switchedWrongProofForMail.has(mailKey)
  ) {
    return false
  }

  const footerMatch = await findMatchingFooterProofButton(smartActions, mailKey, ctx.logger)
  if (!footerMatch) {
    return false
  }

  ctx.logger.debug(
    '[OtpRetrieval.fillOtpFromEmail] Active code view targets different proof, switching to recovery email',
    { mail: mailKey, buttonText: footerMatch.text },
  )
  const clicked = await footerMatch.locator
    .click()
    .then(() => true)
    .catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillOtpFromEmail] Footer switch click failed', {
        mail: mailKey,
        message: String(error),
      })
      return false
    })
  const ready
    = clicked
      && (await waitForProofFormReady(
        smartActions,
        [
          '#proof-confirmation-email-input',
          '#proof-confirmation',
          '#iProofEmail',
          '[name="iProofEmail"]',
        ],
        mailKey,
        5000,
        ctx.logger,
      ))
  if (ready) {
    switchedWrongProofForMail.add(mailKey)
  } else if (clicked) {
    ctx.logger.warn('[OtpRetrieval.fillOtpFromEmail] Switched proof input did not become ready', {
      mail: mailKey,
    })
  }
  return true
}

export async function readFirstCodeBoxState(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  fallbackValue: string,
): Promise<{ visible: boolean; disabled: boolean; value: string }> {
  const firstBox = smartActions.smartLocator('input[id="codeEntry-0"]')
  const boxCount = await firstBox.count().catch((error) => {
    ctx.logger.debug('[OtpRetrieval] codeEntry-0 count failed', { message: String(error) })
    return 0
  })
  const visible
    = boxCount > 0
      && (await firstBox.isVisible().catch((error) => {
        ctx.logger.debug('[OtpRetrieval] codeEntry-0 isVisible failed', { message: String(error) })
        return false
      }))
  if (!visible) {
    return { visible: false, disabled: true, value: fallbackValue }
  }
  const disabled = await firstBox.isDisabled().catch((error) => {
    ctx.logger.debug('[OtpRetrieval] codeEntry-0 isDisabled failed', { message: String(error) })
    return true
  })
  const value = await firstBox.inputValue().catch((error) => {
    ctx.logger.debug('[OtpRetrieval] codeEntry-0 inputValue failed', { message: String(error) })
    return fallbackValue
  })
  return { visible: true, disabled, value }
}

export async function readVisibleFluentOtpError(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
): Promise<string | undefined> {
  const match = await findVisibleSelectorText(
    smartActions,
    [
      '.fui-Field__validationMessage',
      '[data-testid="codeEntryField"] [role="alert"]',
      '#otc-confirmation-inputError',
      '[role="alert"]',
    ],
    { requireNonEmptyText: true, logger: ctx.logger },
  )
  return match?.text
}

export async function settleOrSubmitMultiBoxOtp(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  mail: string,
  cleanCode: string,
): Promise<void> {
  // Wait briefly so Fluent UI useEffect auto-submit (POST #1) starts before inspecting state
  await delay(800)

  const verifyingSpinner = Boolean(
    await findVisibleSelectorText(smartActions, ['[role="progressbar"]'], { logger: ctx.logger }),
  )
  const selectorClick = await ctx.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed([
      'button[type="submit"]',
      'button[data-testid="primaryButton"]',
      '#iNext',
      '#iVerifyCodeAction',
      '#iVerifyIdentityAction',
    ])

  const preSubmitBox
    = selectorClick && !verifyingSpinner
      ? await readFirstCodeBoxState(ctx, smartActions, '')
      : undefined
  const manualSubmitPending = Boolean(
    preSubmitBox?.visible && !preSubmitBox.disabled && preSubmitBox.value === cleanCode.charAt(0),
  )

  if (selectorClick && manualSubmitPending) {
    ctx.logger.info('[OtpRetrieval.fillOtpFromEmail] Multi-box OTP submit mode', {
      mail,
      submitMode: 'manual_button_click',
      selectorClick,
    })
    await smartActions
      .smartLocator(selectorClick)
      .click()
      .catch((error) => {
        ctx.logger.debug('[OtpRetrieval.fillOtpFromEmail] Manual submit click failed', {
          selectorClick,
          message: String(error),
        })
      })
  } else {
    // Never invoke submitFluentForm on 6-box codeEntry-* views; a second submit aborts POST #1
    ctx.logger.info('[OtpRetrieval.fillOtpFromEmail] Multi-box OTP submit mode', {
      mail,
      submitMode: 'auto_submit_wait',
      hasSubmitButton: Boolean(selectorClick),
      verifyingSpinner,
    })
  }

  await pollUntil(
    async () => {
      const box = await readFirstCodeBoxState(ctx, smartActions, cleanCode.charAt(0))
      if (!box.visible || (await readVisibleFluentOtpError(ctx, smartActions))) {
        return true
      }
      const spinnerVisible = Boolean(
        await findVisibleSelectorText(smartActions, ['[role="progressbar"]'], {
          logger: ctx.logger,
        }),
      )
      return box.value === '' && !spinnerVisible
    },
    15000,
    250,
  )
}
