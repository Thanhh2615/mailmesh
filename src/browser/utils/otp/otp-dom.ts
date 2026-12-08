import type { SmartActions, SmartLocator } from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { findMatchingFooterProofButton, waitForProofFormReady } from '../fluent-proof'
import { findVisibleSelectorText, pollUntil } from '../input-util'
import { pageActionScripts } from '../script'

async function clearAndFocusDigitBox(
  ctx: BrowserUtilActionContext,
  digitInput: SmartLocator,
  index: number,
): Promise<void> {
  const existingVal = await digitInput.inputValue().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] inputValue read failed', {
      index,
      message: String(error),
    })
    return ''
  })
  if (existingVal !== '' && typeof digitInput.clear === 'function') {
    await digitInput.clear().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] clear failed', {
        index,
        message: String(error),
      })
    })
  }

  if (index === 0 || typeof digitInput.focus !== 'function') {
    await digitInput.click().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] click failed', {
        index,
        message: String(error),
      })
    })
    return
  }

  await digitInput.focus().catch(async (error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] focus fallback to click', {
      index,
      message: String(error),
    })
    await digitInput.click().catch((clickError) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fallback click failed', {
        index,
        message: String(clickError),
      })
    })
  })
}

export async function fillMultiDigitOtp(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  code: string,
): Promise<boolean> {
  const cleanCode = code.trim()
  const digits = cleanCode.split('')
  let filledCount = 0

  for (let i = 0; i < digits.length; i++) {
    const digit = digits[i] ?? ''
    const digitInput = smartActions.smartLocator(`input[id="codeEntry-${i}"]`)
    const boxCount = await digitInput.count().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] count failed', {
        index: i,
        message: String(error),
      })
      return 0
    })
    if (boxCount === 0) {
      break
    }

    const supportsSequential = typeof digitInput.pressSequentially === 'function'
    let filled = false
    if (supportsSequential) {
      await clearAndFocusDigitBox(ctx, digitInput, i)
      filled = await digitInput
        .pressSequentially(digit, { delay: 35 })
        .then(() => true)
        .catch((error) => {
          ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] pressSequentially failed', {
            index: i,
            message: String(error),
          })
          return false
        })

      if (i < digits.length - 1) {
        const committedVal = await digitInput.inputValue().catch((error) => {
          ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] verify inputValue failed', {
            index: i,
            message: String(error),
          })
          return digit
        })
        if (!filled || committedVal !== digit) {
          filled = await digitInput
            .fill(digit)
            .then(() => true)
            .catch((error) => {
              ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fill fallback failed', {
                index: i,
                message: String(error),
              })
              return false
            })
        }
      }
    } else {
      await digitInput.click().catch((error) => {
        ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] click failed', {
          index: i,
          message: String(error),
        })
      })
      filled = await digitInput
        .fill(digit)
        .then(() => true)
        .catch((error) => {
          ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fill failed', {
            index: i,
            message: String(error),
          })
          return false
        })
    }

    if (filled) {
      filledCount++
    }
    await delay(supportsSequential ? 90 : 80)
  }

  if (filledCount > 0) {
    return true
  }

  const singleInput = smartActions.smartLocator('#otc-confirmation-input')
  const singleCount = await singleInput.count().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input count failed', {
      message: String(error),
    })
    return 0
  })
  if (singleCount > 0) {
    await singleInput.clear().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input clear failed', {
        message: String(error),
      })
    })
    await singleInput.fill(cleanCode).catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input fill failed', {
        message: String(error),
      })
    })
    return false
  }

  await smartActions.smartEvaluate
    .evaluateWithParams(pageActionScripts.fillMultiBoxOtp, [cleanCode])
    .catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fallback script failed', {
        message: String(error),
      })
    })
  return false
}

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

async function readFirstCodeBoxState(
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
